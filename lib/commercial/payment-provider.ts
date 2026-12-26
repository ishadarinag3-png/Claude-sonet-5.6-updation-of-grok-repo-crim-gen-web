import {
  applyBillingEvent,
  INITIAL_BILLING_STATE,
  type BillingState,
} from './billing-state-machine';
import { getSeedPlan, resolveCommercialMode, type PlanId } from './plans';
import { isKillSwitchActive } from '../staging-readiness.server';
import {
  parseBillingWebhook,
  verifyWebhookSignature,
  type NormalizedBillingEvent,
} from './webhook';
import {
  alertOnWebhookFailure,
  type AlertDispatcher,
  type WebhookSignatureSpikeTracker,
} from '../ops-alerting.server';

/**
 * Payment provider abstraction (preview/sandbox only).
 *
 * No real provider (Razorpay/Stripe/PayU), SDK, credential or network call
 * exists here. Default selection is DisabledProvider: every operation
 * rejects with PAYMENTS_DISABLED. SandboxProvider is a deterministic fake
 * for lifecycle tests and preview; its ids are prefixed `sandbox_` and it
 * can never grant a real entitlement. Amounts always come from server-side
 * seed plans — client-supplied amounts are never trusted.
 */

export class PaymentDisabledError extends Error {
  readonly status = 503;
  readonly code = 'PAYMENTS_DISABLED';
  constructor(message = 'Payments are not enabled. No purchase is offered.') {
    super(message);
    this.name = 'PaymentDisabledError';
    // Status/code are the fail-closed contract: not caller-rewritable.
    Object.freeze(this);
  }
}

export interface CheckoutInput {
  uid: string;
  planId: PlanId;
  /** Ignored if supplied; amount is derived from the seed plan server-side. */
  amountPaise?: number;
}

export interface CheckoutSession {
  id: string;
  provider: 'disabled' | 'sandbox';
  uid: string;
  planId: PlanId;
  amountPaise: number;
  currency: 'INR';
  status: 'incomplete';
  /** Checkout creation alone never grants entitlement. */
  entitlementGranted: false;
}

export interface ProviderSubscription {
  id: string;
  provider: 'sandbox';
  uid: string;
  planId: PlanId;
  state: BillingState;
}

export interface PaymentProvider {
  readonly kind: 'disabled' | 'sandbox';
  createCheckout(input: CheckoutInput): Promise<CheckoutSession>;
  createSubscription(input: CheckoutInput): Promise<ProviderSubscription>;
  cancelSubscription(id: string, atPeriodEnd: boolean): Promise<ProviderSubscription>;
  refund(paymentId: string, amountPaise: number, reason: string): Promise<{ id: string; status: 'sandbox_refunded' }>;
  verifyWebhook(rawBody: string, signature: string | null): Promise<NormalizedBillingEvent>;
}

export class DisabledProvider implements PaymentProvider {
  readonly kind = 'disabled' as const;
  constructor() {
    // Kind is not caller-rewritable into 'sandbox'/'live'.
    Object.freeze(this);
  }
  private fail(): never {
    throw new PaymentDisabledError();
  }
  async createCheckout(_input: CheckoutInput): Promise<CheckoutSession> { return this.fail(); }
  async createSubscription(_input: CheckoutInput): Promise<ProviderSubscription> { return this.fail(); }
  async cancelSubscription(_id: string, _atPeriodEnd: boolean): Promise<ProviderSubscription> { return this.fail(); }
  async refund(_paymentId: string, _amountPaise: number, _reason: string): Promise<{ id: string; status: 'sandbox_refunded' }> { return this.fail(); }
  async verifyWebhook(_rawBody: string, _signature: string | null): Promise<NormalizedBillingEvent> { return this.fail(); }
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Malformed checkout input is refused, never coerced into a session.
 * uid/planId are snapshotted exactly once: flipping getters cannot
 * validate as one user/plan and create a session for another, and
 * throwing getters refuse as PaymentDisabledError, never a raw throw.
 */
function assertCheckoutInput(input: CheckoutInput): { uid: string; planId: PlanId } {
  let uid: unknown;
  let planId: unknown;
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      throw new PaymentDisabledError('Checkout input is malformed; no checkout was created.');
    }
    uid = (input as unknown as Record<string, unknown>).uid;
    planId = (input as unknown as Record<string, unknown>).planId;
  } catch (error) {
    if (error instanceof PaymentDisabledError) throw error;
    throw new PaymentDisabledError('Checkout input is malformed; no checkout was created.');
  }
  if (!isNonBlankString(uid) || !isNonBlankString(planId)) {
    throw new PaymentDisabledError('Checkout input is malformed; no checkout was created.');
  }
  return { uid, planId: planId as PlanId };
}

export class SandboxProvider implements PaymentProvider {
  readonly kind = 'sandbox' as const;
  // True #private state: callers cannot inject a fake subscription,
  // rewind the id counter, or read/replace the webhook secret, and the
  // frozen instance's kind cannot be rewritten to a live provider.
  #counter = 0;
  readonly #subscriptions = new Map<string, ProviderSubscription>();
  readonly #webhookSecret: string | undefined;
  readonly #alertDispatcher: AlertDispatcher | undefined;
  readonly #signatureSpikeTracker: WebhookSignatureSpikeTracker | undefined;

  constructor(
    webhookSecret?: string,
    alertOptions?: {
      /** Injectable for tests; defaults to the ops-alerting dispatcher. */
      alertDispatcher?: AlertDispatcher;
      /** Injectable for tests; defaults to the shared spike tracker. */
      signatureSpikeTracker?: WebhookSignatureSpikeTracker;
    }
  ) {
    // A non-string or blank secret is no secret: webhook verification
    // stays unconfigured instead of HMAC-ing with a coerced/blank key.
    this.#webhookSecret = isNonBlankString(webhookSecret) ? webhookSecret : undefined;
    // Snapshot alert options once; flipping/throwing getters resolve to
    // the defaults, never a throw and never a swapped dispatcher later.
    try {
      this.#alertDispatcher =
        alertOptions && typeof alertOptions === 'object'
          ? alertOptions.alertDispatcher
          : undefined;
    } catch {
      this.#alertDispatcher = undefined;
    }
    try {
      this.#signatureSpikeTracker =
        alertOptions && typeof alertOptions === 'object'
          ? alertOptions.signatureSpikeTracker
          : undefined;
    } catch {
      this.#signatureSpikeTracker = undefined;
    }
    Object.freeze(this);
  }

  #nextId(prefix: string): string {
    this.#counter += 1;
    return `sandbox_${prefix}_${this.#counter}`;
  }

  private priceFor(planId: PlanId): number {
    const plan = getSeedPlan(planId);
    if (!plan || plan.status !== 'published' || plan.visibility !== 'public') {
      throw new PaymentDisabledError('The requested plan is not available for checkout.');
    }
    const monthly = Array.isArray(plan.prices)
      ? plan.prices.find((p) => p?.interval === 'month')
      : undefined;
    // A malformed price (NaN/string/float/negative amount, non-INR
    // currency) must never reach a checkout session: NaN comparisons
    // are all false, so an amount check alone would wave NaN through.
    if (
      !monthly ||
      monthly.currency !== 'INR' ||
      !Number.isInteger(monthly.amountPaise) ||
      monthly.amountPaise <= 0
    ) {
      throw new PaymentDisabledError('The free plan requires no checkout.');
    }
    return monthly.amountPaise;
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutSession> {
    const { uid, planId } = assertCheckoutInput(input);
    return {
      id: this.#nextId('checkout'),
      provider: 'sandbox',
      uid,
      planId,
      amountPaise: this.priceFor(planId),
      currency: 'INR',
      status: 'incomplete',
      entitlementGranted: false,
    };
  }

  async createSubscription(input: CheckoutInput): Promise<ProviderSubscription> {
    const { uid, planId } = assertCheckoutInput(input);
    this.priceFor(planId);
    const sub: ProviderSubscription = {
      id: this.#nextId('sub'),
      provider: 'sandbox',
      uid,
      planId,
      state: { ...INITIAL_BILLING_STATE },
    };
    this.#subscriptions.set(sub.id, sub);
    // Callers get a copy: mutating the returned object must not corrupt
    // the provider's stored lifecycle state.
    return { ...sub, state: { ...sub.state } };
  }

  /** Fake lifecycle step: verified-webhook equivalent inside the sandbox. */
  completeCheckout(subscriptionId: string): ProviderSubscription {
    return this.transition(subscriptionId, 'checkout.completed');
  }

  failPayment(subscriptionId: string): ProviderSubscription {
    return this.transition(subscriptionId, 'payment.failed');
  }

  private transition(id: string, event: Parameters<typeof applyBillingEvent>[1]): ProviderSubscription {
    const sub = typeof id === 'string' ? this.#subscriptions.get(id) : undefined;
    if (!sub) throw new PaymentDisabledError('Unknown sandbox subscription.');
    sub.state = applyBillingEvent(sub.state, event);
    return { ...sub, state: { ...sub.state } };
  }

  async cancelSubscription(id: string, atPeriodEnd: boolean): Promise<ProviderSubscription> {
    // A truthy string ('false') must not silently schedule instead of
    // cancel: only a real boolean declares the cancellation timing.
    if (typeof atPeriodEnd !== 'boolean') {
      throw new PaymentDisabledError('Cancellation timing must be declared as a boolean.');
    }
    return this.transition(id, atPeriodEnd ? 'subscription.cancel_scheduled' : 'subscription.cancelled');
  }

  async refund(paymentId: string, amountPaise: number, reason: string): Promise<{ id: string; status: 'sandbox_refunded' }> {
    if (!isNonBlankString(paymentId) || typeof reason !== 'string') {
      throw new PaymentDisabledError('Refund input is malformed; no refund was created.');
    }
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new PaymentDisabledError('Refund amount must be a positive integer (paise).');
    }
    return { id: this.#nextId('refund'), status: 'sandbox_refunded' };
  }

  async verifyWebhook(rawBody: string, signature: string | null): Promise<NormalizedBillingEvent> {
    if (typeof rawBody !== 'string' || (signature !== null && typeof signature !== 'string')) {
      throw new PaymentDisabledError('Webhook input is malformed.');
    }
    if (!this.#webhookSecret) {
      throw new PaymentDisabledError('Sandbox webhook secret is not configured.');
    }
    if (!verifyWebhookSignature(rawBody, signature, this.#webhookSecret)) {
      // Defence-in-depth: this verifier is a real boundary distinct
      // from the webhook route (which verifies inline and never calls
      // this provider), so alerting here cannot double-alert a route
      // request. It goes through the same single helper that owns
      // signature-spike counting — category only, provider OFF/no-send,
      // never payload/signature/secret — and the helper never throws,
      // so the rejection below is identical with or without alerting.
      // A missing secret above is a config rejection, not a signature
      // failure, and deliberately does not alert (mirrors the route's
      // 503 SANDBOX_NOT_CONFIGURED path).
      await alertOnWebhookFailure(
        { category: 'signature_rejected' },
        this.#alertDispatcher,
        { tracker: this.#signatureSpikeTracker }
      );
      throw new PaymentDisabledError('Invalid webhook signature.');
    }
    const parsed = parseBillingWebhook(rawBody);
    if (!parsed.ok) throw new PaymentDisabledError(`Invalid webhook payload: ${parsed.code}.`);
    return parsed.event;
  }
}

/**
 * Fail-closed selection: sandbox only on explicit CLPA_COMMERCIAL_MODE=
 * sandbox. Live mode still returns DisabledProvider — no real provider is
 * implemented, whatever the flags say. CLPA_KILL_PAYMENTS overrides even
 * sandbox (an invalid kill value also kills); a false kill switch never
 * enables payments by itself.
 */
export function selectPaymentProvider(
  env: Record<string, string | undefined> = process.env
): PaymentProvider {
  // Malformed env / non-string mode never throws and never selects a
  // provider. Inheritance direction (grant decision): sandbox mode is
  // never inherited into a partial env object — selection requires
  // CLPA_COMMERCIAL_MODE=sandbox explicitly in the supplied env (with
  // no env argument, process.env itself is that declaration). The
  // payments kill switch still inherits restrictively, so an omitted
  // kill key cannot bypass an armed/invalid process kill switch. The
  // sandbox webhook secret is read from the process only after that
  // explicit sandbox selection; it never selects a provider by itself.
  // An explicitly declared key — including explicit undefined — wins.
  if (typeof env !== 'object' || env === null || Array.isArray(env)) {
    return new DisabledProvider();
  }
  // Snapshot every relevant key exactly once, inside a guard: flipping
  // getters cannot declare sandbox for one check and live for another,
  // throwing getters/proxies select Disabled, and a bogus declared
  // provider (CLPA_PAYMENT_PROVIDER=razorpay etc.) is never read — no
  // live provider exists to enable, whatever the declared data says.
  const snapshot: Record<string, string | undefined> = {};
  let secretDeclared = false;
  let declaredSecret: unknown;
  try {
    for (const key of [
      'CLPA_COMMERCIAL_MODE',
      'CLPA_PAYMENTS_ENABLED',
      'CLPA_EXTERNAL_AI_ENABLED',
      'CLPA_OWNER_LIVE_APPROVAL',
      'CLPA_KILL_PAYMENTS',
    ] as const) {
      if (key in env) snapshot[key] = env[key];
    }
    secretDeclared = 'CLPA_SANDBOX_WEBHOOK_SECRET' in env;
    if (secretDeclared) declaredSecret = env.CLPA_SANDBOX_WEBHOOK_SECRET;
  } catch {
    return new DisabledProvider();
  }
  if (isKillSwitchActive('payments', snapshot)) return new DisabledProvider();
  const { mode } = resolveCommercialMode(snapshot);
  if (mode === 'sandbox') {
    const secret = secretDeclared
      ? declaredSecret
      : process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
    return new SandboxProvider(secret as string | undefined);
  }
  return new DisabledProvider();
}

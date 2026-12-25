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
  private fail(): never {
    throw new PaymentDisabledError();
  }
  async createCheckout(_input: CheckoutInput): Promise<CheckoutSession> { return this.fail(); }
  async createSubscription(_input: CheckoutInput): Promise<ProviderSubscription> { return this.fail(); }
  async cancelSubscription(_id: string, _atPeriodEnd: boolean): Promise<ProviderSubscription> { return this.fail(); }
  async refund(_paymentId: string, _amountPaise: number, _reason: string): Promise<{ id: string; status: 'sandbox_refunded' }> { return this.fail(); }
  async verifyWebhook(_rawBody: string, _signature: string | null): Promise<NormalizedBillingEvent> { return this.fail(); }
}

export class SandboxProvider implements PaymentProvider {
  readonly kind = 'sandbox' as const;
  private counter = 0;
  private readonly subscriptions = new Map<string, ProviderSubscription>();

  constructor(
    private readonly webhookSecret?: string,
    private readonly alertOptions?: {
      /** Injectable for tests; defaults to the ops-alerting dispatcher. */
      alertDispatcher?: AlertDispatcher;
      /** Injectable for tests; defaults to the shared spike tracker. */
      signatureSpikeTracker?: WebhookSignatureSpikeTracker;
    }
  ) {}

  private nextId(prefix: string): string {
    this.counter += 1;
    return `sandbox_${prefix}_${this.counter}`;
  }

  private priceFor(planId: PlanId): number {
    const plan = getSeedPlan(planId);
    if (!plan || plan.status !== 'published' || plan.visibility !== 'public') {
      throw new PaymentDisabledError(`Plan "${planId}" is not available for checkout.`);
    }
    const monthly = plan.prices.find((p) => p.interval === 'month');
    if (!monthly || monthly.amountPaise <= 0) {
      throw new PaymentDisabledError('The free plan requires no checkout.');
    }
    return monthly.amountPaise;
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutSession> {
    return {
      id: this.nextId('checkout'),
      provider: 'sandbox',
      uid: input.uid,
      planId: input.planId,
      amountPaise: this.priceFor(input.planId),
      currency: 'INR',
      status: 'incomplete',
      entitlementGranted: false,
    };
  }

  async createSubscription(input: CheckoutInput): Promise<ProviderSubscription> {
    this.priceFor(input.planId);
    const sub: ProviderSubscription = {
      id: this.nextId('sub'),
      provider: 'sandbox',
      uid: input.uid,
      planId: input.planId,
      state: { ...INITIAL_BILLING_STATE },
    };
    this.subscriptions.set(sub.id, sub);
    return sub;
  }

  /** Fake lifecycle step: verified-webhook equivalent inside the sandbox. */
  completeCheckout(subscriptionId: string): ProviderSubscription {
    return this.transition(subscriptionId, 'checkout.completed');
  }

  failPayment(subscriptionId: string): ProviderSubscription {
    return this.transition(subscriptionId, 'payment.failed');
  }

  private transition(id: string, event: Parameters<typeof applyBillingEvent>[1]): ProviderSubscription {
    const sub = this.subscriptions.get(id);
    if (!sub) throw new PaymentDisabledError(`Unknown sandbox subscription "${id}".`);
    sub.state = applyBillingEvent(sub.state, event);
    return sub;
  }

  async cancelSubscription(id: string, atPeriodEnd: boolean): Promise<ProviderSubscription> {
    return this.transition(id, atPeriodEnd ? 'subscription.cancel_scheduled' : 'subscription.cancelled');
  }

  async refund(paymentId: string, amountPaise: number, _reason: string): Promise<{ id: string; status: 'sandbox_refunded' }> {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new PaymentDisabledError('Refund amount must be a positive integer (paise).');
    }
    void paymentId;
    return { id: this.nextId('refund'), status: 'sandbox_refunded' };
  }

  async verifyWebhook(rawBody: string, signature: string | null): Promise<NormalizedBillingEvent> {
    if (!this.webhookSecret) {
      throw new PaymentDisabledError('Sandbox webhook secret is not configured.');
    }
    if (!verifyWebhookSignature(rawBody, signature, this.webhookSecret)) {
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
        this.alertOptions?.alertDispatcher,
        { tracker: this.alertOptions?.signatureSpikeTracker }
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
  if (isKillSwitchActive('payments', env)) return new DisabledProvider();
  const { mode } = resolveCommercialMode(env);
  if (mode === 'sandbox') return new SandboxProvider(env.CLPA_SANDBOX_WEBHOOK_SECRET);
  return new DisabledProvider();
}

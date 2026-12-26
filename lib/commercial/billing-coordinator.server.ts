import { createHash } from 'node:crypto';
import {
  INITIAL_BILLING_STATE,
  billingStatusGrantsAccess,
  canTransition,
  type BillingState,
} from './billing-state-machine';
import {
  createSandboxInvoiceDraft,
  transitionSandboxInvoice,
  type SandboxInvoice,
  type SandboxInvoiceAction,
  type SandboxInvoiceInput,
} from './invoice-sandbox';
import {
  InMemoryInvoiceSequenceStore,
  InvoiceSequenceError,
  createInvoiceSequenceAllocator,
  financialYearForTimestamp,
  resolveInvoiceSequenceAllocator,
  type InvoiceSequenceAllocator,
  type InvoiceSequenceSeries,
} from './invoice-sequence.server';
import { resolveCommercialMode } from './plans';
import {
  SandboxRefundLedger,
  remainingRefundablePaise,
  transitionSandboxRefund,
  type SandboxRefund,
  type SandboxRefundAction,
  type SandboxRefundMode,
} from './refund-sandbox';
import {
  pastDueGraceCapAt,
  resolveLifecyclePolicy,
  trialAccessEndsAt,
  type LifecyclePolicy,
  type LifecyclePolicyOverrides,
} from './subscription-lifecycle';
import {
  BillingEventStore,
  type BillingEventOutcome,
  type NormalizedBillingEvent,
} from './webhook';
import {
  BillingStateError,
  assertBillingStateStore,
  buildBillingStateEnvelope,
  parseBillingStateEnvelope,
  type BillingCoordinatorStatePayload,
  type BillingStateStore,
} from './billing-state-persistence.server';

export {
  BillingStateError,
  assertBillingStateStore,
  type AssertBillingStateStoreOptions,
  type BillingStateErrorCode,
  type BillingStateStore,
} from './billing-state-persistence.server';

/**
 * Sandbox billing coordinator (server-only, PREVIEW / DRY-RUN ONLY).
 *
 * Composes the existing commercial slices into one fail-closed
 * orchestration layer — it adds no new money semantics of its own:
 *  - subscription lifecycle policy: ./subscription-lifecycle (preview
 *    defaults, ownerApproved: false);
 *  - billing state machine + webhook idempotency: ./billing-state-machine
 *    via ./webhook's BillingEventStore (first delivery decides, duplicates
 *    return the prior result and cause no side effects);
 *  - sandbox invoice documents: ./invoice-sandbox;
 *  - sandbox sequence allocation: ./invoice-sequence.server (the only
 *    source of invoice / credit-note numbers; numbers keep their
 *    SANDBOX- prefixes and every allocation is liveIssuance: false);
 *  - sandbox refunds: ./refund-sandbox via SandboxRefundLedger (cumulative
 *    cap against the paid invoice, provider OFF).
 *
 * Hard boundaries:
 *  - Payments are OFF. Construction and every operation re-check
 *    resolveCommercialMode: live mode or paymentsEnabled is refused with
 *    LIVE_MODE_REFUSED, however requested. No provider is contacted, no
 *    real entitlement is ever granted (`realEntitlementGranted: false`;
 *    `previewAccess` only mirrors the sandbox billing status), and no
 *    live tax invoice can be issued (`sandboxOnly: true`,
 *    `liveIssuance: false` on every result). GST treatment and refund
 *    policy remain owner + CA decisions before any live use.
 *  - Fail closed, no silent side effects. Illegal billing/invoice/refund
 *    transitions are refused by the composed modules; a sequence is
 *    allocated only after the document template and transition legality
 *    are pre-validated, and any allocated sequence whose document does
 *    not land (stale/rejected event, failed creation, rejected/cancelled
 *    refund) is marked void so the gap is explained, never reused.
 *  - Idempotent at every seam. Billing events dedupe by event id, invoice
 *    issuance by caller idempotency key, refunds by caller idempotency
 *    key; same key + different request is a conflict that records and
 *    allocates nothing. Derived sequence idempotency keys are hashes, so
 *    a coordinator retry replays the original allocation.
 *  - State is per-process memory (subscription records, invoice/refund
 *    lists) over injected stores. The default sequence allocator is a
 *    fresh in-memory store outside production and refuses to construct
 *    in production without an injected durable store, mirroring
 *    ./invoice-sequence.server. An injected allocator must likewise
 *    declare kind: 'durable', durable: true in production (bogus
 *    kind/durable declarations refuse in every environment), malformed
 *    options/env/mode declarations refuse instead of silently
 *    defaulting, and an env object omitting NODE_ENV or the CLPA_*
 *    commercial-mode keys resolves those keys against process.env —
 *    env:{} never masks a production or live process env. The env
 *    declaration is re-read on every operation, so flipping it to
 *    production/live after construction refuses subsequent work, and
 *    the allocator kind/durable/method declaration is likewise
 *    re-validated per operation (a post-construction mutation to a
 *    bogus declaration refuses). Lifecycle overrides are snapshotted
 *    at construction, state-store declarations are snapshotted per
 *    save/restore, and malformed operation inputs refuse typed
 *    INVALID_INPUT instead of throwing TypeError or returning NaN. saveState/restoreState persist the whole
 *    coordinator state (including event/invoice/refund idempotency keys)
 *    through an injected CAS store — see ./billing-state-persistence.server;
 *    the sequence allocator persists separately through its own store.
 */

export type BillingCoordinatorErrorCode =
  | 'LIVE_MODE_REFUSED'
  | 'INVALID_INPUT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNKNOWN_SUBSCRIPTION'
  | 'UNKNOWN_INVOICE'
  | 'UNKNOWN_REFUND'
  | 'ILLEGAL_TRANSITION'
  | 'INVOICE_EXISTS'
  | 'INVOICE_NOT_PAID'
  | 'REFUND_EXCEEDS_INVOICE';

export class BillingCoordinatorError extends Error {
  readonly code: BillingCoordinatorErrorCode;
  constructor(code: BillingCoordinatorErrorCode, message: string) {
    super(message);
    this.name = 'BillingCoordinatorError';
    this.code = code;
  }
}

function fail(code: BillingCoordinatorErrorCode, message: string): never {
  throw new BillingCoordinatorError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Env keys this module (via resolveCommercialMode) actually reads. */
const ENV_KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_EXTERNAL_AI_ENABLED',
] as const;

/**
 * Effective env fail-closed: a malformed declaration refuses with
 * INVALID_INPUT instead of masking process.env, and declared keys
 * with undefined values (or omitted entirely, e.g. env:{}) resolve
 * against process.env — never as non-production or sandbox. This
 * full inheritance is restrictive in effect here: an inherited
 * production/live/payments declaration only makes this sandbox
 * coordinator refuse; it never enables payments or grants anything.
 * The resolved object is passed explicitly to resolveCommercialMode,
 * whose own partial-env inheritance is restrictive-only.
 */
function effectiveEnv(
  declared: Record<string, string | undefined> | undefined,
): Record<string, string | undefined> {
  // Snapshot the declaration once: the values validated are the
  // values used, even if a getter/mutation flips them afterwards.
  const entries: Array<[string, string | undefined]> =
    declared === undefined ? [] : isRecord(declared) ? Object.entries(declared) : [];
  if (declared !== undefined && !isRecord(declared)) {
    fail('INVALID_INPUT', 'billing coordinator env declaration is malformed; failing closed');
  }
  const declaredByKey = new Map(entries);
  for (const key of ENV_KEYS) {
    const value = declaredByKey.get(key);
    if (value !== undefined && typeof value !== 'string') {
      fail(
        'INVALID_INPUT',
        `billing coordinator env declaration is malformed: ${key} must be a string; failing closed`,
      );
    }
  }
  const env: Record<string, string | undefined> = { ...process.env };
  for (const [key, value] of entries) {
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/**
 * An injected allocator must be structurally sound, and any
 * kind/durable declaration it carries must be exact (allowlisted
 * kind, boolean durable, consistent) in every environment.
 */
function assertAllocatorShape(allocator: InvoiceSequenceAllocator): void {
  if (
    !isRecord(allocator) ||
    typeof allocator.allocate !== 'function' ||
    typeof allocator.markIssued !== 'function' ||
    typeof allocator.markVoid !== 'function' ||
    typeof allocator.gapReport !== 'function'
  ) {
    fail('INVALID_INPUT', 'injected sequence allocator is malformed; failing closed');
  }
  if (allocator.kind !== undefined || allocator.durable !== undefined) {
    if (
      (allocator.kind !== 'durable' && allocator.kind !== 'in-memory') ||
      typeof allocator.durable !== 'boolean' ||
      (allocator.kind === 'durable') !== allocator.durable
    ) {
      fail(
        'INVALID_INPUT',
        'injected sequence allocator kind/durable declaration is inconsistent; refusing it',
      );
    }
  }
}

function assertAllocatorDurableInProduction(
  allocator: InvoiceSequenceAllocator,
  nodeEnv: string | undefined,
): void {
  if (nodeEnv === 'production' && !(allocator.kind === 'durable' && allocator.durable === true)) {
    throw new InvoiceSequenceError(
      'STORE_UNAVAILABLE',
      'Durable invoice sequence store is not configured; sandbox numbering fails closed in production rather than falling back to a local counter.',
    );
  }
}

interface CoordinatorMarkers {
  sandboxOnly: true;
  liveIssuance: false;
  taxAdvice: false;
  paymentsEnabled: false;
  provider: 'off';
  providerCallMade: false;
  realEntitlementGranted: false;
  dryRun: boolean;
}

/** Invoice template: sequence comes from the allocator, never the caller. */
export interface SandboxInvoiceTemplate extends Omit<SandboxInvoiceInput, 'sequence'> {
  /** Timestamp for the draft -> issued transition. */
  issuedAt: string;
  /** Timestamp for issued -> paid; only used on the billing-event path. */
  paidAt?: string;
}

export interface SandboxBillingCoordinatorOptions {
  /** Environment declaration; keys omitted here (NODE_ENV, CLPA_*)
   * resolve against process.env, never as non-production/sandbox. */
  env?: Record<string, string | undefined>;
  /** Only 'dry-run' (default) or 'sandbox'; 'live' is always refused
   * and any other value is malformed, never silently dry-run. */
  mode?: 'dry-run' | 'sandbox' | 'live';
  /** Must declare kind: 'durable', durable: true in production. */
  sequenceAllocator?: InvoiceSequenceAllocator;
  eventStore?: BillingEventStore;
  refundLedger?: SandboxRefundLedger;
  lifecycleOverrides?: LifecyclePolicyOverrides;
}

export interface HandleBillingEventResult extends CoordinatorMarkers {
  outcome: BillingEventOutcome;
  state: BillingState;
  /** Sandbox status mirror only; never a real entitlement grant. */
  previewAccess: boolean;
  duplicate: boolean;
  fingerprintMismatch?: boolean;
  /** Invoice created by this event (or the original, on duplicate). */
  invoice: SandboxInvoice | null;
}

export interface IssueInvoiceResult extends CoordinatorMarkers {
  invoice: SandboxInvoice;
  duplicate: boolean;
}

export interface RequestRefundResult extends CoordinatorMarkers {
  refund: SandboxRefund;
  duplicate: boolean;
  remainingRefundablePaise: number;
}

export interface LifecycleCaps extends CoordinatorMarkers {
  policy: LifecyclePolicy;
  trialAccessEndsAt: number;
  pastDueGraceCapAt: number;
}

export interface SaveBillingStateResult extends CoordinatorMarkers {
  key: string;
  /** CAS revision written (1 for the first save). */
  version: number;
  checksum: string;
  savedAt: string;
  /** Whether the injected store declares itself durable. */
  durable: boolean;
}

export interface RestoreBillingStateResult extends CoordinatorMarkers {
  key: string;
  /** CAS revision restored. */
  version: number;
  checksum: string;
  savedAt: string;
  durable: boolean;
  subscriptionsRestored: number;
}

export interface BillingSnapshot extends CoordinatorMarkers {
  subscriptionId: string;
  state: BillingState;
  previewAccess: boolean;
  invoices: readonly SandboxInvoice[];
  refunds: readonly SandboxRefund[];
  /** Refundable balance of the latest paid invoice, null when none. */
  remainingRefundablePaise: number | null;
  policy: LifecyclePolicy;
}

interface SequenceRef {
  series: InvoiceSequenceSeries;
  financialYear: string;
  sequence: number;
}

interface SubscriptionRecord {
  state: BillingState;
  invoices: SandboxInvoice[];
  invoiceSequenceRefs: Map<string, SequenceRef>;
  refunds: SandboxRefund[];
}

interface IssuedInvoiceRecord {
  fingerprint: string;
  invoiceNumber: string;
  subscriptionId: string;
}

interface RefundRequestRecord {
  fingerprint: string;
  subscriptionId: string;
  invoiceNumber: string;
  creditNoteRef: SequenceRef;
}

const REFUND_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const INVOICING_STATUSES: ReadonlySet<BillingState['status']> = new Set([
  'trialing',
  'active',
  'past_due',
  'grace',
]);

function derivedSequenceKey(kind: string, key: string): string {
  return `coord:${kind}:${createHash('sha256').update(key).digest('hex').slice(0, 48)}`;
}

function invoiceTemplateFingerprint(
  subscriptionId: string,
  template: SandboxInvoiceTemplate,
): string {
  return JSON.stringify([subscriptionId, template]);
}

export class SandboxBillingCoordinator {
  /** Declared env, re-read per operation so flips refuse later work. */
  private readonly declaredEnv: Record<string, string | undefined> | undefined;
  private readonly dryRun: boolean;
  private readonly allocator: InvoiceSequenceAllocator;
  private readonly eventStore: BillingEventStore;
  private readonly refundLedger: SandboxRefundLedger;
  private readonly lifecycleOverrides?: LifecyclePolicyOverrides;
  private readonly subscriptions = new Map<string, SubscriptionRecord>();
  private readonly eventInvoices = new Map<string, string>();
  private readonly issuedByKey = new Map<string, IssuedInvoiceRecord>();
  private readonly refundRequests = new Map<string, RefundRequestRecord>();
  private nextRefundSequence = 1;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: SandboxBillingCoordinatorOptions = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      fail('INVALID_INPUT', 'billing coordinator options are malformed; failing closed');
    }
    this.declaredEnv = options.env;
    const env = effectiveEnv(this.declaredEnv);
    if (options.mode === 'live') {
      fail('LIVE_MODE_REFUSED', 'live billing is refused: payments remain OFF, sandbox only');
    }
    if (
      options.mode !== undefined &&
      options.mode !== 'dry-run' &&
      options.mode !== 'sandbox'
    ) {
      fail(
        'INVALID_INPUT',
        "billing coordinator mode must be 'dry-run' or 'sandbox'; failing closed",
      );
    }
    this.dryRun = options.mode !== 'sandbox';
    if (options.sequenceAllocator !== undefined) {
      assertAllocatorShape(options.sequenceAllocator);
      assertAllocatorDurableInProduction(options.sequenceAllocator, env.NODE_ENV);
    }
    if (
      options.eventStore !== undefined &&
      !(options.eventStore instanceof BillingEventStore)
    ) {
      fail('INVALID_INPUT', 'injected billing event store is malformed; failing closed');
    }
    if (
      options.refundLedger !== undefined &&
      !(options.refundLedger instanceof SandboxRefundLedger)
    ) {
      fail('INVALID_INPUT', 'injected sandbox refund ledger is malformed; failing closed');
    }
    if (options.lifecycleOverrides !== undefined) {
      if (
        typeof options.lifecycleOverrides !== 'object' ||
        options.lifecycleOverrides === null ||
        Array.isArray(options.lifecycleOverrides)
      ) {
        fail('INVALID_INPUT', 'lifecycle overrides are malformed; failing closed');
      }
      // Malformed override values refuse instead of silently reverting
      // to preview defaults in resolveLifecyclePolicy.
      const bounds = { trialDays: 90, pastDueGraceDays: 90, maxExtraOrgSeats: 500 } as const;
      for (const [key, max] of Object.entries(bounds)) {
        const value = options.lifecycleOverrides[key as keyof typeof bounds];
        if (
          value !== undefined &&
          (!Number.isSafeInteger(value) || value < 0 || value > max)
        ) {
          fail(
            'INVALID_INPUT',
            `lifecycle override ${key} must be an integer in 0..${max}; failing closed`,
          );
        }
      }
    }
    this.assertSandbox();
    this.allocator =
      options.sequenceAllocator ??
      (env.NODE_ENV === 'production'
        ? // Throws without an injected durable store: no local fallback.
          resolveInvoiceSequenceAllocator({ env })
        : createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), { env }));
    this.eventStore = options.eventStore ?? new BillingEventStore();
    this.refundLedger = options.refundLedger ?? new SandboxRefundLedger();
    // Snapshot only the known override fields: mutating the caller's
    // object after construction cannot widen caps, and stray flags
    // (e.g. ownerApproved) never enter the policy.
    this.lifecycleOverrides = options.lifecycleOverrides
      ? {
          ...(options.lifecycleOverrides.trialDays !== undefined
            ? { trialDays: options.lifecycleOverrides.trialDays }
            : {}),
          ...(options.lifecycleOverrides.pastDueGraceDays !== undefined
            ? { pastDueGraceDays: options.lifecycleOverrides.pastDueGraceDays }
            : {}),
          ...(options.lifecycleOverrides.maxExtraOrgSeats !== undefined
            ? { maxExtraOrgSeats: options.lifecycleOverrides.maxExtraOrgSeats }
            : {}),
        }
      : undefined;
  }

  private assertSandbox(): void {
    const env = effectiveEnv(this.declaredEnv);
    const { mode, paymentsEnabled } = resolveCommercialMode(env);
    if (mode === 'live' || paymentsEnabled) {
      fail(
        'LIVE_MODE_REFUSED',
        'live billing mode is refused: payments remain OFF, sandbox/dry-run only',
      );
    }
    // Env flipping to production after construction must not let a
    // non-durable allocator keep numbering, and mutating the allocator
    // declaration to a bogus kind/durable/method shape after
    // construction refuses in every environment. (Unset during
    // construction, where the injected/default allocator is checked
    // separately.)
    if (this.allocator) {
      assertAllocatorShape(this.allocator);
      assertAllocatorDurableInProduction(this.allocator, env.NODE_ENV);
    }
  }

  private markers(): CoordinatorMarkers {
    return {
      sandboxOnly: true,
      liveIssuance: false,
      taxAdvice: false,
      paymentsEnabled: false,
      provider: 'off',
      providerCallMade: false,
      realEntitlementGranted: false,
      dryRun: this.dryRun,
    };
  }

  /** Serialize operations so duplicate deliveries cannot race side effects. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private recordFor(subscriptionId: string): SubscriptionRecord {
    let record = this.subscriptions.get(subscriptionId);
    if (!record) {
      record = {
        state: { ...INITIAL_BILLING_STATE },
        invoices: [],
        invoiceSequenceRefs: new Map(),
        refunds: [],
      };
      this.subscriptions.set(subscriptionId, record);
    }
    return record;
  }

  private requireRecord(subscriptionId: string): SubscriptionRecord {
    const record = this.subscriptions.get(subscriptionId);
    if (!record) fail('UNKNOWN_SUBSCRIPTION', `unknown sandbox subscription "${subscriptionId}"`);
    return record;
  }

  private async voidSequence(ref: SequenceRef, at: string): Promise<void> {
    await this.allocator.markVoid({
      series: ref.series,
      financialYear: ref.financialYear,
      sequence: ref.sequence,
      at,
    });
  }

  /**
   * Allocate a sandbox invoice sequence and build draft -> issued
   * (optionally -> paid). The template is pre-validated against a
   * placeholder sequence so a bad template burns nothing; any failure
   * after allocation voids the sequence before rethrowing.
   */
  private async buildInvoice(
    idempotencySource: string,
    template: SandboxInvoiceTemplate,
    pay: boolean,
  ): Promise<{ invoice: SandboxInvoice; ref: SequenceRef }> {
    if (!isRecord(template)) {
      fail('INVALID_INPUT', 'sandbox invoice template is malformed; failing closed');
    }
    const { issuedAt, paidAt, ...draftInput } = template;
    const placeholder = createSandboxInvoiceDraft({ ...draftInput, sequence: 1 });
    transitionSandboxInvoice(placeholder, 'issue', issuedAt);
    if (pay) {
      transitionSandboxInvoice(
        transitionSandboxInvoice(placeholder, 'issue', issuedAt),
        'pay',
        paidAt ?? issuedAt,
      );
    }
    const financialYear = financialYearForTimestamp(template.createdAt);
    const allocation = await this.allocator.allocate({
      series: 'invoice',
      financialYear,
      allocatedAt: template.createdAt,
      idempotencyKey: derivedSequenceKey('inv', idempotencySource),
    });
    if (
      !isRecord(allocation) ||
      !Number.isSafeInteger(allocation.sequence) ||
      allocation.sequence < 1
    ) {
      fail('INVALID_INPUT', 'sequence allocator returned a malformed allocation; failing closed');
    }
    const ref: SequenceRef = {
      series: 'invoice',
      financialYear,
      sequence: allocation.sequence,
    };
    try {
      let invoice = createSandboxInvoiceDraft({
        ...draftInput,
        sequence: allocation.sequence,
      });
      invoice = transitionSandboxInvoice(invoice, 'issue', issuedAt);
      await this.allocator.markIssued({
        series: 'invoice',
        financialYear,
        sequence: allocation.sequence,
        at: issuedAt,
      });
      if (pay) invoice = transitionSandboxInvoice(invoice, 'pay', paidAt ?? issuedAt);
      return { invoice, ref };
    } catch (error) {
      await this.voidSequence(ref, issuedAt).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Apply one verified billing event idempotently. When the event is a
   * payment/checkout success and an invoice template is supplied, a paid
   * sandbox invoice is allocated, issued and paid as part of the same
   * step; duplicates, rejections and stale events cause no allocation
   * (a stale event's pre-allocated sequence is voided, explaining the
   * gap). Illegal transitions come back as outcome 'rejected' with the
   * state unchanged, per BillingEventStore semantics.
   */
  async handleBillingEvent(
    event: NormalizedBillingEvent,
    invoiceTemplate?: SandboxInvoiceTemplate,
  ): Promise<HandleBillingEventResult> {
    return this.enqueue(async () => {
      this.assertSandbox();
      if (
        !event ||
        typeof event.id !== 'string' ||
        event.id.length === 0 ||
        typeof event.subscriptionId !== 'string' ||
        event.subscriptionId.length === 0 ||
        typeof event.type !== 'string'
      ) {
        fail('INVALID_INPUT', 'billing event requires non-empty id, subscriptionId and type');
      }
      if (invoiceTemplate !== undefined && !isRecord(invoiceTemplate)) {
        fail('INVALID_INPUT', 'sandbox invoice template is malformed; failing closed');
      }
      const record = this.recordFor(event.subscriptionId);
      const wantsInvoice =
        invoiceTemplate !== undefined &&
        (event.type === 'checkout.completed' || event.type === 'payment.succeeded');

      if (this.eventStore.has(event.id)) {
        const duplicate = this.eventStore.process(event, record.state);
        const invoiceNumber = this.eventInvoices.get(event.id);
        return {
          ...this.markers(),
          outcome: duplicate.outcome,
          // Report the CURRENT subscription state, not the state captured
          // when the event first applied: a payment webhook replayed after
          // cancellation/expiry must not report preview access again.
          state: { ...record.state },
          previewAccess: billingStatusGrantsAccess(record.state.status),
          duplicate: true,
          fingerprintMismatch: duplicate.fingerprintMismatch,
          invoice:
            record.invoices.find((inv) => inv.invoiceNumber === invoiceNumber) ?? null,
        };
      }

      let built: { invoice: SandboxInvoice; ref: SequenceRef } | null = null;
      if (wantsInvoice && canTransition(record.state.status, event.type)) {
        if (record.invoices.some((inv) => inv.status === 'draft' || inv.status === 'issued')) {
          fail(
            'INVOICE_EXISTS',
            'an unpaid sandbox invoice already exists for this subscription; event not consumed',
          );
        }
        built = await this.buildInvoice(`event:${event.id}`, invoiceTemplate, true);
      }

      const result = this.eventStore.process(event, record.state);
      if (result.outcome !== 'applied') {
        if (built) {
          await this.voidSequence(built.ref, invoiceTemplate!.issuedAt).catch(
            () => undefined,
          );
        }
        return {
          ...this.markers(),
          outcome: result.outcome,
          state: result.state,
          previewAccess: billingStatusGrantsAccess(result.state.status),
          duplicate: false,
          invoice: null,
        };
      }

      record.state = result.state;
      if (built) {
        record.invoices.push(built.invoice);
        record.invoiceSequenceRefs.set(built.invoice.invoiceNumber, built.ref);
        this.eventInvoices.set(event.id, built.invoice.invoiceNumber);
      }
      return {
        ...this.markers(),
        outcome: result.outcome,
        state: { ...result.state },
        previewAccess: billingStatusGrantsAccess(result.state.status),
        duplicate: false,
        invoice: built?.invoice ?? null,
      };
    });
  }

  /**
   * Issue a sandbox invoice for an invoicing-eligible subscription.
   * Idempotent by caller key: same key + same template replays the
   * original invoice; same key + different template conflicts and
   * allocates nothing.
   */
  async issueInvoice(input: {
    subscriptionId: string;
    idempotencyKey: string;
    invoice: SandboxInvoiceTemplate;
  }): Promise<IssueInvoiceResult> {
    return this.enqueue(async () => {
      this.assertSandbox();
      if (!isRecord(input) || typeof input.idempotencyKey !== 'string' || input.idempotencyKey.length === 0) {
        fail('INVALID_INPUT', 'idempotencyKey must be a non-empty string');
      }
      if (typeof input.subscriptionId !== 'string' || input.subscriptionId.length === 0) {
        fail('INVALID_INPUT', 'subscriptionId must be a non-empty string');
      }
      if (!isRecord(input.invoice)) {
        fail('INVALID_INPUT', 'sandbox invoice template is malformed; failing closed');
      }
      const fingerprint = invoiceTemplateFingerprint(input.subscriptionId, input.invoice);
      const prior = this.issuedByKey.get(input.idempotencyKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          fail(
            'IDEMPOTENCY_CONFLICT',
            'idempotency key was already used with a different invoice request',
          );
        }
        const record = this.requireRecord(prior.subscriptionId);
        const invoice = record.invoices.find(
          (inv) => inv.invoiceNumber === prior.invoiceNumber,
        );
        if (!invoice) fail('UNKNOWN_INVOICE', 'recorded sandbox invoice is missing');
        return { ...this.markers(), invoice, duplicate: true };
      }
      const record = this.requireRecord(input.subscriptionId);
      if (!INVOICING_STATUSES.has(record.state.status)) {
        fail(
          'ILLEGAL_TRANSITION',
          `cannot invoice a subscription in status '${record.state.status}'`,
        );
      }
      if (record.invoices.some((inv) => inv.status === 'draft' || inv.status === 'issued')) {
        fail('INVOICE_EXISTS', 'an unpaid sandbox invoice already exists for this subscription');
      }
      const built = await this.buildInvoice(
        `issue:${input.idempotencyKey}`,
        input.invoice,
        false,
      );
      record.invoices.push(built.invoice);
      record.invoiceSequenceRefs.set(built.invoice.invoiceNumber, built.ref);
      this.issuedByKey.set(input.idempotencyKey, {
        fingerprint,
        invoiceNumber: built.invoice.invoiceNumber,
        subscriptionId: input.subscriptionId,
      });
      return { ...this.markers(), invoice: built.invoice, duplicate: false };
    });
  }

  /** Transition the latest (or named) sandbox invoice; illegal moves refuse. */
  async transitionInvoice(input: {
    subscriptionId: string;
    invoiceNumber?: string;
    action: SandboxInvoiceAction;
    at: string;
  }): Promise<SandboxInvoice> {
    return this.enqueue(async () => {
      this.assertSandbox();
      if (
        !isRecord(input) ||
        typeof input.subscriptionId !== 'string' ||
        input.subscriptionId.length === 0
      ) {
        fail('INVALID_INPUT', 'subscriptionId must be a non-empty string');
      }
      const record = this.requireRecord(input.subscriptionId);
      const index =
        input.invoiceNumber === undefined
          ? record.invoices.length - 1
          : record.invoices.findIndex((inv) => inv.invoiceNumber === input.invoiceNumber);
      const current = record.invoices[index];
      if (!current) fail('UNKNOWN_INVOICE', 'no such sandbox invoice for this subscription');
      // Pure transition first: an illegal move throws before any sequence
      // bookkeeping, leaving both untouched.
      const next = transitionSandboxInvoice(current, input.action, input.at);
      if (input.action === 'void') {
        const ref = record.invoiceSequenceRefs.get(current.invoiceNumber);
        if (ref) await this.voidSequence(ref, input.at);
      }
      record.invoices[index] = next;
      return next;
    });
  }

  /**
   * Request a sandbox refund against the latest paid invoice (or a named
   * one). The cumulative cap is checked before allocating a credit-note
   * sequence, so an over-refund burns nothing; the refund module
   * re-enforces the cap exactly. Idempotent by caller key.
   */
  async requestRefund(input: {
    subscriptionId: string;
    idempotencyKey: string;
    reason: string;
    createdAt: string;
    mode: SandboxRefundMode;
    amountPaise?: number;
    invoiceNumber?: string;
  }): Promise<RequestRefundResult> {
    return this.enqueue(async () => {
      this.assertSandbox();
      if (
        !isRecord(input) ||
        typeof input.idempotencyKey !== 'string' ||
        !REFUND_KEY_PATTERN.test(input.idempotencyKey)
      ) {
        fail(
          'INVALID_INPUT',
          'idempotencyKey must be 8..128 chars of [A-Za-z0-9._:-], starting alphanumeric',
        );
      }
      const priorRequest = this.refundRequests.get(input.idempotencyKey);
      if (priorRequest) {
        const fingerprint = JSON.stringify([
          input.subscriptionId,
          priorRequest.invoiceNumber,
          input.mode,
          input.amountPaise ?? null,
          input.reason,
        ]);
        if (priorRequest.fingerprint !== fingerprint) {
          fail(
            'IDEMPOTENCY_CONFLICT',
            'idempotency key was already used with a different refund request',
          );
        }
        const record = this.requireRecord(priorRequest.subscriptionId);
        const refund = this.refundLedger.getByIdempotencyKey(input.idempotencyKey);
        if (!refund) fail('UNKNOWN_REFUND', 'recorded sandbox refund is missing');
        const invoice = record.invoices.find(
          (inv) => inv.invoiceNumber === priorRequest.invoiceNumber,
        );
        return {
          ...this.markers(),
          refund,
          duplicate: true,
          remainingRefundablePaise: invoice
            ? remainingRefundablePaise(
                invoice,
                record.refunds.filter((r) => r.invoiceNumber === invoice.invoiceNumber),
              )
            : refund.remainingAfterPaise,
        };
      }

      const record = this.requireRecord(input.subscriptionId);
      const invoice =
        input.invoiceNumber === undefined
          ? [...record.invoices].reverse().find((inv) => inv.status === 'paid')
          : record.invoices.find((inv) => inv.invoiceNumber === input.invoiceNumber);
      if (!invoice || invoice.status !== 'paid') {
        fail('INVOICE_NOT_PAID', 'refund requires a paid sandbox invoice');
      }
      if (typeof input.reason !== 'string' || input.reason.trim() === '') {
        fail('INVALID_INPUT', 'reason must be non-empty');
      }
      const priorRefunds = record.refunds.filter(
        (r) => r.invoiceNumber === invoice.invoiceNumber,
      );
      const remaining = remainingRefundablePaise(invoice, priorRefunds);
      if (input.mode === 'partial') {
        if (
          typeof input.amountPaise !== 'number' ||
          !Number.isSafeInteger(input.amountPaise) ||
          input.amountPaise < 1
        ) {
          fail('INVALID_INPUT', "amountPaise must be a positive integer (paise) for mode 'partial'");
        }
        if (input.amountPaise > remaining) {
          fail(
            'REFUND_EXCEEDS_INVOICE',
            'refund exceeds the remaining refundable balance of the invoiced total',
          );
        }
      } else if (input.mode === 'full') {
        if (input.amountPaise !== undefined) {
          fail('INVALID_INPUT', "amountPaise must be omitted for mode 'full'");
        }
        if (remaining <= 0) {
          fail('REFUND_EXCEEDS_INVOICE', 'invoice is already fully refunded');
        }
      } else {
        fail('INVALID_INPUT', "mode must be 'partial' or 'full'");
      }

      const financialYear = financialYearForTimestamp(input.createdAt);
      const allocation = await this.allocator.allocate({
        series: 'credit-note',
        financialYear,
        allocatedAt: input.createdAt,
        idempotencyKey: derivedSequenceKey('cn', `refund:${input.idempotencyKey}`),
      });
      if (
        !isRecord(allocation) ||
        !Number.isSafeInteger(allocation.sequence) ||
        allocation.sequence < 1
      ) {
        fail('INVALID_INPUT', 'sequence allocator returned a malformed allocation; failing closed');
      }
      const creditNoteRef: SequenceRef = {
        series: 'credit-note',
        financialYear,
        sequence: allocation.sequence,
      };
      let submitted;
      try {
        submitted = this.refundLedger.submit({
          invoice,
          refundSequence: this.nextRefundSequence,
          creditNoteSequence: allocation.sequence,
          idempotencyKey: input.idempotencyKey,
          reason: input.reason,
          createdAt: input.createdAt,
          mode: input.mode,
          amountPaise: input.amountPaise,
          priorRefunds,
        });
      } catch (error) {
        await this.voidSequence(creditNoteRef, input.createdAt).catch(() => undefined);
        throw error;
      }
      if (!submitted.duplicate) {
        this.nextRefundSequence += 1;
        record.refunds.push(submitted.refund);
      }
      this.refundRequests.set(input.idempotencyKey, {
        fingerprint: JSON.stringify([
          input.subscriptionId,
          invoice.invoiceNumber,
          input.mode,
          input.amountPaise ?? null,
          input.reason,
        ]),
        subscriptionId: input.subscriptionId,
        invoiceNumber: invoice.invoiceNumber,
        creditNoteRef,
      });
      return {
        ...this.markers(),
        refund: submitted.refund,
        duplicate: submitted.duplicate,
        remainingRefundablePaise: remainingRefundablePaise(
          invoice,
          record.refunds.filter((r) => r.invoiceNumber === invoice.invoiceNumber),
        ),
      };
    });
  }

  /**
   * Drive a sandbox refund through its lifecycle. Illegal transitions
   * refuse before any sequence bookkeeping; issuing the credit note marks
   * its sequence issued, and void/reject/cancel marks it void so the
   * number is explained and never reused.
   */
  async transitionRefund(input: {
    idempotencyKey: string;
    action: SandboxRefundAction;
    at: string;
  }): Promise<SandboxRefund> {
    return this.enqueue(async () => {
      this.assertSandbox();
      if (
        !isRecord(input) ||
        typeof input.idempotencyKey !== 'string' ||
        input.idempotencyKey.length === 0
      ) {
        fail('INVALID_INPUT', 'idempotencyKey must be a non-empty string');
      }
      const request = this.refundRequests.get(input.idempotencyKey);
      const current = this.refundLedger.getByIdempotencyKey(input.idempotencyKey);
      if (!request || !current) {
        fail('UNKNOWN_REFUND', 'no sandbox refund recorded for this idempotency key');
      }
      // Pure validation first: illegal moves throw with nothing touched.
      transitionSandboxRefund(current, input.action, input.at);
      if (input.action === 'issue-credit-note') {
        await this.allocator.markIssued({
          series: request.creditNoteRef.series,
          financialYear: request.creditNoteRef.financialYear,
          sequence: request.creditNoteRef.sequence,
          at: input.at,
        });
      } else if (
        input.action === 'void' ||
        input.action === 'reject' ||
        input.action === 'cancel'
      ) {
        await this.voidSequence(request.creditNoteRef, input.at);
      }
      const next = this.refundLedger.applyTransition(
        input.idempotencyKey,
        input.action,
        input.at,
      );
      const record = this.requireRecord(request.subscriptionId);
      const index = record.refunds.findIndex(
        (r) => r.refundNumber === current.refundNumber,
      );
      if (index >= 0) record.refunds[index] = next;
      return next;
    });
  }

  /** Preview lifecycle caps from ./subscription-lifecycle (not owner policy). */
  lifecycleCaps(input: { periodStartMs: number; periodEndMs: number }): LifecycleCaps {
    this.assertSandbox();
    if (
      !isRecord(input) ||
      typeof input.periodStartMs !== 'number' ||
      !Number.isFinite(input.periodStartMs) ||
      typeof input.periodEndMs !== 'number' ||
      !Number.isFinite(input.periodEndMs)
    ) {
      fail(
        'INVALID_INPUT',
        'periodStartMs and periodEndMs must be finite numbers; failing closed',
      );
    }
    const policy = resolveLifecyclePolicy(this.lifecycleOverrides);
    return {
      ...this.markers(),
      policy,
      trialAccessEndsAt: trialAccessEndsAt(input.periodStartMs, policy),
      pastDueGraceCapAt: pastDueGraceCapAt(input.periodEndMs, policy),
    };
  }

  /**
   * Validate the injected state store and snapshot its declaration
   * and methods once: the kind/durable/methods validated are the ones
   * used and reported, so a flipping getter or post-validation
   * mutation cannot smuggle a non-boolean durable flag into a result
   * or swap the CAS/read implementation mid-operation.
   */
  private assertStateStore(store: BillingStateStore): {
    durable: boolean;
    read: BillingStateStore['read'];
    compareAndSwap: BillingStateStore['compareAndSwap'];
  } {
    const env = effectiveEnv(this.declaredEnv);
    assertBillingStateStore(store, { env });
    const kind = store.kind;
    const durable = store.durable;
    const read = store.read;
    const compareAndSwap = store.compareAndSwap;
    if (
      (kind !== 'durable' && kind !== 'in-memory') ||
      typeof durable !== 'boolean' ||
      (kind === 'durable') !== durable ||
      typeof read !== 'function' ||
      typeof compareAndSwap !== 'function' ||
      (env.NODE_ENV === 'production' && !durable)
    ) {
      throw new BillingStateError(
        'STATE_STORE_UNAVAILABLE',
        'billing state store declaration changed during validation; refusing it',
      );
    }
    return { durable, read, compareAndSwap };
  }

  private exportPayload(): BillingCoordinatorStatePayload {
    return structuredClone({
      subscriptions: [...this.subscriptions.entries()].map(([subscriptionId, record]) => ({
        subscriptionId,
        state: record.state,
        invoices: record.invoices,
        invoiceSequenceRefs: [...record.invoiceSequenceRefs.entries()],
        refunds: record.refunds,
      })),
      eventInvoices: [...this.eventInvoices.entries()],
      issuedByKey: [...this.issuedByKey.entries()],
      refundRequests: [...this.refundRequests.entries()],
      nextRefundSequence: this.nextRefundSequence,
      eventStore: this.eventStore.exportState(),
      refundLedger: this.refundLedger.exportState(),
    });
  }

  /**
   * Persist the full coordinator state (subscriptions, invoices, refunds
   * and every idempotency key) as a versioned, checksummed envelope via
   * CAS on the injected store. `expectedVersion` is the revision the
   * caller last saw (null before the first save); a mismatch refuses
   * with STATE_VERSION_CONFLICT and writes nothing. Serialized with all
   * other operations, so the snapshot is never torn. The sequence
   * allocator is not included — it persists via its own CAS store.
   */
  async saveState(
    store: BillingStateStore,
    input: { key: string; expectedVersion: number | null; savedAt: string },
  ): Promise<SaveBillingStateResult> {
    return this.enqueue(async () => {
      this.assertSandbox();
      const stateStore = this.assertStateStore(store);
      const key = isRecord(input) ? input.key : undefined;
      const expectedVersion = isRecord(input) ? input.expectedVersion : undefined;
      const savedAt = isRecord(input) ? input.savedAt : undefined;
      if (typeof key !== 'string' || key.length === 0) {
        throw new BillingStateError('INVALID_INPUT', 'state key must be a non-empty string');
      }
      if (
        expectedVersion !== null &&
        (!Number.isSafeInteger(expectedVersion) || (expectedVersion as number) < 1)
      ) {
        throw new BillingStateError(
          'INVALID_INPUT',
          'expectedVersion must be null (first save) or a positive integer revision',
        );
      }
      if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) {
        throw new BillingStateError('INVALID_INPUT', 'savedAt must be an ISO timestamp');
      }
      const envelope = buildBillingStateEnvelope({
        payload: this.exportPayload(),
        version: ((expectedVersion as number | null) ?? 0) + 1,
        savedAt,
        mode: this.dryRun ? 'dry-run' : 'sandbox',
      });
      let written: boolean;
      try {
        written = await stateStore.compareAndSwap.call(
          store,
          key,
          expectedVersion as number | null,
          envelope,
        );
      } catch (err) {
        if (err instanceof BillingStateError) throw err;
        throw new BillingStateError(
          'STATE_STORE_UNAVAILABLE',
          'billing state store write failed; saving nothing',
        );
      }
      if (typeof written !== 'boolean') {
        throw new BillingStateError(
          'STATE_STORE_UNAVAILABLE',
          'billing state store compareAndSwap returned a non-boolean; saving nothing',
        );
      }
      if (!written) {
        throw new BillingStateError(
          'STATE_VERSION_CONFLICT',
          `billing state "${key}" changed since version ${String(expectedVersion)}; refusing to overwrite`,
        );
      }
      return {
        ...this.markers(),
        key,
        version: envelope.version,
        checksum: envelope.checksum,
        savedAt: envelope.savedAt,
        durable: stateStore.durable,
      };
    });
  }

  /**
   * Restore coordinator state from the injected store, replacing current
   * in-memory state atomically. The stored envelope is fully validated
   * (schema version, sandbox markers, checksum, structure and
   * cross-references) before anything is touched: corrupt, live-mode or
   * version-mismatched state fails closed and current state is left
   * exactly as it was. Idempotency keys (billing events, invoice issue,
   * refunds) survive, so replays after a restart dedupe as before.
   * Note: injected eventStore/refundLedger instances are mutated in
   * place; do not share them with another live coordinator.
   */
  async restoreState(
    store: BillingStateStore,
    input: { key: string },
  ): Promise<RestoreBillingStateResult> {
    return this.enqueue(async () => {
      this.assertSandbox();
      const stateStore = this.assertStateStore(store);
      const key = isRecord(input) ? input.key : undefined;
      if (typeof key !== 'string' || key.length === 0) {
        throw new BillingStateError('INVALID_INPUT', 'state key must be a non-empty string');
      }
      let raw: unknown;
      try {
        raw = await stateStore.read.call(store, key);
      } catch (err) {
        if (err instanceof BillingStateError) throw err;
        throw new BillingStateError(
          'STATE_STORE_UNAVAILABLE',
          'billing state store read failed; restoring nothing',
        );
      }
      if (raw === undefined) {
        // A read must answer null (no state) or the stored value;
        // undefined is a broken store, not an empty one.
        throw new BillingStateError(
          'STATE_STORE_UNAVAILABLE',
          'billing state store read returned undefined; restoring nothing',
        );
      }
      if (raw === null) {
        throw new BillingStateError('STATE_NOT_FOUND', `no billing state stored under "${key}"`);
      }
      const envelope = parseBillingStateEnvelope(raw);
      const payload = structuredClone(envelope.payload);

      // Build replacements first; swap only once everything is ready.
      const subscriptions = new Map<string, SubscriptionRecord>(
        payload.subscriptions.map((sub) => [
          sub.subscriptionId,
          {
            state: sub.state,
            invoices: sub.invoices,
            invoiceSequenceRefs: new Map(sub.invoiceSequenceRefs),
            refunds: sub.refunds,
          },
        ]),
      );
      this.subscriptions.clear();
      for (const [id, record] of subscriptions) this.subscriptions.set(id, record);
      this.eventInvoices.clear();
      for (const [eventId, invoiceNumber] of payload.eventInvoices) {
        this.eventInvoices.set(eventId, invoiceNumber);
      }
      this.issuedByKey.clear();
      for (const [key, issued] of payload.issuedByKey) this.issuedByKey.set(key, issued);
      this.refundRequests.clear();
      for (const [key, request] of payload.refundRequests) this.refundRequests.set(key, request);
      this.nextRefundSequence = payload.nextRefundSequence;
      this.eventStore.restoreState(payload.eventStore);
      this.refundLedger.restoreState(payload.refundLedger);

      return {
        ...this.markers(),
        key,
        version: envelope.version,
        checksum: envelope.checksum,
        savedAt: envelope.savedAt,
        durable: stateStore.durable,
        subscriptionsRestored: subscriptions.size,
      };
    });
  }

  snapshot(subscriptionId: string): BillingSnapshot | null {
    this.assertSandbox();
    if (typeof subscriptionId !== 'string' || subscriptionId.length === 0) {
      fail('INVALID_INPUT', 'subscriptionId must be a non-empty string');
    }
    const record = this.subscriptions.get(subscriptionId);
    if (!record) return null;
    const latestPaid = [...record.invoices].reverse().find((inv) => inv.status === 'paid');
    return {
      ...this.markers(),
      subscriptionId,
      state: { ...record.state },
      previewAccess: billingStatusGrantsAccess(record.state.status),
      invoices: [...record.invoices],
      refunds: [...record.refunds],
      remainingRefundablePaise: latestPaid
        ? remainingRefundablePaise(
            latestPaid,
            record.refunds.filter((r) => r.invoiceNumber === latestPaid.invoiceNumber),
          )
        : null,
      policy: resolveLifecyclePolicy(this.lifecycleOverrides),
    };
  }
}

export function createSandboxBillingCoordinator(
  options: SandboxBillingCoordinatorOptions = {},
): SandboxBillingCoordinator {
  return new SandboxBillingCoordinator(options);
}

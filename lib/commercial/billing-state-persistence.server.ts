import { createHash } from 'node:crypto';
import type { BillingState, BillingStatus } from './billing-state-machine';
import type { SandboxInvoice } from './invoice-sandbox';
import type { InvoiceSequenceSeries } from './invoice-sequence.server';
import type { SandboxRefund, SandboxRefundLedgerState } from './refund-sandbox';
import type { BillingEventStoreState } from './webhook';

/**
 * Durable state persistence for SandboxBillingCoordinator (server-only,
 * SANDBOX / DRY-RUN ONLY — payments OFF, provider 'off', liveIssuance
 * false on every envelope).
 *
 * Mirrors the invoice-sequence CAS pattern (./invoice-sequence.server):
 * the store is injected, `read` returns the raw stored value (unknown, so
 * corruption is detected here, not trusted) and `compareAndSwap` must
 * atomically write only if the current record version equals
 * `expectedVersion` (null = no record yet). A future durable adapter
 * (Firestore transaction etc.) plugs in by implementing BillingStateStore
 * with durable: true; no live backend, credential or provider exists here.
 *
 * Envelope: { schemaVersion, version (CAS revision), savedAt, mode,
 * sandbox markers, checksum, payload }. The checksum is SHA-256 over the
 * canonical (key-sorted) JSON of the payload — tamper/corruption
 * detection, not a signature; it carries no secret.
 *
 * Fail closed on store injection (assertBillingStateStore: malformed
 * env/options, bogus kind/durable declarations, in-memory store in
 * production — an env object without NODE_ENV resolves against
 * process.env, and env/store/envelope declarations are snapshotted
 * once so a flipping getter cannot change what was validated), on
 * envelope build (live/bogus mode, bad
 * version/savedAt, structurally invalid payload), and on restore:
 * unknown schemaVersion, checksum mismatch,
 * structurally invalid payload, broken cross-references, or any
 * live/payments-enabled marker is refused before any coordinator state
 * is touched. The sequence allocator's own state is NOT in this snapshot:
 * it persists through its own CAS store, and the payload holds only the
 * sequence references needed to mark issued/void after a restore.
 */

export const BILLING_STATE_SCHEMA_VERSION = 1;

export type BillingStateErrorCode =
  | 'LIVE_MODE_REFUSED'
  | 'STATE_CORRUPT'
  | 'STATE_VERSION_MISMATCH'
  | 'STATE_VERSION_CONFLICT'
  | 'STATE_NOT_FOUND'
  | 'STATE_STORE_UNAVAILABLE'
  | 'INVALID_INPUT';

export class BillingStateError extends Error {
  readonly code: BillingStateErrorCode;
  constructor(code: BillingStateErrorCode, message: string) {
    super(message);
    this.name = 'BillingStateError';
    this.code = code;
  }
}

function fail(code: BillingStateErrorCode, message: string): never {
  throw new BillingStateError(code, message);
}

export interface PersistedSequenceRef {
  series: InvoiceSequenceSeries;
  financialYear: string;
  sequence: number;
}

export interface PersistedSubscription {
  subscriptionId: string;
  state: BillingState;
  invoices: SandboxInvoice[];
  invoiceSequenceRefs: Array<[string, PersistedSequenceRef]>;
  refunds: SandboxRefund[];
}

export interface PersistedIssuedInvoice {
  fingerprint: string;
  invoiceNumber: string;
  subscriptionId: string;
}

export interface PersistedRefundRequest {
  fingerprint: string;
  subscriptionId: string;
  invoiceNumber: string;
  creditNoteRef: PersistedSequenceRef;
}

/** Everything the coordinator needs to resume with idempotency intact. */
export interface BillingCoordinatorStatePayload {
  subscriptions: PersistedSubscription[];
  /** Billing event id -> invoice number it created. */
  eventInvoices: Array<[string, string]>;
  /** Caller idempotency key -> issued invoice record. */
  issuedByKey: Array<[string, PersistedIssuedInvoice]>;
  /** Caller idempotency key -> refund request record. */
  refundRequests: Array<[string, PersistedRefundRequest]>;
  nextRefundSequence: number;
  eventStore: BillingEventStoreState;
  refundLedger: SandboxRefundLedgerState;
}

export interface BillingStateEnvelope {
  schemaVersion: typeof BILLING_STATE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first save, +1 per successful save. */
  version: number;
  savedAt: string;
  mode: 'dry-run' | 'sandbox';
  sandboxOnly: true;
  liveIssuance: false;
  paymentsEnabled: false;
  provider: 'off';
  /** SHA-256 hex over canonical JSON of payload. */
  checksum: string;
  payload: BillingCoordinatorStatePayload;
}

/**
 * Transactional store boundary, same contract as InvoiceSequenceStore.
 * `compareAndSwap` writes `next` only if the current record version
 * equals `expectedVersion` (null = no record yet).
 */
export interface BillingStateStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: BillingStateEnvelope,
  ): Promise<boolean>;
}

/**
 * Development/test store. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared, refused by
 * the coordinator in production.
 */
export class InMemoryBillingStateStore implements BillingStateStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  private readonly records = new Map<string, unknown>();

  /** Dev/test seeding of a raw stored value (including corrupt fixtures). */
  seedRawForTests(key: string, raw: unknown): void {
    this.records.set(key, structuredClone(raw));
  }

  async read(key: string): Promise<unknown | null> {
    const raw = this.records.get(key);
    return raw === undefined ? null : structuredClone(raw);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: BillingStateEnvelope,
  ): Promise<boolean> {
    const current = this.records.get(key);
    const currentVersion =
      isRecord(current) && Number.isSafeInteger(current.version)
        ? (current.version as number)
        : null;
    if (current === undefined ? expectedVersion !== null : currentVersion !== expectedVersion) {
      return false;
    }
    this.records.set(key, structuredClone(next));
    return true;
  }
}

export interface AssertBillingStateStoreOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

/**
 * Validate an injected billing state store fail-closed, in every
 * environment: malformed options/env declarations refuse instead of
 * masking a production process env, kind is allowlisted, durable must
 * be boolean and consistent with kind (a truthy non-boolean durable
 * previously passed the production check), and production accepts
 * only a durable store — never in-memory persistence.
 */
export function assertBillingStateStore(
  store: BillingStateStore,
  options: AssertBillingStateStoreOptions = {},
): void {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    fail('STATE_STORE_UNAVAILABLE', 'billing state store options are malformed; failing closed');
  }
  // Snapshot declarations once: the values validated are the values
  // used, even if a getter/mutation flips them afterwards.
  const declaredEnv = options.env;
  const declaredNodeEnv = isRecord(declaredEnv) ? declaredEnv.NODE_ENV : undefined;
  if (
    declaredEnv !== undefined &&
    (!isRecord(declaredEnv) ||
      (declaredNodeEnv !== undefined && typeof declaredNodeEnv !== 'string'))
  ) {
    fail('STATE_STORE_UNAVAILABLE', 'billing state env declaration is malformed; failing closed');
  }
  const nodeEnv = declaredNodeEnv ?? process.env.NODE_ENV;
  const storeRecord = isRecord(store) ? store : null;
  const kind = storeRecord?.kind;
  const durable = storeRecord?.durable;
  if (
    !storeRecord ||
    typeof storeRecord.read !== 'function' ||
    typeof storeRecord.compareAndSwap !== 'function'
  ) {
    fail(
      'STATE_STORE_UNAVAILABLE',
      'a billing state store must be injected; no local fallback exists',
    );
  }
  if (
    (kind !== 'durable' && kind !== 'in-memory') ||
    typeof durable !== 'boolean' ||
    (kind === 'durable') !== durable
  ) {
    fail(
      'STATE_STORE_UNAVAILABLE',
      'billing state store kind/durable declaration is inconsistent; refusing it',
    );
  }
  if (nodeEnv === 'production' && !durable) {
    fail(
      'STATE_STORE_UNAVAILABLE',
      'Durable billing state store is not configured; sandbox billing state fails closed in production rather than using in-memory persistence.',
    );
  }
}

/** Canonical JSON: object keys sorted recursively, so checksums are stable. */
const CANONICAL_MAX_DEPTH = 32;
const CANONICAL_MAX_NODES = 100_000;
function canonicalJson(
  value: unknown,
  depth = 0,
  budget = { nodes: CANONICAL_MAX_NODES },
): string {
  // Stored payloads are checksummed before shape validation, so the
  // canonical form must be depth/node bounded: a deeply nested or
  // cyclic stored payload is corrupt state, not a stack overflow.
  if (--budget.nodes < 0 || depth > CANONICAL_MAX_DEPTH) {
    throw new Error('canonical value too large');
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item, depth + 1, budget)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v, depth + 1, budget)}`).join(',')}}`;
}

export function billingStateChecksum(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}

export function buildBillingStateEnvelope(input: {
  payload: BillingCoordinatorStatePayload;
  version: number;
  savedAt: string;
  mode: 'dry-run' | 'sandbox';
}): BillingStateEnvelope {
  // Fail closed on malformed input instead of minting an envelope the
  // parser would refuse (or a live-mode envelope with sandbox markers).
  if (!isRecord(input)) {
    fail('INVALID_INPUT', 'billing state envelope input must be an object');
  }
  // Snapshot once: a flipping mode getter cannot mint a live envelope
  // carrying sandbox markers after validation.
  const mode = input.mode;
  const version = input.version;
  const savedAt = input.savedAt;
  const declaredPayload = input.payload;
  if ((mode as string) === 'live') {
    fail(
      'LIVE_MODE_REFUSED',
      'live billing state is refused: payments remain OFF, sandbox/dry-run only',
    );
  }
  if (mode !== 'dry-run' && mode !== 'sandbox') {
    fail('INVALID_INPUT', "billing state envelope mode must be 'dry-run' or 'sandbox'");
  }
  if (!Number.isSafeInteger(version) || version < 1) {
    fail('INVALID_INPUT', 'billing state envelope version must be a positive integer revision');
  }
  if (typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) {
    fail('INVALID_INPUT', 'billing state envelope savedAt must be an ISO timestamp');
  }
  // Full structural validation, same as restore: a corrupt payload is
  // refused here rather than persisted and only detected on restore.
  let payload: BillingCoordinatorStatePayload;
  try {
    payload = validatePayload(structuredClone(declaredPayload));
  } catch (err) {
    if (err instanceof BillingStateError) throw err;
    fail('INVALID_INPUT', 'billing state envelope payload is not cloneable plain data');
  }
  return {
    schemaVersion: BILLING_STATE_SCHEMA_VERSION,
    version,
    savedAt,
    mode,
    sandboxOnly: true,
    liveIssuance: false,
    paymentsEnabled: false,
    provider: 'off',
    checksum: billingStateChecksum(payload),
    payload,
  };
}

// --- Fail-closed structural validation of untrusted stored values ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function corrupt(message: string): never {
  return fail('STATE_CORRUPT', `stored billing state is corrupt: ${message}`);
}

function reqString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) corrupt(`${field} must be a non-empty string`);
  return value as string;
}

function reqSafeInt(value: unknown, field: string, min: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < min) {
    corrupt(`${field} must be a safe integer >= ${min}`);
  }
  return value as number;
}

function reqArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) corrupt(`${field} must be an array`);
  return value as unknown[];
}

const BILLING_STATUSES: ReadonlySet<string> = new Set<BillingStatus>([
  'incomplete', 'trialing', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired',
]);
const INVOICE_STATUSES: ReadonlySet<string> = new Set(['draft', 'issued', 'paid', 'void']);
const REFUND_STATUSES: ReadonlySet<string> = new Set([
  'requested', 'approved', 'credit-note-issued', 'simulated-settled', 'rejected', 'cancelled', 'void',
]);
const EVENT_OUTCOMES: ReadonlySet<string> = new Set(['applied', 'rejected', 'stale', 'quarantined']);
const FY_PATTERN = /^\d{4}-\d{2}$/;

function validateBillingState(value: unknown, field: string): BillingState {
  if (!isRecord(value)) corrupt(`${field} must be an object`);
  if (!BILLING_STATUSES.has(value.status as string)) corrupt(`${field}.status is unknown`);
  if (typeof value.cancelAtPeriodEnd !== 'boolean') corrupt(`${field}.cancelAtPeriodEnd must be boolean`);
  return value as unknown as BillingState;
}

function validateSequenceRef(value: unknown, field: string): PersistedSequenceRef {
  if (!isRecord(value)) corrupt(`${field} must be an object`);
  if (value.series !== 'invoice' && value.series !== 'credit-note') corrupt(`${field}.series is unknown`);
  if (typeof value.financialYear !== 'string' || !FY_PATTERN.test(value.financialYear)) {
    corrupt(`${field}.financialYear must be YYYY-YY`);
  }
  reqSafeInt(value.sequence, `${field}.sequence`, 1);
  return value as unknown as PersistedSequenceRef;
}

function validateInvoice(value: unknown, field: string): SandboxInvoice {
  if (!isRecord(value)) corrupt(`${field} must be an object`);
  if (value.documentKind !== 'sandbox-invoice') corrupt(`${field}.documentKind is not sandbox-invoice`);
  if (value.sandboxOnly !== true || value.liveIssuance !== false) {
    fail('LIVE_MODE_REFUSED', `stored ${field} is not a sandbox-only document; refusing restore`);
  }
  const number = reqString(value.invoiceNumber, `${field}.invoiceNumber`);
  if (!number.startsWith('SANDBOX-INV-')) corrupt(`${field}.invoiceNumber lacks SANDBOX- prefix`);
  if (!INVOICE_STATUSES.has(value.status as string)) corrupt(`${field}.status is unknown`);
  reqArray(value.lines, `${field}.lines`);
  reqSafeInt(value.grandTotalPaise, `${field}.grandTotalPaise`, 0);
  reqString(value.createdAt, `${field}.createdAt`);
  return value as unknown as SandboxInvoice;
}

function validateRefund(value: unknown, field: string): SandboxRefund {
  if (!isRecord(value)) corrupt(`${field} must be an object`);
  if (value.documentKind !== 'sandbox-refund') corrupt(`${field}.documentKind is not sandbox-refund`);
  if (
    value.sandboxOnly !== true ||
    value.liveIssuance !== false ||
    value.provider !== 'off' ||
    value.providerCallMade !== false
  ) {
    fail('LIVE_MODE_REFUSED', `stored ${field} is not a provider-off sandbox refund; refusing restore`);
  }
  const number = reqString(value.refundNumber, `${field}.refundNumber`);
  if (!number.startsWith('SANDBOX-RF-')) corrupt(`${field}.refundNumber lacks SANDBOX- prefix`);
  reqString(value.invoiceNumber, `${field}.invoiceNumber`);
  reqString(value.idempotencyKey, `${field}.idempotencyKey`);
  if (!REFUND_STATUSES.has(value.status as string)) corrupt(`${field}.status is unknown`);
  reqSafeInt(value.grossRefundPaise, `${field}.grossRefundPaise`, 0);
  if (!isRecord(value.creditNote)) corrupt(`${field}.creditNote must be an object`);
  return value as unknown as SandboxRefund;
}

function validateEntries<T>(
  value: unknown,
  field: string,
  validateValue: (v: unknown, f: string) => T,
): Array<[string, T]> {
  const entries = reqArray(value, field);
  const seenKeys = new Set<string>();
  return entries.map((entry, i) => {
    if (!Array.isArray(entry) || entry.length !== 2) corrupt(`${field}[${i}] must be a [key, value] pair`);
    const key = reqString(entry[0], `${field}[${i}][0]`);
    if (seenKeys.has(key)) corrupt(`${field} has duplicate key "${key}"`);
    seenKeys.add(key);
    return [key, validateValue(entry[1], `${field}[${i}][1]`)] as [string, T];
  });
}

function validatePayload(value: unknown): BillingCoordinatorStatePayload {
  if (!isRecord(value)) corrupt('payload must be an object');

  const subscriptionsRaw = reqArray(value.subscriptions, 'payload.subscriptions');
  const subscriptionIds = new Set<string>();
  const invoicesBySubscription = new Map<string, Set<string>>();
  const subscriptions: PersistedSubscription[] = subscriptionsRaw.map((raw, i) => {
    const field = `payload.subscriptions[${i}]`;
    if (!isRecord(raw)) corrupt(`${field} must be an object`);
    const subscriptionId = reqString(raw.subscriptionId, `${field}.subscriptionId`);
    if (subscriptionIds.has(subscriptionId)) corrupt(`duplicate subscription "${subscriptionId}"`);
    subscriptionIds.add(subscriptionId);
    const invoices = reqArray(raw.invoices, `${field}.invoices`).map((inv, j) =>
      validateInvoice(inv, `${field}.invoices[${j}]`),
    );
    const invoiceNumbers = new Set(invoices.map((inv) => inv.invoiceNumber));
    if (invoiceNumbers.size !== invoices.length) corrupt(`${field} has duplicate invoice numbers`);
    invoicesBySubscription.set(subscriptionId, invoiceNumbers);
    const invoiceSequenceRefs = validateEntries(raw.invoiceSequenceRefs, `${field}.invoiceSequenceRefs`, validateSequenceRef);
    for (const [invoiceNumber] of invoiceSequenceRefs) {
      if (!invoiceNumbers.has(invoiceNumber)) {
        corrupt(`${field}.invoiceSequenceRefs references unknown invoice "${invoiceNumber}"`);
      }
    }
    const refunds = reqArray(raw.refunds, `${field}.refunds`).map((r, j) =>
      validateRefund(r, `${field}.refunds[${j}]`),
    );
    for (const refund of refunds) {
      if (!invoiceNumbers.has(refund.invoiceNumber)) {
        corrupt(`${field} refund references unknown invoice "${refund.invoiceNumber}"`);
      }
    }
    return {
      subscriptionId,
      state: validateBillingState(raw.state, `${field}.state`),
      invoices,
      invoiceSequenceRefs,
      refunds,
    };
  });

  const eventInvoices = validateEntries(value.eventInvoices, 'payload.eventInvoices', (v, f) =>
    reqString(v, f),
  );
  const allInvoiceNumbers = new Set(
    [...invoicesBySubscription.values()].flatMap((set) => [...set]),
  );
  for (const [, invoiceNumber] of eventInvoices) {
    if (!allInvoiceNumbers.has(invoiceNumber)) {
      corrupt(`payload.eventInvoices references unknown invoice "${invoiceNumber}"`);
    }
  }

  const issuedByKey = validateEntries(value.issuedByKey, 'payload.issuedByKey', (v, f) => {
    if (!isRecord(v)) corrupt(`${f} must be an object`);
    return {
      fingerprint: reqString(v.fingerprint, `${f}.fingerprint`),
      invoiceNumber: reqString(v.invoiceNumber, `${f}.invoiceNumber`),
      subscriptionId: reqString(v.subscriptionId, `${f}.subscriptionId`),
    };
  });
  for (const [, issued] of issuedByKey) {
    if (!invoicesBySubscription.get(issued.subscriptionId)?.has(issued.invoiceNumber)) {
      corrupt(`payload.issuedByKey references unknown invoice "${issued.invoiceNumber}"`);
    }
  }

  const refundRequests = validateEntries(value.refundRequests, 'payload.refundRequests', (v, f) => {
    if (!isRecord(v)) corrupt(`${f} must be an object`);
    return {
      fingerprint: reqString(v.fingerprint, `${f}.fingerprint`),
      subscriptionId: reqString(v.subscriptionId, `${f}.subscriptionId`),
      invoiceNumber: reqString(v.invoiceNumber, `${f}.invoiceNumber`),
      creditNoteRef: validateSequenceRef(v.creditNoteRef, `${f}.creditNoteRef`),
    };
  });
  for (const [, request] of refundRequests) {
    if (!invoicesBySubscription.get(request.subscriptionId)?.has(request.invoiceNumber)) {
      corrupt(`payload.refundRequests references unknown invoice "${request.invoiceNumber}"`);
    }
  }

  const nextRefundSequence = reqSafeInt(value.nextRefundSequence, 'payload.nextRefundSequence', 1);

  if (!isRecord(value.eventStore)) corrupt('payload.eventStore must be an object');
  const seen = validateEntries(value.eventStore.seen, 'payload.eventStore.seen', (v, f) => {
    if (!isRecord(v)) corrupt(`${f} must be an object`);
    if (!EVENT_OUTCOMES.has(v.outcome as string)) corrupt(`${f}.outcome is unknown`);
    return {
      fingerprint: reqString(v.fingerprint, `${f}.fingerprint`),
      outcome: v.outcome as BillingEventStoreState['seen'][number][1]['outcome'],
      state: validateBillingState(v.state, `${f}.state`),
    };
  });
  const lastAppliedAt = validateEntries(value.eventStore.lastAppliedAt, 'payload.eventStore.lastAppliedAt', (v, f) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) corrupt(`${f} must be a finite number`);
    return v as number;
  });
  const quarantineLog = reqArray(value.eventStore.quarantineLog, 'payload.eventStore.quarantineLog').map(
    (q, i) => {
      if (!isRecord(q)) corrupt(`payload.eventStore.quarantineLog[${i}] must be an object`);
      return {
        eventId: reqString(q.eventId, `quarantineLog[${i}].eventId`),
        eventType: reqString(q.eventType, `quarantineLog[${i}].eventType`),
      };
    },
  );

  if (!isRecord(value.refundLedger)) corrupt('payload.refundLedger must be an object');
  const ledgerRefunds = reqArray(value.refundLedger.refunds, 'payload.refundLedger.refunds').map(
    (r, i) => validateRefund(r, `payload.refundLedger.refunds[${i}]`),
  );
  const ledgerKeys = new Set(ledgerRefunds.map((r) => r.idempotencyKey));
  if (ledgerKeys.size !== ledgerRefunds.length) corrupt('payload.refundLedger has duplicate idempotency keys');
  // Every refund request must resolve in the ledger, and every subscription
  // refund must be the ledger's refund — otherwise idempotency after
  // restore would silently diverge.
  for (const [key] of refundRequests) {
    if (!ledgerKeys.has(key)) corrupt(`payload.refundRequests key "${key}" missing from refund ledger`);
  }
  const ledgerByNumber = new Map(ledgerRefunds.map((r) => [r.refundNumber, r]));
  for (const subscription of subscriptions) {
    for (const refund of subscription.refunds) {
      const ledgerRefund = ledgerByNumber.get(refund.refundNumber);
      if (!ledgerRefund || ledgerRefund.idempotencyKey !== refund.idempotencyKey) {
        corrupt(`subscription refund "${refund.refundNumber}" does not match refund ledger`);
      }
    }
  }

  return {
    subscriptions,
    eventInvoices,
    issuedByKey,
    refundRequests,
    nextRefundSequence,
    eventStore: { seen, lastAppliedAt, quarantineLog },
    refundLedger: { refunds: ledgerRefunds },
  };
}

/**
 * Validate an untrusted stored value into an envelope, fail-closed.
 * Live/payments markers are refused before checksum so a live snapshot
 * can never be restored into the sandbox coordinator.
 */
export function parseBillingStateEnvelope(raw: unknown): BillingStateEnvelope {
  if (!isRecord(raw)) corrupt('envelope must be an object');
  // Snapshot every declaration once: the values validated are the
  // values returned, even if a getter flips them afterwards.
  const schemaVersion = raw.schemaVersion;
  const mode = raw.mode;
  const sandboxOnly = raw.sandboxOnly;
  const liveIssuance = raw.liveIssuance;
  const paymentsEnabled = raw.paymentsEnabled;
  const provider = raw.provider;
  const rawVersion = raw.version;
  const rawSavedAt = raw.savedAt;
  const checksum = raw.checksum;
  const rawPayload = raw.payload;
  if (schemaVersion !== BILLING_STATE_SCHEMA_VERSION) {
    fail(
      'STATE_VERSION_MISMATCH',
      `unsupported billing state schemaVersion ${String(schemaVersion)}; expected ${BILLING_STATE_SCHEMA_VERSION}`,
    );
  }
  if (
    mode === 'live' ||
    sandboxOnly !== true ||
    liveIssuance !== false ||
    paymentsEnabled !== false ||
    provider !== 'off'
  ) {
    fail(
      'LIVE_MODE_REFUSED',
      'stored billing state is not sandbox/provider-off; refusing restore (payments remain OFF)',
    );
  }
  if (mode !== 'dry-run' && mode !== 'sandbox') corrupt('envelope.mode is unknown');
  const version = reqSafeInt(rawVersion, 'envelope.version', 1);
  const savedAt = reqString(rawSavedAt, 'envelope.savedAt');
  if (Number.isNaN(Date.parse(savedAt))) corrupt('envelope.savedAt must be an ISO timestamp');
  if (typeof checksum !== 'string' || !/^[0-9a-f]{64}$/.test(checksum)) {
    corrupt('envelope.checksum must be a SHA-256 hex digest');
  }
  let recomputedChecksum: string | null = null;
  try {
    recomputedChecksum = billingStateChecksum(rawPayload);
  } catch {
    recomputedChecksum = null;
  }
  if (recomputedChecksum !== checksum) {
    corrupt('envelope.checksum does not match payload');
  }
  return {
    schemaVersion: BILLING_STATE_SCHEMA_VERSION,
    version,
    savedAt,
    mode,
    sandboxOnly: true,
    liveIssuance: false,
    paymentsEnabled: false,
    provider: 'off',
    checksum,
    payload: validatePayload(rawPayload),
  };
}

import { createHash } from 'node:crypto';

/**
 * Consent + data-retention ledger (interface grade, fail-closed).
 *
 * This is the underlying append-only ledger beneath user-rights request
 * handling (lib/user-rights.server.ts); it deliberately does NOT
 * duplicate that module's export/deletion-request lifecycle. It provides:
 *   1. Append-only consent grant/withdraw events per allowlisted purpose,
 *      hash-chained (prevHash) so editing/reordering history is
 *      detectable via verifyConsentChain.
 *   2. Current-consent resolution: the latest event (highest seq) for a
 *      (uid, purpose) wins; missing, withdrawn or unknown-purpose all
 *      deny processing (canProcess). Consent is never inferred.
 *   3. A retention policy table per data category (retentionDays +
 *      legalHold flag) and deletion-ELIGIBILITY evaluation only.
 *
 * Hard limits by construction: there is no delete function here at all.
 * Eligibility results are dry-run (`dryRun: true`) with
 * `deletionPerformed: false` typed as the literal `false`. No durable
 * store or provider is wired; production resolution fails closed (503)
 * without a durable adapter, mirroring audit-log/user-rights. Retention
 * periods and legal-hold defaults below are preview policy, NOT
 * owner/counsel-approved.
 *
 * Store injection is required in every environment: there is no
 * default/fallback store, because a silently minted in-memory ledger
 * would fork consent history across instances. Production and
 * `requireDurable` callers refuse volatile state with 503, matching
 * the user-rights / consent-service boundaries. The in-memory ledger
 * below exists only for explicit injection in dev/test.
 *
 * Naming note: purposes here ('account', 'analytics', 'marketing',
 * 'ai-processing') differ from user-rights CONSENT_PURPOSES
 * ('account_service', 'learning_progress', 'external_ai_processing',
 * 'marketing_communications'). The mapping between the two vocabularies
 * is an owner decision; exports are namespaced LEDGER_* to avoid
 * silently conflating them.
 */

export const CONSENT_RETENTION_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  deletionEnabled: false,
  dryRunOnly: true,
  durableStoreWired: false,
  requiresInjectedStore: true,
  fallbackStore: false,
  algorithm: 'sha256',
  version: 1,
  maxEvents: 10_000,
} as const);

export const CONSENT_LEDGER_GENESIS_HASH = '0'.repeat(64);

const HASH_PATTERN = /^[a-f0-9]{64}$/;
/** Opaque uid shape only: rejects email-shaped / PII-bearing identifiers. */
const UID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const NOTICE_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const DAY_MS = 86_400_000;

export class ConsentRetentionUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'CONSENT_RETENTION_STORE_UNAVAILABLE';
  constructor(
    message = 'Consent-retention store unavailable: durable adapter required in production',
  ) {
    super(message);
    this.name = 'ConsentRetentionUnavailableError';
  }
}

export class ConsentRetentionRequestError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ConsentRetentionRequestError';
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* Consent purposes (allowlist, fail closed)                           */
/* ------------------------------------------------------------------ */

export const LEDGER_CONSENT_PURPOSES = [
  'account',
  'analytics',
  'marketing',
  'ai-processing',
] as const;

export type LedgerConsentPurpose = (typeof LEDGER_CONSENT_PURPOSES)[number];

export function isLedgerConsentPurpose(value: unknown): value is LedgerConsentPurpose {
  return (
    typeof value === 'string' &&
    (LEDGER_CONSENT_PURPOSES as readonly string[]).includes(value)
  );
}

export type ConsentAction = 'grant' | 'withdraw';

export interface ConsentLedgerEventInput {
  eventId?: string;
  uid: string;
  /** Must be an allowlisted purpose; unknown purposes fail closed. */
  purpose: string;
  action: ConsentAction;
  occurredAt?: string | Date;
  /** Consent notice version the user saw, e.g. '2026-12-25'. */
  noticeVersion?: string;
}

export interface ConsentLedgerEvent {
  version: 1;
  seq: number;
  eventId: string;
  uid: string;
  purpose: LedgerConsentPurpose;
  action: ConsentAction;
  occurredAt: string;
  noticeVersion: string | null;
  prevHash: string;
  eventHash: string;
}

export interface ConsentChainVerification {
  ok: boolean;
  failures: string[];
  length: number;
  headHash: string;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Bounded echo of a caller value into a failure/error message. */
function boundedEcho(value: unknown): string {
  try {
    return String(value).slice(0, 128);
  } catch {
    return '<unprintable>';
  }
}

/**
 * Deterministic JSON: object keys sorted at every depth. Depth and
 * node count are bounded so a caller-supplied event with deeply
 * nested extra fields fails verification instead of stack-
 * overflowing the verifier.
 */
const CANONICAL_MAX_DEPTH = 32;
const CANONICAL_MAX_NODES = 10_000;
function canonicalJson(
  value: unknown,
  depth = 0,
  budget = { nodes: CANONICAL_MAX_NODES },
): string {
  if (--budget.nodes < 0 || depth > CANONICAL_MAX_DEPTH) {
    throw new Error('canonical value too large');
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item, depth + 1, budget)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item, depth + 1, budget)}`);
  return `{${entries.join(',')}}`;
}

function hashEvent(event: Omit<ConsentLedgerEvent, 'eventHash'>): string {
  return sha256(canonicalJson(event));
}

function normalizeOccurredAt(value: string | Date | undefined): string {
  if (value === undefined) return new Date().toISOString();
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new ConsentRetentionRequestError('consent event requires a valid occurredAt');
  }
  return new Date(ms).toISOString();
}

function buildEvent(
  input: ConsentLedgerEventInput,
  seq: number,
  prevHash: string,
): ConsentLedgerEvent {
  if (!input || typeof input.uid !== 'string' || !UID_PATTERN.test(input.uid)) {
    throw new ConsentRetentionRequestError('consent event requires an opaque uid');
  }
  if (!isLedgerConsentPurpose(input.purpose)) {
    throw new ConsentRetentionRequestError(
      `unknown consent purpose: ${boundedEcho(input.purpose)}`,
    );
  }
  if (input.action !== 'grant' && input.action !== 'withdraw') {
    throw new ConsentRetentionRequestError(
      `unknown consent action: ${boundedEcho(input.action)}`,
    );
  }
  if (
    input.noticeVersion !== undefined &&
    (typeof input.noticeVersion !== 'string' ||
      !NOTICE_VERSION_PATTERN.test(input.noticeVersion))
  ) {
    throw new ConsentRetentionRequestError('consent event noticeVersion is malformed');
  }
  const occurredAt = normalizeOccurredAt(input.occurredAt);
  const eventId =
    input.eventId ??
    `consent_${seq}_${sha256(`${input.uid}|${input.purpose}|${input.action}|${occurredAt}|${prevHash}`).slice(0, 16)}`;
  if (!EVENT_ID_PATTERN.test(eventId)) {
    throw new ConsentRetentionRequestError('consent event eventId is malformed');
  }
  const unsigned: Omit<ConsentLedgerEvent, 'eventHash'> = {
    version: 1,
    seq,
    eventId,
    uid: input.uid,
    purpose: input.purpose,
    action: input.action,
    occurredAt,
    noticeVersion: input.noticeVersion ?? null,
    prevHash,
  };
  return { ...unsigned, eventHash: hashEvent(unsigned) };
}

/**
 * Verify a consent event chain: seq order, prevHash links, recomputed
 * event hashes, unique eventIds and allowlisted purposes. A hash chain
 * alone cannot detect tail truncation or a full rewrite by the store
 * operator; that needs an externally anchored checkpoint (not wired).
 */
export function verifyConsentChain(
  events: readonly ConsentLedgerEvent[],
): ConsentChainVerification {
  const failures: string[] = [];
  const seenIds = new Set<string>();
  let prevHash = CONSENT_LEDGER_GENESIS_HASH;
  if (!Array.isArray(events)) {
    return {
      ok: false,
      failures: ['events malformed: not an array'],
      length: 0,
      headHash: CONSENT_LEDGER_GENESIS_HASH,
    };
  }
  events.forEach((event, index) => {
    if (!event || typeof event !== 'object') {
      failures.push(`event ${index}: malformed`);
      return;
    }
    if (event.seq !== index) failures.push(`event ${index}: seq ${boundedEcho(event.seq)} != ${index}`);
    if (event.prevHash !== prevHash) failures.push(`event ${index}: prevHash link broken`);
    if (!HASH_PATTERN.test(event.eventHash ?? '')) {
      failures.push(`event ${index}: eventHash malformed`);
    } else {
      const { eventHash, ...unsigned } = event;
      let recomputed: string | null = null;
      try {
        recomputed = hashEvent(unsigned);
      } catch {
        recomputed = null;
      }
      if (recomputed !== eventHash) {
        failures.push(`event ${index}: eventHash mismatch (tampered or too large)`);
      }
    }
    if (!isLedgerConsentPurpose(event.purpose)) {
      failures.push(`event ${index}: unknown purpose ${boundedEcho(event.purpose)}`);
    }
    if (event.action !== 'grant' && event.action !== 'withdraw') {
      failures.push(`event ${index}: unknown action ${boundedEcho(event.action)}`);
    }
    if (seenIds.has(event.eventId)) failures.push(`event ${index}: duplicate eventId`);
    seenIds.add(event.eventId);
    prevHash = event.eventHash;
  });
  return {
    ok: failures.length === 0,
    failures,
    length: events.length,
    headHash:
      events.length &&
      events[events.length - 1] &&
      typeof events[events.length - 1].eventHash === 'string'
        ? events[events.length - 1].eventHash
        : CONSENT_LEDGER_GENESIS_HASH,
  };
}

/* ------------------------------------------------------------------ */
/* Current-consent resolution                                          */
/* ------------------------------------------------------------------ */

export type CurrentConsentStatus = 'granted' | 'withdrawn' | 'missing' | 'unknown_purpose';

export interface CurrentConsent {
  status: CurrentConsentStatus;
  allowed: boolean;
  event: ConsentLedgerEvent | null;
}

/**
 * Latest event (highest seq) for (uid, purpose) decides. Unknown
 * purpose, missing consent and withdrawal all deny.
 */
export function currentConsent(
  events: readonly ConsentLedgerEvent[],
  uid: string,
  purpose: string,
): CurrentConsent {
  if (!isLedgerConsentPurpose(purpose)) {
    return { status: 'unknown_purpose', allowed: false, event: null };
  }
  if (!Array.isArray(events)) {
    return { status: 'missing', allowed: false, event: null };
  }
  let latest: ConsentLedgerEvent | null = null;
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (event.uid === uid && event.purpose === purpose) {
      if (!latest || event.seq > latest.seq) latest = event;
    }
  }
  if (!latest) return { status: 'missing', allowed: false, event: null };
  const granted = latest.action === 'grant';
  return {
    status: granted ? 'granted' : 'withdrawn',
    allowed: granted,
    event: { ...latest },
  };
}

/** Processing gate: true only on a current grant for an allowlisted purpose. */
export function canProcess(
  events: readonly ConsentLedgerEvent[],
  uid: string,
  purpose: string,
): boolean {
  return currentConsent(events, uid, purpose).allowed;
}

/* ------------------------------------------------------------------ */
/* Retention policy + deletion eligibility (dry-run only)              */
/* ------------------------------------------------------------------ */

export type RetentionCategoryId =
  | 'account_profile'
  | 'learning_progress'
  | 'diary_workspace'
  | 'ai_usage'
  | 'analytics_events'
  | 'marketing_contacts'
  | 'consent_records'
  | 'subscriptions_billing'
  | 'security_audit';

export interface RetentionPolicy {
  category: RetentionCategoryId;
  retentionDays: number;
  /**
   * Policy-level legal hold. While true the category is never
   * deletion-eligible and a caller flag cannot clear it; releasing the
   * hold is an owner/counsel policy change, not a per-request flag.
   */
  legalHold: boolean;
  note: string;
}

/** Preview policy only; periods/holds are NOT owner/counsel-approved. */
export const RETENTION_POLICIES: readonly RetentionPolicy[] = [
  {
    category: 'account_profile',
    retentionDays: 365,
    legalHold: false,
    note: 'Account profile after last activity; owner identity verification before any action.',
  },
  {
    category: 'learning_progress',
    retentionDays: 730,
    legalHold: false,
    note: 'Lesson progress and assessment history owned by the user.',
  },
  {
    category: 'diary_workspace',
    retentionDays: 730,
    legalHold: false,
    note: 'Advocate diary/workspace entries may contain third-party matter data; manual review required.',
  },
  {
    category: 'ai_usage',
    retentionDays: 365,
    legalHold: false,
    note: 'AI usage counters; financial reconciliation may require longer retention (owner decision).',
  },
  {
    category: 'analytics_events',
    retentionDays: 180,
    legalHold: false,
    note: 'Product analytics events; shortest-lived category.',
  },
  {
    category: 'marketing_contacts',
    retentionDays: 180,
    legalHold: false,
    note: 'Marketing contact records; withdrawal of marketing consent blocks processing immediately regardless of retention.',
  },
  {
    category: 'consent_records',
    retentionDays: 2555,
    legalHold: true,
    note: 'Consent history is evidence processing was authorised; held while the account exists.',
  },
  {
    category: 'subscriptions_billing',
    retentionDays: 2555,
    legalHold: true,
    note: 'Billing/tax records under statutory obligations; exact period is a counsel/owner decision.',
  },
  {
    category: 'security_audit',
    retentionDays: 1095,
    legalHold: true,
    note: 'Security audit trail for abuse investigation; never self-service deletable.',
  },
] as const;

const POLICY_BY_CATEGORY = new Map(RETENTION_POLICIES.map((p) => [p.category, p]));

export type DeletionEligibilityReason =
  | 'eligible'
  | 'retention_not_expired'
  | 'legal_hold'
  | 'active_subscription'
  | 'legal_obligation'
  | 'unknown_category'
  | 'invalid_input';

export interface DeletionEligibilityInput {
  category: string;
  /** Record creation / last-activity instant retention counts from. */
  createdAt: string | Date;
  now: string | Date;
  /** Per-record legal hold (in addition to any policy-level hold). */
  legalHold?: boolean;
  hasActiveSubscription?: boolean;
  hasLegalObligation?: boolean;
}

export interface DeletionEligibility {
  eligible: boolean;
  /** Always true: this module evaluates eligibility, it never deletes. */
  dryRun: true;
  deletionPerformed: false;
  category: string;
  retentionDays: number | null;
  expiresAt: string | null;
  /** All blocking reason codes, or ['eligible'] when eligible. */
  reasons: DeletionEligibilityReason[];
}

/**
 * Eligible only if retention has expired AND no legal hold (policy or
 * per-record) AND no active subscription AND no legal obligation.
 * Unknown category / invalid dates fail closed. Never deletes.
 */
export function evaluateDeletionEligibility(
  input: DeletionEligibilityInput,
): DeletionEligibility {
  const base = {
    dryRun: true as const,
    deletionPerformed: false as const,
    category: boundedEcho(input?.category ?? ''),
  };
  const policy = POLICY_BY_CATEGORY.get(input?.category as RetentionCategoryId);
  if (!policy) {
    return { ...base, eligible: false, retentionDays: null, expiresAt: null, reasons: ['unknown_category'] };
  }
  const createdMs =
    input.createdAt instanceof Date ? input.createdAt.getTime() : Date.parse(input.createdAt);
  const nowMs = input.now instanceof Date ? input.now.getTime() : Date.parse(input.now);
  if (Number.isNaN(createdMs) || Number.isNaN(nowMs)) {
    return {
      ...base,
      eligible: false,
      retentionDays: policy.retentionDays,
      expiresAt: null,
      reasons: ['invalid_input'],
    };
  }
  const expiresMs = createdMs + policy.retentionDays * DAY_MS;
  if (!Number.isFinite(expiresMs) || Math.abs(expiresMs) > 8.64e15) {
    return {
      ...base,
      eligible: false,
      retentionDays: policy.retentionDays,
      expiresAt: null,
      reasons: ['invalid_input'],
    };
  }
  const reasons: DeletionEligibilityReason[] = [];
  if (policy.legalHold || input.legalHold) reasons.push('legal_hold');
  if (input.hasActiveSubscription) reasons.push('active_subscription');
  if (input.hasLegalObligation) reasons.push('legal_obligation');
  if (nowMs < expiresMs) reasons.push('retention_not_expired');
  return {
    ...base,
    eligible: reasons.length === 0,
    retentionDays: policy.retentionDays,
    expiresAt: new Date(expiresMs).toISOString(),
    reasons: reasons.length === 0 ? ['eligible'] : reasons,
  };
}

/* ------------------------------------------------------------------ */
/* In-memory ledger (interface grade; no persistence/provider)         */
/* ------------------------------------------------------------------ */

export interface ConsentRetentionLedger {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional store. */
  readonly durable: boolean;
  append(input: ConsentLedgerEventInput): ConsentLedgerEvent;
  list(): ConsentLedgerEvent[];
  currentConsent(uid: string, purpose: string): CurrentConsent;
  canProcess(uid: string, purpose: string): boolean;
  verifyChain(): ConsentChainVerification;
  evaluateDeletionEligibility(input: DeletionEligibilityInput): DeletionEligibility;
}

export function createInMemoryConsentRetentionLedger(): ConsentRetentionLedger {
  const events: ConsentLedgerEvent[] = [];
  const seenIds = new Set<string>();
  return {
    kind: 'in-memory',
    durable: false,
    append(input) {
      if (events.length >= CONSENT_RETENTION_POLICY.maxEvents) {
        throw new ConsentRetentionUnavailableError(
          'Consent-retention ledger capacity reached: durable adapter required',
        );
      }
      const prevHash = events.length
        ? events[events.length - 1].eventHash
        : CONSENT_LEDGER_GENESIS_HASH;
      const event = buildEvent(input, events.length, prevHash);
      if (seenIds.has(event.eventId)) {
        throw new ConsentRetentionRequestError(`duplicate consent eventId: ${event.eventId}`);
      }
      seenIds.add(event.eventId);
      events.push(event);
      return { ...event };
    },
    list() {
      return events.map((event) => ({ ...event }));
    },
    currentConsent(uid, purpose) {
      return currentConsent(events, uid, purpose);
    },
    canProcess(uid, purpose) {
      return canProcess(events, uid, purpose);
    },
    verifyChain() {
      return verifyConsentChain(events);
    },
    evaluateDeletionEligibility(input) {
      return evaluateDeletionEligibility(input);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ResolveConsentRetentionLedgerOptions {
  nodeEnv?: string;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected store. Required: no live/default fallback exists. */
  store?: ConsentRetentionLedger;
  /** Refuse a non-durable store even outside production. */
  requireDurable?: boolean;
}

/**
 * An injected store is required in every environment; naming one in
 * env text never enables it and no in-memory fallback is minted.
 * Production / `requireDurable` additionally require the injected
 * store to declare durable. Malformed stores, non-boolean
 * `requireDurable`, malformed env/nodeEnv declarations and
 * conflicting nodeEnv/env declarations fail closed with 503.
 */
export function resolveConsentRetentionLedger(
  options: ResolveConsentRetentionLedgerOptions = {},
): ConsentRetentionLedger {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new ConsentRetentionUnavailableError(
      'A consent-retention store must be injected; no live or preview fallback exists. Failing closed.',
    );
  }
  if (
    options.requireDurable !== undefined &&
    typeof options.requireDurable !== 'boolean'
  ) {
    throw new ConsentRetentionUnavailableError(
      'Consent-retention store unavailable: requireDurable must be a boolean; failing closed.',
    );
  }
  if (
    (options.nodeEnv !== undefined && typeof options.nodeEnv !== 'string') ||
    (options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string')))
  ) {
    throw new ConsentRetentionUnavailableError(
      'Consent-retention store unavailable: env declaration is malformed; failing closed.',
    );
  }
  if (
    options.nodeEnv !== undefined &&
    options.env?.NODE_ENV !== undefined &&
    options.nodeEnv !== options.env.NODE_ENV
  ) {
    throw new ConsentRetentionUnavailableError(
      'Consent-retention store unavailable: conflicting environment declarations; failing closed.',
    );
  }
  const store = options.store;
  if (!store) {
    throw new ConsentRetentionUnavailableError(
      'A consent-retention store must be injected; no live or preview fallback exists. Failing closed.',
    );
  }
  if (
    typeof store.append !== 'function' ||
    typeof store.list !== 'function' ||
    typeof store.currentConsent !== 'function' ||
    typeof store.canProcess !== 'function' ||
    typeof store.verifyChain !== 'function' ||
    typeof store.evaluateDeletionEligibility !== 'function' ||
    (store.kind !== 'durable' && store.kind !== 'in-memory') ||
    typeof store.durable !== 'boolean' ||
    (store.kind === 'durable') !== store.durable
  ) {
    throw new ConsentRetentionUnavailableError(
      'Injected consent-retention store is malformed; failing closed.',
    );
  }
  const nodeEnv = options.nodeEnv ?? options.env?.NODE_ENV ?? process.env.NODE_ENV;
  if (nodeEnv === 'production' && !store.durable) {
    throw new ConsentRetentionUnavailableError(
      'Durable consent-retention store is not configured; consent decisions fail closed in production rather than falling back to in-memory state.',
    );
  }
  if (options.requireDurable === true && !store.durable) {
    throw new ConsentRetentionUnavailableError(
      'Durable consent-retention store is required but not configured; failing closed rather than falling back to in-memory state.',
    );
  }
  return store;
}

/**
 * Privacy hold-out disposition register — infrastructure interface only.
 *
 * Models the disposition workflow for quarantined corpus items by OPAQUE
 * item ID only: no judgment content, no personal data and no free-text
 * fields ever enter this register (unknown fields fail closed; reasons
 * come from a fixed vocabulary). It does NOT read or integrate the
 * judgment pilot, performs no deletion, and has no live backend — the
 * register runs over an injected compare-and-swap store following the
 * pattern in lib/consent-retention-persistence.server.ts.
 *
 * Workflow: quarantined -> under-review -> cleared-for-level-b /
 * permanently-excluded / escalated-to-counsel. Clearance is four-eyes:
 * a senior approval by one reviewer, then clearance by a different
 * reviewer. Cleared items are eligible at Level B at most — this module
 * can never produce Level A or official-verified status, and Gate 0
 * (source legality / privacy / counsel) stays open. Excluded and
 * escalated items are terminal for ingestion eligibility, and the
 * eligibility check fails closed for unknown or malformed items.
 * Summaries are counts-only (no ids).
 */

export type PrivacyDispositionState =
  | 'quarantined'
  | 'under-review'
  | 'cleared-for-level-b'
  | 'permanently-excluded'
  | 'escalated-to-counsel';

export type PrivacyReviewerRole =
  | 'privacy-reviewer'
  | 'senior-privacy-reviewer'
  | 'data-protection-officer'
  | 'counsel';

export type PrivacyDispositionAction =
  | 'begin-review'
  | 'approve-clearance'
  | 'clear-for-level-b'
  | 'permanently-exclude'
  | 'escalate-to-counsel';

export type PrivacyReasonCode =
  | 'privacy-holdout-flagged'
  | 'personal-data-suspected'
  | 'sensitive-data-suspected'
  | 'review-started'
  | 'no-personal-data-found'
  | 'redaction-verified'
  | 'public-record-confirmed'
  | 'personal-data-present'
  | 'sensitive-data-present'
  | 'minor-data-present'
  | 'unlawful-to-process'
  | 'legal-uncertainty'
  | 'counsel-advice-required'
  | 'conflicting-reviewer-views';

export type PrivacyDispositionErrorCode =
  | 'INVALID_ITEM_ID'
  | 'INVALID_REVIEWER_ID'
  | 'UNKNOWN_FIELD'
  | 'UNKNOWN_ACTION'
  | 'TERMINAL_STATE'
  | 'ILLEGAL_TRANSITION'
  | 'ROLE_NOT_PERMITTED'
  | 'REASON_NOT_PERMITTED'
  | 'FOUR_EYES_REQUIRED'
  | 'DUPLICATE_APPROVAL'
  | 'INVALID_TIMESTAMP'
  | 'MALFORMED_ENTRY'
  | 'DUPLICATE_ITEM_ID'
  | 'UNKNOWN_ITEM'
  | 'VERSION_CONFLICT';

export class PrivacyDispositionError extends Error {
  readonly code: PrivacyDispositionErrorCode;
  constructor(code: PrivacyDispositionErrorCode, message: string) {
    super(message);
    this.name = 'PrivacyDispositionError';
    this.code = code;
  }
}

export interface PrivacyDispositionHistoryEntry {
  seq: number;
  action: 'quarantine' | PrivacyDispositionAction;
  from: PrivacyDispositionState | null;
  to: PrivacyDispositionState;
  reviewerId: string;
  reviewerRole: PrivacyReviewerRole;
  reasonCode: PrivacyReasonCode;
  at: string;
}

export interface PrivacyDispositionEntry {
  itemId: string;
  state: PrivacyDispositionState;
  /** Equals history length; doubles as the CAS version. */
  version: number;
  /** Distinct senior reviewer ids who approved clearance (four-eyes). */
  clearanceApprovals: string[];
  history: PrivacyDispositionHistoryEntry[];
}

export interface PrivacyQuarantineInput {
  itemId: string;
  reviewerId: string;
  reviewerRole: PrivacyReviewerRole;
  reasonCode: PrivacyReasonCode;
  at: string;
}

export interface PrivacyDispositionTransition {
  action: PrivacyDispositionAction;
  reviewerId: string;
  reviewerRole: PrivacyReviewerRole;
  reasonCode: PrivacyReasonCode;
  at: string;
}

export interface PrivacyDispositionEligibility {
  eligible: boolean;
  /** Clearance caps at Level B; never Level A, never official-verified. */
  maxLevel: 'B' | null;
  levelA: false;
  officialVerified: false;
  gate0: 'open';
}

export interface PrivacyDispositionSummary {
  total: number;
  quarantined: number;
  underReview: number;
  clearedForLevelB: number;
  permanentlyExcluded: number;
  escalatedToCounsel: number;
  eligible: number;
  ineligible: number;
  gate0: 'open';
  levelA: 0;
  officialVerified: 0;
}

/** Opaque ids only: no spaces, no '@', no path separators, bounded length. */
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const TERMINAL: ReadonlySet<PrivacyDispositionState> = new Set([
  'cleared-for-level-b',
  'permanently-excluded',
  'escalated-to-counsel',
]);

const QUARANTINE_ROLES: ReadonlySet<string> = new Set([
  'privacy-reviewer', 'senior-privacy-reviewer', 'data-protection-officer',
]);
const QUARANTINE_REASONS: ReadonlySet<string> = new Set([
  'privacy-holdout-flagged', 'personal-data-suspected', 'sensitive-data-suspected',
]);

interface ActionRule {
  from: readonly PrivacyDispositionState[];
  to: PrivacyDispositionState;
  roles: ReadonlySet<string>;
  reasons: ReadonlySet<string>;
}

const CLEARANCE_REASONS: ReadonlySet<string> = new Set([
  'no-personal-data-found', 'redaction-verified', 'public-record-confirmed',
]);
const SENIOR_ROLES: ReadonlySet<string> = new Set([
  'senior-privacy-reviewer', 'data-protection-officer',
]);

const ACTION_RULES: Record<PrivacyDispositionAction, ActionRule> = {
  'begin-review': {
    from: ['quarantined'],
    to: 'under-review',
    roles: QUARANTINE_ROLES,
    reasons: new Set(['review-started']),
  },
  'approve-clearance': {
    from: ['under-review'],
    to: 'under-review',
    roles: SENIOR_ROLES,
    reasons: CLEARANCE_REASONS,
  },
  'clear-for-level-b': {
    from: ['under-review'],
    to: 'cleared-for-level-b',
    roles: SENIOR_ROLES,
    reasons: CLEARANCE_REASONS,
  },
  'permanently-exclude': {
    from: ['quarantined', 'under-review'],
    to: 'permanently-excluded',
    roles: new Set(['senior-privacy-reviewer', 'data-protection-officer', 'counsel']),
    reasons: new Set([
      'personal-data-present', 'sensitive-data-present',
      'minor-data-present', 'unlawful-to-process',
    ]),
  },
  'escalate-to-counsel': {
    from: ['quarantined', 'under-review'],
    to: 'escalated-to-counsel',
    roles: new Set([
      'privacy-reviewer', 'senior-privacy-reviewer', 'data-protection-officer', 'counsel',
    ]),
    reasons: new Set([
      'legal-uncertainty', 'counsel-advice-required', 'conflicting-reviewer-views',
    ]),
  },
};

function fail(code: PrivacyDispositionErrorCode, message: string): never {
  throw new PrivacyDispositionError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rejectUnknownFields(input: unknown, allowed: readonly string[]): void {
  if (!isRecord(input)) fail('UNKNOWN_FIELD', 'Input must be an object.');
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) {
      fail('UNKNOWN_FIELD', `Unknown field "${key}": the register stores opaque ids, roles and reason codes only.`);
    }
  }
}

/** Bounded echo of a caller value into an error message. */
function boundedEcho(value: unknown): string {
  try {
    return String(value).slice(0, 128);
  } catch {
    return '<unprintable>';
  }
}

function requireOpaqueId(value: unknown, code: 'INVALID_ITEM_ID' | 'INVALID_REVIEWER_ID', label: string): string {
  if (typeof value !== 'string' || !OPAQUE_ID.test(value)) {
    fail(code, `${label} must be an opaque id (letters, digits, dot, dash, underscore; max 128 chars).`);
  }
  return value as string;
}

function requireTimestamp(value: unknown, notBefore?: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value)) || new Date(value).toISOString() !== value) {
    fail('INVALID_TIMESTAMP', 'Timestamp must be a canonical ISO-8601 UTC string.');
  }
  if (notBefore !== undefined && value < notBefore) {
    fail('INVALID_TIMESTAMP', 'Timestamp must not precede the previous history entry.');
  }
  return value as string;
}

export function createQuarantinedDisposition(input: PrivacyQuarantineInput): PrivacyDispositionEntry {
  rejectUnknownFields(input, ['itemId', 'reviewerId', 'reviewerRole', 'reasonCode', 'at']);
  const itemId = requireOpaqueId(input?.itemId, 'INVALID_ITEM_ID', 'itemId');
  const reviewerId = requireOpaqueId(input?.reviewerId, 'INVALID_REVIEWER_ID', 'reviewerId');
  if (!QUARANTINE_ROLES.has(input.reviewerRole)) {
    fail('ROLE_NOT_PERMITTED', `Role ${boundedEcho(input.reviewerRole)} may not quarantine items.`);
  }
  if (!QUARANTINE_REASONS.has(input.reasonCode)) {
    fail('REASON_NOT_PERMITTED', `Reason ${boundedEcho(input.reasonCode)} is not a quarantine reason code.`);
  }
  const at = requireTimestamp(input.at);
  return {
    itemId,
    state: 'quarantined',
    version: 1,
    clearanceApprovals: [],
    history: [{
      seq: 1, action: 'quarantine', from: null, to: 'quarantined',
      reviewerId, reviewerRole: input.reviewerRole, reasonCode: input.reasonCode, at,
    }],
  };
}

export function transitionPrivacyDisposition(
  entry: PrivacyDispositionEntry,
  transition: PrivacyDispositionTransition,
): PrivacyDispositionEntry {
  return applyTransition(validatePrivacyDisposition(entry), transition);
}

function applyTransition(
  current: PrivacyDispositionEntry,
  transition: PrivacyDispositionTransition,
): PrivacyDispositionEntry {
  rejectUnknownFields(transition, ['action', 'reviewerId', 'reviewerRole', 'reasonCode', 'at']);
  const rule =
    typeof transition?.action === 'string' &&
    Object.prototype.hasOwnProperty.call(ACTION_RULES, transition.action)
      ? ACTION_RULES[transition.action as PrivacyDispositionAction]
      : undefined;
  if (!rule) fail('UNKNOWN_ACTION', `Unknown disposition action: ${boundedEcho(transition?.action)}`);
  if (TERMINAL.has(current.state)) {
    fail('TERMINAL_STATE', `Item is ${current.state}; no further disposition transitions are permitted.`);
  }
  if (!rule.from.includes(current.state)) {
    fail('ILLEGAL_TRANSITION', `Cannot ${transition.action} an item in state ${current.state}.`);
  }
  const reviewerId = requireOpaqueId(transition.reviewerId, 'INVALID_REVIEWER_ID', 'reviewerId');
  if (!rule.roles.has(transition.reviewerRole)) {
    fail('ROLE_NOT_PERMITTED', `Role ${boundedEcho(transition.reviewerRole)} may not ${transition.action}.`);
  }
  if (!rule.reasons.has(transition.reasonCode)) {
    fail('REASON_NOT_PERMITTED', `Reason ${boundedEcho(transition.reasonCode)} is not permitted for ${transition.action}.`);
  }
  const at = requireTimestamp(transition.at, current.history[current.history.length - 1].at);

  const clearanceApprovals = [...current.clearanceApprovals];
  if (transition.action === 'approve-clearance') {
    if (clearanceApprovals.includes(reviewerId)) {
      fail('DUPLICATE_APPROVAL', 'This reviewer has already approved clearance; four-eyes needs distinct reviewers.');
    }
    clearanceApprovals.push(reviewerId);
  }
  if (transition.action === 'clear-for-level-b') {
    if (clearanceApprovals.length === 0 || clearanceApprovals.includes(reviewerId)) {
      fail('FOUR_EYES_REQUIRED', 'Clearance requires a prior senior approval by a different reviewer.');
    }
  }

  return {
    itemId: current.itemId,
    state: rule.to,
    version: current.version + 1,
    clearanceApprovals,
    history: [
      ...current.history.map((h) => ({ ...h })),
      {
        seq: current.version + 1,
        action: transition.action,
        from: current.state,
        to: rule.to,
        reviewerId,
        reviewerRole: transition.reviewerRole,
        reasonCode: transition.reasonCode,
        at,
      },
    ],
  };
}

/**
 * Strict stored-record validation: exact field set, then the history is
 * replayed through the state machine and must reproduce the entry
 * exactly — a forged cleared state or four-eyes shortcut fails closed.
 */
export function validatePrivacyDisposition(raw: unknown): PrivacyDispositionEntry {
  const malformed = (message: string): never => fail('MALFORMED_ENTRY', message);
  if (!isRecord(raw)) malformed('Disposition entry must be an object.');
  const entry = raw as Record<string, unknown>;
  const allowed = ['itemId', 'state', 'version', 'clearanceApprovals', 'history'];
  for (const key of Object.keys(entry)) {
    if (!allowed.includes(key)) malformed(`Unknown field "${key}" in disposition entry.`);
  }
  if (!Array.isArray(entry.history) || entry.history.length === 0) {
    malformed('Disposition entry history must be a non-empty array.');
  }
  const history = entry.history as unknown[];
  let replayed: PrivacyDispositionEntry;
  try {
    const first = history[0];
    if (!isRecord(first) || first.action !== 'quarantine') {
      malformed('First history entry must be the quarantine intake.');
    }
    replayed = createQuarantinedDisposition({
      itemId: entry.itemId as string,
      reviewerId: (first as Record<string, unknown>).reviewerId as string,
      reviewerRole: (first as Record<string, unknown>).reviewerRole as PrivacyReviewerRole,
      reasonCode: (first as Record<string, unknown>).reasonCode as PrivacyReasonCode,
      at: (first as Record<string, unknown>).at as string,
    });
    for (const step of history.slice(1)) {
      if (!isRecord(step)) malformed('History entries must be objects.');
      const record = step as Record<string, unknown>;
      replayed = applyTransition(replayed, {
        action: record.action as PrivacyDispositionAction,
        reviewerId: record.reviewerId as string,
        reviewerRole: record.reviewerRole as PrivacyReviewerRole,
        reasonCode: record.reasonCode as PrivacyReasonCode,
        at: record.at as string,
      });
    }
  } catch (err) {
    if (err instanceof PrivacyDispositionError && err.code === 'MALFORMED_ENTRY') throw err;
    malformed(`Disposition history does not replay: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (JSON.stringify(replayed!) !== JSON.stringify({
    itemId: entry.itemId,
    state: entry.state,
    version: entry.version,
    clearanceApprovals: entry.clearanceApprovals,
    history: entry.history,
  })) {
    malformed('Disposition entry does not match its replayed history.');
  }
  return replayed!;
}

export function dispositionEligibility(
  entry: PrivacyDispositionEntry | null | undefined,
): PrivacyDispositionEligibility {
  let eligible = false;
  if (entry !== null && entry !== undefined) {
    try {
      eligible = validatePrivacyDisposition(entry).state === 'cleared-for-level-b';
    } catch {
      eligible = false; // malformed records fail closed
    }
  }
  return {
    eligible,
    maxLevel: eligible ? 'B' : null,
    levelA: false,
    officialVerified: false,
    gate0: 'open',
  };
}

export function isIngestionEligible(entry: PrivacyDispositionEntry | null | undefined): boolean {
  return dispositionEligibility(entry).eligible;
}

/** Counts-only summary; no item ids leave this function. */
export function summarizePrivacyDispositions(
  entries: readonly PrivacyDispositionEntry[],
): PrivacyDispositionSummary {
  const summary: PrivacyDispositionSummary = {
    total: 0, quarantined: 0, underReview: 0, clearedForLevelB: 0,
    permanentlyExcluded: 0, escalatedToCounsel: 0, eligible: 0, ineligible: 0,
    gate0: 'open', levelA: 0, officialVerified: 0,
  };
  const seen = new Set<string>();
  for (const raw of entries) {
    const entry = validatePrivacyDisposition(raw);
    if (seen.has(entry.itemId)) fail('DUPLICATE_ITEM_ID', `Duplicate disposition item id: ${entry.itemId}`);
    seen.add(entry.itemId);
    summary.total += 1;
    if (entry.state === 'quarantined') summary.quarantined += 1;
    else if (entry.state === 'under-review') summary.underReview += 1;
    else if (entry.state === 'cleared-for-level-b') summary.clearedForLevelB += 1;
    else if (entry.state === 'permanently-excluded') summary.permanentlyExcluded += 1;
    else summary.escalatedToCounsel += 1;
    if (entry.state === 'cleared-for-level-b') summary.eligible += 1;
    else summary.ineligible += 1;
  }
  return summary;
}

/**
 * Injected store, mirroring the consent-ledger CAS pattern: `read`
 * returns the raw stored record (never trusted), `compareAndSwap`
 * writes only if the current record version equals `expectedVersion`
 * (null = no record yet). No delete operation exists by design.
 */
export interface PrivacyDispositionStore {
  read(itemId: string): Promise<unknown>;
  compareAndSwap(
    itemId: string,
    expectedVersion: number | null,
    record: PrivacyDispositionEntry,
  ): Promise<boolean>;
}

/** Synthetic/test store only; not a live backend. */
export class InMemoryPrivacyDispositionStore implements PrivacyDispositionStore {
  private readonly records = new Map<string, unknown>();

  async read(itemId: string): Promise<unknown> {
    const record = this.records.get(itemId);
    return record === undefined ? undefined : structuredClone(record);
  }

  async compareAndSwap(
    itemId: string,
    expectedVersion: number | null,
    record: PrivacyDispositionEntry,
  ): Promise<boolean> {
    const current = this.records.get(itemId);
    const currentVersion = isRecord(current) && Number.isSafeInteger(current.version)
      ? (current.version as number)
      : null;
    if (current === undefined ? expectedVersion !== null : currentVersion !== expectedVersion) {
      return false;
    }
    this.records.set(itemId, structuredClone(record));
    return true;
  }
}

export class PrivacyDispositionRegister {
  constructor(private readonly store: PrivacyDispositionStore) {
    if (!store || typeof store.read !== 'function' || typeof store.compareAndSwap !== 'function') {
      throw new PrivacyDispositionError('MALFORMED_ENTRY', 'A store with read/compareAndSwap is required.');
    }
  }

  async get(itemId: string): Promise<PrivacyDispositionEntry | null> {
    requireOpaqueId(itemId, 'INVALID_ITEM_ID', 'itemId');
    const raw = await this.store.read(itemId);
    if (raw === undefined || raw === null) return null;
    return validatePrivacyDisposition(raw);
  }

  /** Fail-closed: unknown or corrupted records are never eligible. */
  async isEligible(itemId: string): Promise<boolean> {
    try {
      return isIngestionEligible(await this.get(itemId));
    } catch (err) {
      if (err instanceof PrivacyDispositionError && err.code === 'MALFORMED_ENTRY') return false;
      throw err;
    }
  }

  async quarantine(input: PrivacyQuarantineInput): Promise<PrivacyDispositionEntry> {
    const entry = createQuarantinedDisposition(input);
    const swapped = await this.store.compareAndSwap(entry.itemId, null, entry);
    if (!swapped) fail('VERSION_CONFLICT', `Item ${entry.itemId} already has a disposition record.`);
    return entry;
  }

  async transition(
    itemId: string,
    transition: PrivacyDispositionTransition & { expectedVersion?: number },
  ): Promise<PrivacyDispositionEntry> {
    const { expectedVersion, ...pure } = transition ?? ({} as PrivacyDispositionTransition);
    const current = await this.get(itemId);
    if (current === null) fail('UNKNOWN_ITEM', `No disposition record for item ${itemId}.`);
    if (expectedVersion !== undefined && expectedVersion !== current!.version) {
      fail('VERSION_CONFLICT', `Expected version ${expectedVersion}, found ${current!.version}.`);
    }
    const next = transitionPrivacyDisposition(current!, pure);
    const swapped = await this.store.compareAndSwap(itemId, current!.version, next);
    if (!swapped) fail('VERSION_CONFLICT', `Item ${itemId} changed concurrently; retry from a fresh read.`);
    return next;
  }
}

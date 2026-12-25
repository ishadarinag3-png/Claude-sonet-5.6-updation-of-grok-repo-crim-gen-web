/**
 * Gate 0 source-register validator (interface only, fail-closed).
 *
 * Validates the *shape and internal consistency* of an injected Gate 0
 * source-register record: opaque source ids, the exact status
 * vocabulary of `reports/JUDGMENT-SOURCE-REGISTER.md` /
 * `reports/DATA-LICENSING-REGISTER.md` (as tracked in
 * `reports/GATE0-PER-SOURCE-EVIDENCE-PACK-2026-12-25.md`), and the
 * evidence fields those registers require per source (terms capture +
 * SHA-256, robots.txt position, permitted method, rate limit,
 * redistribution/commercial-reuse position, privacy/anonymisation
 * duties, written permission where required, Sim review).
 *
 * This module creates no clearance and contacts nothing. No source is
 * cleared by this code: a record claiming the `Cleared` status without
 * complete evidence, a counsel sign-off reference and an owner/Sim
 * sign-off reference fails closed, and even a fully consistent record
 * only means "if authentic, this record satisfies every check below" —
 * authenticity, and any actual status upgrade, remain with counsel and
 * the owner outside this code. `gate0Closed` and `launchReady` are
 * literally `false` in every verdict: Gate 0 remains open and Level A
 * remains 0 until a separate owner/counsel decision recorded elsewhere.
 *
 * Pure and deterministic: no I/O, no environment, no network, no clock
 * (capture timestamps are shape-checked only; no freshness window is
 * invented). Output is counts, statuses and reason codes only; evidence
 * references, hashes and position text are never echoed, so nothing
 * sensitive can leak through a verdict.
 */

/**
 * Exact per-source status vocabulary. The first ten are the starting
 * statuses copied unchanged in the Gate 0 registers/evidence pack; no
 * current source holds any other status. `Cleared` is the future
 * status a source may only claim with complete evidence plus counsel
 * and owner/Sim sign-off references (see below) — defining the token
 * clears nothing.
 */
export const GATE0_SOURCE_STATUSES = [
  'Blocked pending terms/reuse review',
  'Blocked — official/licensed/manual channel only',
  'Blocked pending reuse review',
  'Blocked pending terms review',
  'Deferred',
  'CC-BY-4.0 stated; underlying-rights position for counsel',
  'Prohibited for this product',
  'Rights/provenance unverified; not a primary source',
  'Proprietary editorial material; never copy',
  'Not started',
  'Cleared',
] as const;

export type Gate0SourceStatus = (typeof GATE0_SOURCE_STATUSES)[number];

export const GATE0_CLEARED_STATUS: Gate0SourceStatus = 'Cleared';

/** Permitted acquisition methods named in the source register. */
export const GATE0_PERMITTED_METHODS = ['API', 'bulk', 'manual', 'licence'] as const;

export type Gate0PermittedMethod = (typeof GATE0_PERMITTED_METHODS)[number];

/** Fail-closed bound on register size; the real register has 12 rows. */
export const GATE0_MAX_SOURCES = 1000;

export interface Gate0RegisterSummary {
  total: number;
  byStatus: Record<Gate0SourceStatus, number>;
  clearedClaimed: number;
  withCompleteEvidence: number;
  withCounselSignOff: number;
}

export interface Gate0RegisterVerdict {
  /** Shape/consistency only; never authenticity, clearance or launch. */
  valid: boolean;
  reasons: string[];
  summary: Gate0RegisterSummary;
  gate0Closed: false;
  launchReady: false;
}

const STATUS_SET = new Set<string>(GATE0_SOURCE_STATUSES);
const METHOD_SET = new Set<string>(GATE0_PERMITTED_METHODS);

const TOP_KEYS = new Set(['sources']);
const SOURCE_KEYS = new Set([
  'sourceId', 'status', 'evidence', 'counselSignOffRef', 'ownerSignOffRef',
]);
const EVIDENCE_KEYS = new Set([
  'termsCaptureRef', 'termsSha256', 'robotsTxtPosition', 'capturedAt',
  'capturedByRef', 'simReviewRef', 'permittedMethod', 'rateLimit',
  'redistributionPosition', 'privacyDuties', 'writtenPermission',
]);
const PERMISSION_KEYS = new Set(['required', 'reference']);

/** Opaque ids only (e.g. `G0-SRC-001`); names are never required/echoed. */
const SOURCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SAFE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const TBD_RE = /^tbd\b/i;
const MAX_TEXT = 512;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function flagUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  prefix: string,
  reasons: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      // Field name only (never its value), and only when plainly safe.
      reasons.push(SAFE_KEY_RE.test(key) ? `unknown-field:${prefix}${key}` : 'unknown-field');
    }
  }
}

/**
 * A recorded evidence value: a non-empty, bounded string that is not a
 * `TBD` placeholder. The evidence pack is full of TBDs by design; a TBD
 * is unfilled evidence and must never validate a clearance claim.
 */
function isRecordedText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= MAX_TEXT &&
    !TBD_RE.test(value.trim())
  );
}

function emptySummary(): Gate0RegisterSummary {
  const byStatus = {} as Record<Gate0SourceStatus, number>;
  for (const status of GATE0_SOURCE_STATUSES) byStatus[status] = 0;
  return {
    total: 0,
    byStatus,
    clearedClaimed: 0,
    withCompleteEvidence: 0,
    withCounselSignOff: 0,
  };
}

/**
 * Validate one source's evidence object. Returns true only when every
 * required field is present and well-formed. Partial evidence fails
 * closed whatever the source status: half-filled evidence must not
 * read as progress toward clearance.
 */
function validateEvidence(
  evidence: unknown,
  label: string,
  reasons: string[],
): boolean {
  if (!isPlainObject(evidence)) {
    reasons.push(`evidence-malformed:${label}`);
    return false;
  }
  const before = reasons.length;
  flagUnknownKeys(evidence, EVIDENCE_KEYS, 'evidence.', reasons);

  for (const field of [
    'termsCaptureRef', 'robotsTxtPosition', 'capturedByRef', 'simReviewRef',
    'rateLimit', 'redistributionPosition', 'privacyDuties',
  ] as const) {
    if (!isRecordedText(evidence[field])) {
      reasons.push(`evidence-${field}-missing:${label}`);
    }
  }
  if (typeof evidence.termsSha256 !== 'string' || !SHA256_RE.test(evidence.termsSha256)) {
    reasons.push(`evidence-termsSha256-malformed:${label}`);
  }
  const capturedAt = evidence.capturedAt;
  if (
    typeof capturedAt !== 'string' ||
    !ISO_RE.test(capturedAt) ||
    !Number.isFinite(Date.parse(capturedAt))
  ) {
    reasons.push(`evidence-capturedAt-malformed:${label}`);
  }
  if (typeof evidence.permittedMethod !== 'string' || !METHOD_SET.has(evidence.permittedMethod)) {
    reasons.push(`evidence-permittedMethod-unknown:${label}`);
  }

  // Written permission where required: the requirement itself must be
  // recorded either way, and a reference must exist exactly when it is
  // required (a stray reference contradicts "not required").
  const permission = evidence.writtenPermission;
  if (!isPlainObject(permission) || typeof permission.required !== 'boolean') {
    reasons.push(`evidence-writtenPermission-malformed:${label}`);
  } else {
    flagUnknownKeys(permission, PERMISSION_KEYS, 'evidence.writtenPermission.', reasons);
    if (permission.required && !isRecordedText(permission.reference)) {
      reasons.push(`evidence-writtenPermission-reference-missing:${label}`);
    }
    if (!permission.required && permission.reference !== undefined) {
      reasons.push(`evidence-writtenPermission-reference-unexpected:${label}`);
    }
  }
  return reasons.length === before;
}

export function validateGate0Register(record: unknown): Gate0RegisterVerdict {
  const reasons: string[] = [];
  const summary = emptySummary();
  const verdict = (): Gate0RegisterVerdict => ({
    valid: reasons.length === 0,
    reasons,
    summary,
    gate0Closed: false,
    launchReady: false,
  });

  if (!isPlainObject(record)) {
    reasons.push('record-not-object');
    return verdict();
  }
  flagUnknownKeys(record, TOP_KEYS, '', reasons);

  if (!Array.isArray(record.sources)) {
    reasons.push('sources-malformed');
    return verdict();
  }
  if (record.sources.length === 0) {
    // An empty register proves nothing and must not read as clear.
    reasons.push('sources-empty');
    return verdict();
  }
  if (record.sources.length > GATE0_MAX_SOURCES) {
    reasons.push('sources-too-many');
    return verdict();
  }

  const seenIds = new Set<string>();
  for (const source of record.sources) {
    if (!isPlainObject(source)) {
      reasons.push('source-malformed');
      continue;
    }
    flagUnknownKeys(source, SOURCE_KEYS, 'sources.', reasons);
    summary.total += 1;

    const idOk = typeof source.sourceId === 'string' && SOURCE_ID_RE.test(source.sourceId);
    // Reasons carry the opaque id only when it is itself well-formed.
    const label = idOk ? (source.sourceId as string) : 'unknown-source';
    if (!idOk) {
      reasons.push('source-id-malformed');
    } else if (seenIds.has(label)) {
      reasons.push(`source-duplicate:${label}`);
    } else {
      seenIds.add(label);
    }

    const statusOk = typeof source.status === 'string' && STATUS_SET.has(source.status);
    if (!statusOk) {
      reasons.push(`status-unknown:${label}`);
    } else {
      summary.byStatus[source.status as Gate0SourceStatus] += 1;
    }
    const clearedClaimed = statusOk && source.status === GATE0_CLEARED_STATUS;
    if (clearedClaimed) summary.clearedClaimed += 1;

    // Evidence: optional before clearance, complete-or-invalid always,
    // and mandatory before a `Cleared` claim can validate.
    let evidenceComplete = false;
    if (source.evidence === undefined) {
      if (clearedClaimed) reasons.push(`cleared-without-evidence:${label}`);
    } else {
      evidenceComplete = validateEvidence(source.evidence, label, reasons);
      if (evidenceComplete) summary.withCompleteEvidence += 1;
    }

    // Sign-off references: opaque, recorded (never TBD). Counsel plus
    // owner/Sim sign-off are what may upgrade a status in the register;
    // both are mandatory before a `Cleared` claim can validate.
    const counselOk = isRecordedText(source.counselSignOffRef);
    if (source.counselSignOffRef !== undefined && !counselOk) {
      reasons.push(`counsel-sign-off-malformed:${label}`);
    }
    if (counselOk) summary.withCounselSignOff += 1;
    if (clearedClaimed && !counselOk) {
      reasons.push(`cleared-without-counsel-sign-off:${label}`);
    }

    const ownerOk = isRecordedText(source.ownerSignOffRef);
    if (source.ownerSignOffRef !== undefined && !ownerOk) {
      reasons.push(`owner-sign-off-malformed:${label}`);
    }
    if (clearedClaimed && !ownerOk) {
      reasons.push(`cleared-without-owner-sign-off:${label}`);
    }
  }

  return verdict();
}

/**
 * Phase 07 registry foundation (P07.01–P07.04).
 * Pure policy only: does not retrieve URLs, verify documents, authorize writes,
 * or determine binding law. All approval metadata requires a trusted review
 * workflow before persistence or use in a publication gate.
 */
export interface SourceRecord {
  id: string;
  issuer: string;
  jurisdiction: string;
  sourceClass: 'primary' | 'discovery-only';
  officialUrl: string;
  revision: string;
  status: 'active' | 'retired' | 'replaced';
  reviewState: 'pending' | 'reviewed';
  reviewedAt: string | null;
  reviewerId: string | null;
  health: 'unknown' | 'reachable' | 'failed';
  lastAttemptedCheck: string | null;
  lastSuccessfulCheck: string | null;
  permissions: { read: boolean; store: boolean; quote: boolean; export: boolean };
  replacementHistory: ReadonlyArray<{
    previousUrl: string;
    previousRevision: string;
    changedAt: string;
    reason: string;
    changeKind: 'relocation' | 'material-change';
  }>;
}

export interface EvidenceReference {
  sourceId: string;
  sourceRevision: string;
  documentUrl: string;
  documentRevision: string;
  pinpoint: string;
}

export type PrimaryReferenceAssessment = {
  status: 'blocked' | 'ready-for-review';
  reasons: string[];
};

const MAX_URL_LENGTH = 600;
const MAX_ID_LENGTH = 256;
// Evidence dates more than a day ahead of the local clock are declarations
// from the future, not observations; small skew is tolerated.
const FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

function parseSecureUrl(value: unknown): URL | null {
  try {
    if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || value !== value.trim()) return null;
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed : null;
  } catch {
    return null;
  }
}

function nonblank(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Accept calendar dates or explicit-offset ISO timestamps; reject rolled-over dates. */
function validEvidenceDate(value: string | null): boolean {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(value);
  if (!match || match[0] !== value) return false;
  const day = new Date(`${match[1]}T00:00:00Z`);
  const parsed = Date.parse(value);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === match[1] &&
    Number.isFinite(parsed) && parsed <= Date.now() + FUTURE_SKEW_MS;
}

/** Snapshot the fields assessment relies on, exactly once. */
function snapshotSource(value: unknown): SourceRecord | null {
  try {
    if (!isRecord(value)) return null;
    const permissions = value.permissions;
    return {
      id: value.id, issuer: value.issuer, jurisdiction: value.jurisdiction,
      sourceClass: value.sourceClass, officialUrl: value.officialUrl,
      revision: value.revision, status: value.status, reviewState: value.reviewState,
      reviewedAt: value.reviewedAt, reviewerId: value.reviewerId, health: value.health,
      lastAttemptedCheck: value.lastAttemptedCheck,
      lastSuccessfulCheck: value.lastSuccessfulCheck,
      permissions: isRecord(permissions)
        ? { read: permissions.read, store: permissions.store, quote: permissions.quote, export: permissions.export }
        : { read: false, store: false, quote: false, export: false },
      replacementHistory: [],
    } as SourceRecord;
  } catch {
    return null;
  }
}

function snapshotReference(value: unknown): EvidenceReference | null {
  try {
    if (!isRecord(value)) return null;
    return {
      sourceId: value.sourceId, sourceRevision: value.sourceRevision,
      documentUrl: value.documentUrl, documentRevision: value.documentRevision,
      pinpoint: value.pinpoint,
    } as EvidenceReference;
  } catch {
    return null;
  }
}

/**
 * Fail closed for missing, stale, discovery-only or inaccessible evidence.
 * Same-origin is an initial conservative restriction; separate official
 * document origins require explicit registration and review in a later step.
 * A ready-for-review result is NOT proof of the proposition or legal approval.
 */
export function assessPrimaryReference(
  sourceInput: SourceRecord,
  referenceInput: EvidenceReference,
): PrimaryReferenceAssessment {
  const source = snapshotSource(sourceInput);
  const reference = snapshotReference(referenceInput);
  if (!source || !reference) return { status: 'blocked', reasons: ['missing-source-identity'] };
  const reasons: string[] = [];
  if (source.sourceClass !== 'primary') reasons.push('discovery-only');
  if (source.status !== 'active') reasons.push('inactive-source');
  if (!nonblank(source.id) || !nonblank(source.issuer) || !nonblank(source.jurisdiction) ||
      !nonblank(source.revision)) reasons.push('missing-source-identity');
  if (source.reviewState !== 'reviewed' ||
      !validEvidenceDate(source.reviewedAt) || !nonblank(source.reviewerId)) reasons.push('source-review-required');
  if (source.health !== 'reachable' ||
      !validEvidenceDate(source.lastAttemptedCheck) || !validEvidenceDate(source.lastSuccessfulCheck) ||
      source.lastAttemptedCheck !== source.lastSuccessfulCheck) reasons.push('source-check-required');
  if (source.permissions.read !== true) reasons.push('read-not-permitted');
  if (reference.sourceId !== source.id || reference.sourceRevision !== source.revision) reasons.push('source-version-mismatch');
  if (!nonblank(reference.documentRevision) || !nonblank(reference.pinpoint)) reasons.push('document-evidence-incomplete');

  const portal = parseSecureUrl(source.officialUrl);
  const document = parseSecureUrl(reference.documentUrl);
  if (!portal || !document || portal.origin !== document.origin) {
    reasons.push('unapproved-document-origin');
  } else if (portal.pathname === document.pathname && portal.search === document.search) {
    reasons.push('portal-is-not-document-evidence');
  }

  return { status: reasons.length ? 'blocked' : 'ready-for-review', reasons };
}

/** Record observed health only; a failed attempt never erases successful evidence. */
export function recordSourceHealthCheck(
  sourceInput: SourceRecord,
  checkedAt: string,
  health: 'reachable' | 'failed',
): SourceRecord {
  if (health !== 'reachable' && health !== 'failed') {
    throw new RangeError('Invalid source health observation');
  }
  let source: SourceRecord;
  try {
    if (!isRecord(sourceInput)) throw new Error('malformed');
    const permissions = sourceInput.permissions;
    const history = sourceInput.replacementHistory;
    if (!isRecord(permissions) || !Array.isArray(history) || history.length > 1000) {
      throw new Error('malformed');
    }
    source = {
      id: sourceInput.id, issuer: sourceInput.issuer, jurisdiction: sourceInput.jurisdiction,
      sourceClass: sourceInput.sourceClass, officialUrl: sourceInput.officialUrl,
      revision: sourceInput.revision, status: sourceInput.status,
      reviewState: sourceInput.reviewState, reviewedAt: sourceInput.reviewedAt,
      reviewerId: sourceInput.reviewerId, health: sourceInput.health,
      lastAttemptedCheck: sourceInput.lastAttemptedCheck,
      lastSuccessfulCheck: sourceInput.lastSuccessfulCheck,
      permissions: {
        read: permissions.read === true, store: permissions.store === true,
        quote: permissions.quote === true, export: permissions.export === true,
      },
      replacementHistory: history.map((entry) => {
        if (!isRecord(entry)) throw new Error('malformed');
        return {
          previousUrl: entry.previousUrl, previousRevision: entry.previousRevision,
          changedAt: entry.changedAt, reason: entry.reason, changeKind: entry.changeKind,
        } as SourceRecord['replacementHistory'][number];
      }),
    };
  } catch {
    throw new RangeError('Invalid stored source record');
  }
  if ((source.lastAttemptedCheck !== null && !validEvidenceDate(source.lastAttemptedCheck)) ||
      (source.lastSuccessfulCheck !== null && !validEvidenceDate(source.lastSuccessfulCheck))) {
    throw new RangeError('Invalid stored source check date');
  }
  if (!validEvidenceDate(checkedAt) ||
      (source.lastAttemptedCheck !== null && Date.parse(checkedAt) < Date.parse(source.lastAttemptedCheck)) ||
      (source.lastSuccessfulCheck !== null && Date.parse(checkedAt) < Date.parse(source.lastSuccessfulCheck))) {
    throw new RangeError('Invalid or out-of-order source check date');
  }
  // A failure takes precedence over conflicting observations at the same instant.
  if (health === 'reachable' && source.health === 'failed' &&
      source.lastAttemptedCheck !== null && Date.parse(checkedAt) === Date.parse(source.lastAttemptedCheck)) {
    throw new RangeError('A successful retry must follow the failed check');
  }
  return {
    ...source,
    health,
    lastAttemptedCheck: checkedAt,
    lastSuccessfulCheck: health === 'reachable' ? checkedAt : source.lastSuccessfulCheck,
  };
}

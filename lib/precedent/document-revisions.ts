/** P07.05–P07.06: private provenance chain; no storage, publication or approval.
 * Fail closed: revisions are snapshotted exactly once into plain copies, so
 * flipping getters or later mutation cannot rewrite the chain.
 */
export interface DocumentRevision {
  decisionId: string;
  revisionId: string;
  previousRevisionId: string | null;
  sourceId: string;
  sourceRevision: string;
}

const MAX_HISTORY = 1000;
const MAX_ID_LENGTH = 256;

function snapshotRevision(value: unknown): DocumentRevision {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('malformed');
    const record = value as Record<string, unknown>;
    const decisionId = record.decisionId;
    const revisionId = record.revisionId;
    const previousRevisionId = record.previousRevisionId;
    const sourceId = record.sourceId;
    const sourceRevision = record.sourceRevision;
    const validId = (v: unknown): v is string =>
      typeof v === 'string' && v.trim().length > 0 && v === v.trim() && v.length <= MAX_ID_LENGTH;
    if (!validId(decisionId) || !validId(revisionId) || !validId(sourceId) || !validId(sourceRevision)) {
      throw new Error('malformed');
    }
    if (previousRevisionId !== null && !validId(previousRevisionId)) throw new Error('malformed');
    return {
      decisionId, revisionId,
      previousRevisionId: previousRevisionId as string | null,
      sourceId, sourceRevision,
    };
  } catch {
    throw new RangeError('Missing or malformed document provenance identity');
  }
}

function equalRevision(a: DocumentRevision, b: DocumentRevision): boolean {
  return a.decisionId === b.decisionId && a.revisionId === b.revisionId &&
    a.previousRevisionId === b.previousRevisionId && a.sourceId === b.sourceId &&
    a.sourceRevision === b.sourceRevision;
}

/** Append to the exact current head, or replay identical evidence without duplication. */
export function appendDocumentRevision(
  history: readonly DocumentRevision[], next: DocumentRevision,
): readonly DocumentRevision[] {
  if (!Array.isArray(history) || history.length > MAX_HISTORY) {
    throw new RangeError('Invalid or mismatched document revision history');
  }
  const nextSnapshot = snapshotRevision(next);
  const historySnapshots = history.map(snapshotRevision);
  const seen = new Set<string>();
  let previous: string | null = null;
  for (const revision of historySnapshots) {
    if (revision.decisionId !== nextSnapshot.decisionId ||
        revision.previousRevisionId !== previous || seen.has(revision.revisionId)) {
      throw new RangeError('Invalid or mismatched document revision history');
    }
    seen.add(revision.revisionId);
    previous = revision.revisionId;
  }
  const existing = historySnapshots.find(revision => revision.revisionId === nextSnapshot.revisionId);
  if (existing) {
    if (!equalRevision(existing, nextSnapshot)) throw new RangeError('Conflicting document revision identity');
    return historySnapshots;
  }
  if (nextSnapshot.previousRevisionId !== previous) throw new RangeError('Stale document revision predecessor');
  return [...historySnapshots, nextSnapshot];
}

/** P07.05–P07.07: private identity assessment only; never merges or publishes records.
 * Fail closed: malformed or oversized declarations throw RangeError, and every
 * record is snapshotted exactly once so flipping getters cannot evade conflicts.
 */
export interface DecisionIdentity {
  decisionId: string;
  courtId: string;
  matterIds: readonly string[];
  neutralCitation: string | null;
  reportedCitations: readonly string[];
  documentRevision: string;
}

export type DecisionIdentityAssessment = {
  status: 'new' | 'existing' | 'conflict';
  conflictingDecisionIds: string[];
};

const MAX_RECORDS = 1000;
const MAX_ID_LENGTH = 256;
const MAX_CITATION_LENGTH = 512;
const MAX_CITATIONS = 100;

function citationKey(value: string | null): string {
  return (value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function snapshotIdentity(value: unknown): DecisionIdentity {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('malformed');
    const record = value as Record<string, unknown>;
    const decisionId = record.decisionId;
    const courtId = record.courtId;
    const documentRevision = record.documentRevision;
    const matterIds = record.matterIds;
    const neutralCitation = record.neutralCitation;
    const reportedCitations = record.reportedCitations;
    const validId = (v: unknown): v is string =>
      typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_ID_LENGTH;
    if (!validId(decisionId) || !validId(courtId) || !validId(documentRevision)) throw new Error('malformed');
    if (!Array.isArray(matterIds) || matterIds.length > MAX_CITATIONS ||
        !matterIds.every(validId)) throw new Error('malformed');
    if (neutralCitation !== null &&
        (typeof neutralCitation !== 'string' || neutralCitation.length > MAX_CITATION_LENGTH)) {
      throw new Error('malformed');
    }
    if (!Array.isArray(reportedCitations) || reportedCitations.length > MAX_CITATIONS ||
        !reportedCitations.every(v => typeof v === 'string' && v.length <= MAX_CITATION_LENGTH)) {
      throw new Error('malformed');
    }
    return {
      decisionId, courtId, documentRevision,
      matterIds: [...matterIds],
      neutralCitation: neutralCitation as string | null,
      reportedCitations: [...reportedCitations],
    };
  } catch {
    throw new RangeError('Missing stable decision, court or document revision identity');
  }
}

/** Matter IDs alone cannot identify a decision: a proceeding may have many orders. */
export function assessDecisionIdentity(
  incoming: DecisionIdentity,
  existing: readonly DecisionIdentity[],
): DecisionIdentityAssessment {
  if (!Array.isArray(existing) || existing.length > MAX_RECORDS) {
    throw new RangeError('Missing stable decision, court or document revision identity');
  }
  const incomingSnapshot = snapshotIdentity(incoming);
  const existingSnapshots = existing.map(snapshotIdentity);
  const neutral = citationKey(incomingSnapshot.neutralCitation);
  const reported = new Set(incomingSnapshot.reportedCitations.map(citationKey).filter(Boolean));
  const matching = existingSnapshots.filter(record => record.decisionId === incomingSnapshot.decisionId);
  const conflicts = new Set<string>();
  if (matching.length > 1 || matching.some(record => record.courtId !== incomingSnapshot.courtId)) {
    conflicts.add(incomingSnapshot.decisionId);
  }
  // The same decision id carrying a different neutral citation is an identity
  // conflict, never a silent match.
  if (neutral !== '' && matching.some(record => {
    const other = citationKey(record.neutralCitation);
    return other !== '' && other !== neutral;
  })) {
    conflicts.add(incomingSnapshot.decisionId);
  }
  for (const record of existingSnapshots) {
    if (record.decisionId === incomingSnapshot.decisionId) continue;
    if ((neutral !== '' && neutral === citationKey(record.neutralCitation)) ||
        record.reportedCitations.some(citation => reported.has(citationKey(citation)))) {
      conflicts.add(record.decisionId);
    }
  }
  if (conflicts.size) return { status: 'conflict', conflictingDecisionIds: [...conflicts].sort() };
  return { status: matching.length ? 'existing' : 'new', conflictingDecisionIds: [] };
}

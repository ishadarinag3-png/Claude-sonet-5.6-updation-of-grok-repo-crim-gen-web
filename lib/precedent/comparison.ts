/** P07.08: pure comparison projection of trusted, currently authorized snapshots.
 * Not an authorization, publication or legal-review service. Resolve access server-side.
 * Fail closed: malformed, oversized or getter-flipping inputs are snapshotted
 * exactly once and never partially trusted.
 */
const fields = ['facts', 'statutoryVersion', 'arguments', 'reasons', 'result', 'pinpoint', 'distinguishingFacts'] as const;
type Field = typeof fields[number];
export interface ComparisonRef {
  decisionId: string;
  documentRevision: string;
  editorialRevision: string;
}
export interface ComparisonRecord extends ComparisonRef {
  issueId: string;
  reviewState: 'reviewed' | 'pending';
  access: 'permitted' | 'restricted';
  publication: 'published' | 'withdrawn' | 'draft';
  fields: Record<Field, string | null>;
}
export type ComparisonResult =
  | { status: 'unavailable'; left: ComparisonRecord | null; right: ComparisonRecord | null }
  | { status: 'ready'; rows: { field: Field; left: string | null; right: string | null }[] };

const MAX_RECORDS = 1000;
const MAX_ID_LENGTH = 256;
const MAX_FIELD_LENGTH = 20000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
}

/** Snapshot one record's relevant fields exactly once; null if malformed. */
function snapshotRecord(value: unknown): ComparisonRecord | null {
  try {
    if (!isRecord(value)) return null;
    const decisionId = value.decisionId;
    const documentRevision = value.documentRevision;
    const editorialRevision = value.editorialRevision;
    const issueId = value.issueId;
    const reviewState = value.reviewState;
    const access = value.access;
    const publication = value.publication;
    const rawFields = value.fields;
    if (![decisionId, documentRevision, editorialRevision, issueId].every(validId)) return null;
    if (!isRecord(rawFields)) return null;
    const projected = {} as Record<Field, string | null>;
    for (const field of fields) {
      const fieldValue = rawFields[field];
      if (fieldValue === null || fieldValue === undefined) projected[field] = null;
      else if (typeof fieldValue === 'string' && fieldValue.length <= MAX_FIELD_LENGTH) projected[field] = fieldValue;
      else return null;
    }
    return {
      decisionId: decisionId as string, documentRevision: documentRevision as string,
      editorialRevision: editorialRevision as string, issueId: issueId as string,
      reviewState: reviewState as ComparisonRecord['reviewState'],
      access: access as ComparisonRecord['access'],
      publication: publication as ComparisonRecord['publication'],
      fields: projected,
    };
  } catch {
    return null;
  }
}

function snapshotRef(value: unknown): ComparisonRef | null {
  try {
    if (!isRecord(value)) return null;
    const decisionId = value.decisionId;
    const documentRevision = value.documentRevision;
    const editorialRevision = value.editorialRevision;
    if (![decisionId, documentRevision, editorialRevision].every(validId)) return null;
    return {
      decisionId: decisionId as string,
      documentRevision: documentRevision as string,
      editorialRevision: editorialRevision as string,
    };
  } catch {
    return null;
  }
}

function eligible(issueId: string, ref: ComparisonRef, records: readonly ComparisonRecord[]): ComparisonRecord | null {
  const matches = records.filter(r => r.issueId === issueId && r.decisionId === ref.decisionId &&
    r.documentRevision === ref.documentRevision && r.editorialRevision === ref.editorialRevision);
  if (matches.length !== 1) return null;
  const r = matches[0];
  if (r.reviewState !== 'reviewed' || r.access !== 'permitted' || r.publication !== 'published') return null;
  return r;
}

export function compareIssue(issueId: string, leftRef: ComparisonRef, rightRef: ComparisonRef, records: readonly ComparisonRecord[]): ComparisonResult {
  try {
    const leftSnapshot = snapshotRef(leftRef);
    const rightSnapshot = snapshotRef(rightRef);
    if (!validId(issueId) || !leftSnapshot || !rightSnapshot ||
        !Array.isArray(records) || records.length > MAX_RECORDS) {
      return { status: 'unavailable', left: null, right: null };
    }
    const snapshots: ComparisonRecord[] = [];
    for (const record of records) {
      const snapshot = snapshotRecord(record);
      // A malformed row could be a duplicate of an eligible identity; the
      // whole projection is ambiguous, so fail closed.
      if (!snapshot) return { status: 'unavailable', left: null, right: null };
      snapshots.push(snapshot);
    }
    const left = eligible(issueId, leftSnapshot, snapshots);
    const right = leftSnapshot.decisionId === rightSnapshot.decisionId
      ? null : eligible(issueId, rightSnapshot, snapshots);
    if (!left || !right) return { status: 'unavailable', left, right };
    return { status: 'ready', rows: fields.map(field => ({ field, left: left.fields[field], right: right.fields[field] })) };
  } catch {
    return { status: 'unavailable', left: null, right: null };
  }
}

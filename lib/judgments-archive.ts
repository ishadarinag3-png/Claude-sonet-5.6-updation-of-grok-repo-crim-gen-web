/**
 * J-01 Judgments archive draft records (additive).
 *
 * Maps the already-verified draft Supreme Court of India criminal judgment
 * records in lib/phase07/precedent-data.ts (DRAFT_VERIFIED_PRECEDENT_RECORDS,
 * official api.sci.gov.in PDFs) into JudgmentRecord entries for /judgments
 * and /judgments/[slug]. Every record is labelled
 * "Draft — Legal Verification Pending" and stays status: 'draft'.
 *
 * SAMPLE_JUDGMENTS is preserved unchanged as the structural sample fixtures.
 */
import { SAMPLE_JUDGMENTS, type JudgmentRecord } from './sample-judgments';
import { DRAFT_VERIFIED_PRECEDENT_RECORDS } from './phase07/precedent-data';
import { INDEXED_JUDGMENT_RECORDS } from './judgment-search';

export const DRAFT_JUDGMENT_LABEL_EN = 'Draft — Legal Verification Pending';
export const DRAFT_JUDGMENT_LABEL_PA = 'ਡਰਾਫਟ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ';

const indexedById = new Map(INDEXED_JUDGMENT_RECORDS.map((r) => [r.id, r]));

type Precedent = (typeof DRAFT_VERIFIED_PRECEDENT_RECORDS)[number];

function usableCitation(v: unknown): v is string {
  // Trimmed, case-insensitive: ' verification pending…' is still pending
  // and must never surface as the record's citation.
  return typeof v === 'string' && v.trim().length > 0 &&
    !v.trim().toLowerCase().startsWith('verification pending');
}

function citationFor(p: Precedent): string {
  if (usableCitation(p.neutralCitation)) return p.neutralCitation;
  if (usableCitation(p.reportedCitation)) return p.reportedCitation;
  return p.caseTypeNumberYear;
}

const SCI_HOSTS = new Set(['api.sci.gov.in', 'www.sci.gov.in', 'sci.gov.in']);

/** Exact-host https check; a prefix string alone is not a source claim. */
function isHttpsOnHosts(v: unknown, hosts: ReadonlySet<string>): v is string {
  if (typeof v !== 'string') return false;
  try {
    const url = new URL(v);
    return url.protocol === 'https:' && hosts.has(url.hostname) &&
      !url.username && !url.password;
  } catch { return false; }
}

function isValidIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Deep-freezes a record copy (array fields copied first) so no caller
 * can flip a draft to 'published', clear isSample, or swap its official
 * source URL on the shared constants. Declared types are preserved.
 */
function frozenRecord(record: JudgmentRecord): JudgmentRecord {
  const copy: Record<string, unknown> = { ...record };
  for (const [key, value] of Object.entries(copy)) {
    if (Array.isArray(value)) copy[key] = Object.freeze([...value]);
  }
  return Object.freeze(copy) as unknown as JudgmentRecord;
}

export const J01_DRAFT_ARCHIVE_JUDGMENTS: JudgmentRecord[] = Object.freeze(
  DRAFT_VERIFIED_PRECEDENT_RECORDS.filter(
    (p) =>
      // Exact declarations only: a truthy/falsy non-boolean isSample,
      // a non-draft review state, a malformed date or a non-SCI PDF
      // host excludes the record instead of publishing a draft claim.
      p.isSample === false &&
      p.reviewState === 'draft' &&
      isHttpsOnHosts(p.pdfUrl, new Set(['api.sci.gov.in'])) &&
      isNonEmptyString(p.precedentId) &&
      isNonEmptyString(p.slug) &&
      isNonEmptyString(p.title) &&
      isNonEmptyString(p.court) &&
      isValidIsoDate(p.decisionDate) &&
      Array.isArray(p.applicableLaw) &&
      p.applicableLaw.every((law) => typeof law === 'string')
  ).map((p) => {
  const indexed = indexedById.get(p.precedentId);
  const basePa = indexed?.headnote.pa ?? p.ratio;
  const headnotePa = basePa.startsWith('[' + DRAFT_JUDGMENT_LABEL_PA + ']')
    ? basePa
    : '[' + DRAFT_JUDGMENT_LABEL_PA + '] ' + basePa;
  const summaryParts = [
    '[' + DRAFT_JUDGMENT_LABEL_EN + '] Educational draft brief grounded in the official Supreme Court of India PDF on api.sci.gov.in. Awaiting Sole-Owner legal verification before publication; not for citation in court filings until verified.',
    '[' + DRAFT_JUDGMENT_LABEL_PA + '] ਇਹ ਵਿੱਦਿਅਕ ਡਰਾਫਟ ਸੰਖੇਪ api.sci.gov.in ਉੱਤੇ ਮੌਜੂਦ ਸੁਪਰੀਮ ਕੋਰਟ ਦੀ ਅਧਿਕਾਰਤ PDF ਉੱਤੇ ਆਧਾਰਿਤ ਹੈ ਅਤੇ ਮਾਲਕ ਦੀ ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਦੀ ਉਡੀਕ ਵਿੱਚ ਹੈ.',
    'Case: ' + p.title + ' (' + p.caseTypeNumberYear + '). Bench: ' + p.coram + '.',
    'Facts: ' + p.facts,
    'Issue: ' + p.issues,
    'Reasoning: ' + p.reasoning,
    'Ratio: ' + p.ratio,
    'Disposition: ' + p.disposition,
    'Punjab practitioner relevance: ' + p.punjabRelevance,
  ];
  return {
    id: p.precedentId,
    slug: p.slug,
    caseTitle: p.title,
    citation: citationFor(p),
    courtName: p.court,
    bench: p.coram,
    decisionDate: p.decisionDate,
    statutes: [...p.applicableLaw],
    headnote: '[' + DRAFT_JUDGMENT_LABEL_EN + '] ' + p.ratio,
    headnotePa,
    // Bilingual English + Gurmukhi Punjabi only; no Hindi/Devanagari text added.
    headnoteHi: '',
    fullSummary: summaryParts.join('\n\n'),
    pdfUrl: p.pdfUrl,
    // A declared officialUrl is honoured only on an exact SCI https
    // host; anything else falls back to the validated PDF URL rather
    // than lending an 'official source' label to an arbitrary site.
    officialSourceUrl: isHttpsOnHosts(p.officialUrl, SCI_HOSTS) ? p.officialUrl : (p.pdfUrl as string),
    status: 'draft' as const,
    isSample: false,
    documentClass: 'judgment' as const,
    caseNumbers: [p.caseTypeNumberYear],
  };
  }).map(frozenRecord)
) as JudgmentRecord[];

/** Archive shown on /judgments: preserved sample fixtures followed by draft Supreme Court records. */
export const J01_ARCHIVE_JUDGMENTS: JudgmentRecord[] = Object.freeze([
  // Frozen copies: the archive view cannot be mutated through these
  // records, and mutating SAMPLE_JUDGMENTS cannot rewrite the archive.
  ...SAMPLE_JUDGMENTS.map(frozenRecord),
  ...J01_DRAFT_ARCHIVE_JUDGMENTS,
]) as JudgmentRecord[];

/** Looks up a built-in archive record (sample fixture or draft Supreme Court record) by slug. */
export function findArchiveJudgmentBySlug(slug: string): JudgmentRecord | null {
  if (typeof slug !== 'string' || slug.length === 0) return null;
  return J01_ARCHIVE_JUDGMENTS.find((j) => j.slug === slug) ?? null;
}

/** True when a record is a J-01 draft awaiting Sole-Owner legal verification. */
export function isDraftVerificationPending(j: Pick<JudgmentRecord, 'status' | 'isSample'>): boolean {
  // Own data properties with exact values only: prototype-carried or
  // accessor-carried declarations, and truthy/falsy non-boolean
  // isSample values, are not a draft declaration.
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return false;
  try {
    const proto = Object.getPrototypeOf(j);
    if (proto !== Object.prototype && proto !== null) return false;
    const status = Object.getOwnPropertyDescriptor(j, 'status');
    const isSample = Object.getOwnPropertyDescriptor(j, 'isSample');
    return !!status && 'value' in status && status.value === 'draft' &&
      !!isSample && 'value' in isSample && isSample.value === false;
  } catch { return false; }
}

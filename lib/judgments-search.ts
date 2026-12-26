import type { JudgmentDocumentClass, JudgmentRecord } from '@/lib/sample-judgments';
import type { CourtDeskTabKey } from '@/lib/phase08/court-adapter-constants';

export type JudgmentVerificationFilter = 'all' | 'verified' | 'sample';

export type JudgmentDocumentClassFilter = 'all' | JudgmentDocumentClass;

export type JudgmentSortOption =
  | 'date-desc'
  | 'publication-desc'
  | 'date-asc'
  | 'title-asc'
  | 'relevance';

export type JudgmentDatePresetId =
  | 'all'
  | 'pre-bns-cutoff'
  | 'post-bns-cutoff'
  | 'last-30-days'
  | 'last-90-days'
  | 'current-year';

export type JudgmentMatchField =
  | 'Case Title'
  | 'Citation'
  | 'Case Number'
  | 'Court'
  | 'Bench / Coram'
  | 'Statutes'
  | 'Headnote (EN)'
  | 'Headnote (PA)'
  | 'Headnote (HI)'
  | 'Full Summary';

export interface JudgmentSearchFilter {
  query: string;
  titleQuery: string;
  citationQuery: string;
  caseNumberQuery: string;
  benchQuery: string;
  statuteQuery: string;
  headnoteQuery: string;
  courtTab: CourtDeskTabKey;
  courtFilter: string;
  statuteFilter: string;
  docClassFilter: JudgmentDocumentClassFilter;
  verificationFilter: JudgmentVerificationFilter;
  dateFrom: string;
  dateTo: string;
  hasPdfOnly: boolean;
  sortBy: JudgmentSortOption;
}

export interface FilteredJudgmentResult {
  judgment: JudgmentRecord;
  matchedFields: JudgmentMatchField[];
  relevanceScore: number;
}

export interface JudgmentFilterEvaluation {
  items: FilteredJudgmentResult[];
  totalCount: number;
  dateRangeError: string | null;
}

export interface ActiveFilterDescriptor {
  key: keyof JudgmentSearchFilter | 'dateRange';
  label: string;
  value: string;
}

export const BNS_CUTOFF_ISO_DATE = '2024-07-01';
export const PRE_BNS_END_ISO_DATE = '2024-06-30';

export const DEFAULT_JUDGMENT_FILTER: JudgmentSearchFilter = Object.freeze({
  query: '',
  titleQuery: '',
  citationQuery: '',
  caseNumberQuery: '',
  benchQuery: '',
  statuteQuery: '',
  headnoteQuery: '',
  courtTab: 'all',
  courtFilter: 'All Courts',
  statuteFilter: 'All',
  docClassFilter: 'all',
  verificationFilter: 'all',
  dateFrom: '',
  dateTo: '',
  hasPdfOnly: false,
  sortBy: 'date-desc',
});


// --- Fail-closed snapshot helpers (infra-searchidx2) ---
// Filters and records may be caller-/storage-controlled: read each field
// once, own properties only, strict booleans/enums, bounded sizes, and a
// throwing getter is invalid rather than a second, flipped read.
function ownSnapshot(record: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return null;
  try {
    const source = record as Record<string, unknown>;
    const snapshot: Record<string, unknown> = {};
    for (const key of keys) {
      snapshot[key] = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function snapshotArray(value: unknown, max: number): unknown[] | null {
  if (!Array.isArray(value)) return null;
  try {
    const length = value.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > max) return null;
    const out: unknown[] = [];
    for (let i = 0; i < length; i += 1) out.push(value[i]);
    return out;
  } catch {
    return null;
  }
}

const FILTER_KEYS = [
  'query', 'titleQuery', 'citationQuery', 'caseNumberQuery', 'benchQuery',
  'statuteQuery', 'headnoteQuery', 'courtTab', 'courtFilter', 'statuteFilter',
  'docClassFilter', 'verificationFilter', 'dateFrom', 'dateTo', 'hasPdfOnly',
  'sortBy',
] as const;
const COURT_TABS: readonly string[] = ['all', 'sci', 'phhc', 'sangrur', 'statutes'];
const DOC_CLASSES: readonly string[] = [
  'all', 'judgment', 'daily_order', 'circular', 'statutory_amendment',
  'commencement_notification',
];
const VERIFICATION_FILTERS: readonly string[] = ['all', 'verified', 'sample'];
const SORT_OPTIONS: readonly string[] = [
  'date-desc', 'publication-desc', 'date-asc', 'title-asc', 'relevance',
];
const RECORD_STATUSES: readonly string[] = ['draft', 'published', 'archived'];
const MAX_QUERY_CHARS = 500;
const MAX_TOKENS = 64;
const MAX_RECORDS = 100000;

/** Strict filter validation; null (with reason) on any malformed field.
 * A bogus enum must never silently widen to "all". */
function checkedFilter(raw: unknown): { filter: JudgmentSearchFilter } | { error: string } {
  const f = ownSnapshot(raw, FILTER_KEYS);
  if (!f) return { error: 'Judgment search filter is malformed.' };
  const stringKeys = [
    'query', 'titleQuery', 'citationQuery', 'caseNumberQuery', 'benchQuery',
    'statuteQuery', 'headnoteQuery', 'courtFilter', 'statuteFilter', 'dateFrom',
    'dateTo',
  ] as const;
  for (const key of stringKeys) {
    if (typeof f[key] !== 'string' || (f[key] as string).length > MAX_QUERY_CHARS) {
      return { error: `Judgment search filter field "${key}" is malformed or too long.` };
    }
  }
  if (typeof f.courtTab !== 'string' || !COURT_TABS.includes(f.courtTab)) {
    return { error: 'Unsupported court desk filter.' };
  }
  if (typeof f.docClassFilter !== 'string' || !DOC_CLASSES.includes(f.docClassFilter)) {
    return { error: 'Unsupported document class filter.' };
  }
  if (
    typeof f.verificationFilter !== 'string' ||
    !VERIFICATION_FILTERS.includes(f.verificationFilter)
  ) {
    return { error: 'Unsupported verification filter.' };
  }
  if (typeof f.sortBy !== 'string' || !SORT_OPTIONS.includes(f.sortBy)) {
    return { error: 'Unsupported sort option.' };
  }
  if (typeof f.hasPdfOnly !== 'boolean') {
    return { error: 'PDF-only filter must be a boolean.' };
  }
  return { filter: f as unknown as JudgmentSearchFilter };
}

/** Lenient field snapshot for descriptor/serialize helpers: wrong-typed
 * fields fall back to defaults and are never emitted. */
function lenientFilter(raw: unknown): JudgmentSearchFilter | null {
  const f = ownSnapshot(raw, FILTER_KEYS);
  if (!f) return null;
  const str = (v: unknown, fallback: string) =>
    typeof v === 'string' && v.length <= MAX_QUERY_CHARS ? v : fallback;
  const oneOf = (v: unknown, allowed: readonly string[], fallback: string) =>
    typeof v === 'string' && allowed.includes(v) ? v : fallback;
  return {
    query: str(f.query, ''),
    titleQuery: str(f.titleQuery, ''),
    citationQuery: str(f.citationQuery, ''),
    caseNumberQuery: str(f.caseNumberQuery, ''),
    benchQuery: str(f.benchQuery, ''),
    statuteQuery: str(f.statuteQuery, ''),
    headnoteQuery: str(f.headnoteQuery, ''),
    courtTab: oneOf(f.courtTab, COURT_TABS, 'all') as JudgmentSearchFilter['courtTab'],
    courtFilter: str(f.courtFilter, 'All Courts'),
    statuteFilter: str(f.statuteFilter, 'All'),
    docClassFilter: oneOf(f.docClassFilter, DOC_CLASSES, 'all') as JudgmentSearchFilter['docClassFilter'],
    verificationFilter: oneOf(
      f.verificationFilter,
      VERIFICATION_FILTERS,
      'all'
    ) as JudgmentSearchFilter['verificationFilter'],
    dateFrom: str(f.dateFrom, ''),
    dateTo: str(f.dateTo, ''),
    hasPdfOnly: f.hasPdfOnly === true,
    sortBy: oneOf(f.sortBy, SORT_OPTIONS, 'date-desc') as JudgmentSearchFilter['sortBy'],
  };
}

const RECORD_KEYS = [
  'id', 'slug', 'caseTitle', 'citation', 'courtName', 'bench', 'decisionDate',
  'statutes', 'headnote', 'headnotePa', 'headnoteHi', 'fullSummary', 'pdfUrl',
  'officialSourceUrl', 'status', 'isSample', 'documentClass', 'caseNumbers',
  'orderSeries', 'sourcePostingDate', 'academyPublicationDate',
  'gazettePublicationDate', 'commencementDate', 'effectiveDate', 'contentHash',
  'revisionNumber', 'affectedLessonSlugs', 'withdrawalReason',
] as const;

function sanitizeRecord(raw: unknown): JudgmentRecord | null {
  const r = ownSnapshot(raw, RECORD_KEYS);
  if (!r) return null;
  const statutes = snapshotArray(r.statutes, 256);
  const caseNumbers =
    r.caseNumbers === undefined ? undefined : snapshotArray(r.caseNumbers, 256);
  const requiredStrings = [
    'slug', 'caseTitle', 'citation', 'courtName', 'bench', 'decisionDate',
    'headnote', 'headnotePa', 'headnoteHi', 'fullSummary', 'officialSourceUrl',
  ] as const;
  if (
    typeof r.id !== 'string' ||
    r.id.trim().length === 0 ||
    r.id.length > 500 ||
    requiredStrings.some((k) => typeof r[k] !== 'string') ||
    !statutes ||
    !statutes.every((v) => typeof v === 'string') ||
    (r.caseNumbers !== undefined &&
      (!caseNumbers || !caseNumbers.every((v) => typeof v === 'string'))) ||
    (r.pdfUrl !== undefined && typeof r.pdfUrl !== 'string') ||
    (r.orderSeries !== undefined && typeof r.orderSeries !== 'string') ||
    typeof r.status !== 'string' ||
    !RECORD_STATUSES.includes(r.status) ||
    typeof r.isSample !== 'boolean' ||
    (r.documentClass !== undefined &&
      (typeof r.documentClass !== 'string' || !DOC_CLASSES.includes(r.documentClass))) ||
    (r.revisionNumber !== undefined &&
      (typeof r.revisionNumber !== 'number' ||
        !Number.isSafeInteger(r.revisionNumber) ||
        r.revisionNumber < 0))
  ) {
    return null;
  }
  return {
    ...(r as unknown as JudgmentRecord),
    statutes: statutes as string[],
    caseNumbers: caseNumbers as string[] | undefined,
  };
}

/** Only a published, non-sample record may pass as owner-reviewed. */
function isOwnerReviewed(j: JudgmentRecord): boolean {
  return j.status === 'published' && j.isSample === false;
}

/**
 * Strictly validates an ISO calendar date string (YYYY-MM-DD),
 * rejecting impossible calendar dates such as 2024-02-30 or 2023-02-29.
 */
export function isStrictIsoDate(value: string): boolean {
  if (typeof value !== 'string' || value.length > 32) return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Normalizes a judgment's decisionDate to canonical YYYY-MM-DD for accurate
 * range filtering and chronological sorting. Supports ISO YYYY-MM-DD and
 * Indian DD-MM-YYYY / DD/MM/YYYY formats; returns null when unparseable.
 */
export function normalizeJudgmentDecisionDate(rawDate: string): string | null {
  if (typeof rawDate !== 'string' || rawDate.length > 32) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  if (isStrictIsoDate(trimmed)) {
    return trimmed;
  }

  const dmyMatch = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
    return isStrictIsoDate(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Formats a UTC Date object into YYYY-MM-DD.
 */
export function formatDateToIso(date: Date): string {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return '';
  const year = date.getUTCFullYear();
  // Only canonical YYYY-MM-DD years are emitted; anything else is '' so a
  // preset/range built from it fails validation instead of widening.
  if (year < 0 || year > 9999) return '';
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

/**
 * Returns { dateFrom, dateTo } for quick Indian criminal law date presets.
 */
export function resolveDatePresetRange(
  preset: JudgmentDatePresetId,
  referenceDate: Date = new Date()
): { dateFrom: string; dateTo: string } {
  // Bogus preset / invalid reference: an impossible range that the date
  // validator rejects, never a silently widened "all dates" range.
  const impossible = { dateFrom: '9999-12-31', dateTo: '0001-01-01' };
  if (
    !['all', 'pre-bns-cutoff', 'post-bns-cutoff', 'last-30-days', 'last-90-days', 'current-year'].includes(preset) ||
    !(referenceDate instanceof Date) ||
    !Number.isFinite(referenceDate.getTime())
  ) {
    return impossible;
  }
  const refUtc = new Date(
    Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
  );

  switch (preset) {
    case 'pre-bns-cutoff':
      return { dateFrom: '', dateTo: PRE_BNS_END_ISO_DATE };
    case 'post-bns-cutoff':
      return { dateFrom: BNS_CUTOFF_ISO_DATE, dateTo: '' };
    case 'last-30-days': {
      const start = new Date(refUtc.getTime() - 30 * 24 * 60 * 60 * 1000);
      return { dateFrom: formatDateToIso(start), dateTo: formatDateToIso(refUtc) };
    }
    case 'last-90-days': {
      const start = new Date(refUtc.getTime() - 90 * 24 * 60 * 60 * 1000);
      return { dateFrom: formatDateToIso(start), dateTo: formatDateToIso(refUtc) };
    }
    case 'current-year': {
      const year = refUtc.getUTCFullYear();
      return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31` };
    }
    case 'all':
      return { dateFrom: '', dateTo: '' };
    default:
      return impossible;
  }
}

/**
 * Tokenizes a search query into lowercase terms while preserving quoted phrases.
 * Example: `"Section 531" BNSS bail` -> ['section 531', 'bnss', 'bail']
 */
export function tokenizeSearchTerms(input: string): string[] {
  if (typeof input !== 'string' || input.length > 10000) return [];
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return [];

  const tokens: string[] = [];
  const regex = /"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(trimmed)) !== null) {
    const phrase = (match[1] || match[2] || '').trim();
    if (phrase.length > 0 && tokens.length < MAX_TOKENS) {
      tokens.push(phrase);
    }
  }

  return tokens;
}

function matchesAllTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

export function validateDateRangeFilter(dateFrom: string, dateTo: string): string | null {
  if (typeof dateFrom !== 'string' || typeof dateTo !== 'string') {
    return 'Decision date range is malformed.';
  }
  const from = dateFrom.trim();
  const to = dateTo.trim();

  if (from && !isStrictIsoDate(from)) {
    return 'Start date must be a valid calendar date (YYYY-MM-DD).';
  }
  if (to && !isStrictIsoDate(to)) {
    return 'End date must be a valid calendar date (YYYY-MM-DD).';
  }
  if (from && to && from > to) {
    return 'Start date cannot be later than end date. Adjust the decision date range to filter records.';
  }
  return null;
}

/**
 * Evaluates multi-field search criteria, date range filtering, verification status,
 * PDF availability, and sorting across an archive of JudgmentRecord items.
 */
export function filterAndSortJudgments(
  judgmentsInput: JudgmentRecord[],
  filterInput: JudgmentSearchFilter
): JudgmentFilterEvaluation {
  const rawRecords = snapshotArray(judgmentsInput, MAX_RECORDS);
  const seenIds = new Set<string>();
  const judgments: JudgmentRecord[] = [];
  if (rawRecords) {
    for (const raw of rawRecords) {
      const record = sanitizeRecord(raw);
      if (!record || seenIds.has(record.id)) continue;
      seenIds.add(record.id);
      judgments.push(record);
    }
  }
  const checked = checkedFilter(filterInput);
  if (!rawRecords || 'error' in checked) {
    return {
      items: [],
      totalCount: judgments.length,
      dateRangeError: !rawRecords
        ? 'Judgment records are malformed or too many.'
        : (checked as { error: string }).error,
    };
  }
  const filter = checked.filter;
  const dateRangeError = validateDateRangeFilter(filter.dateFrom, filter.dateTo);
  if (dateRangeError) {
    return {
      items: [],
      totalCount: judgments.length,
      dateRangeError,
    };
  }

  const globalTokens = tokenizeSearchTerms(filter.query);
  const titleTokens = tokenizeSearchTerms(filter.titleQuery);
  const citationTokens = tokenizeSearchTerms(filter.citationQuery);
  const caseNumberTokens = tokenizeSearchTerms(filter.caseNumberQuery);
  const benchTokens = tokenizeSearchTerms(filter.benchQuery);
  const statuteTokens = tokenizeSearchTerms(filter.statuteQuery);
  const headnoteTokens = tokenizeSearchTerms(filter.headnoteQuery);

  const dateFrom = filter.dateFrom.trim();
  const dateTo = filter.dateTo.trim();
  const hasDateBounds = Boolean(dateFrom || dateTo);

  const results: FilteredJudgmentResult[] = [];

  for (const j of judgments) {
    // 1. Court desk tab filter (Phase 08)
    if (filter.courtTab !== 'all') {
      const courtLower = j.courtName.toLowerCase();
      const docClass = j.documentClass || 'judgment';
      if (filter.courtTab === 'sci' && !courtLower.includes('supreme court')) {
        continue;
      }
      if (
        filter.courtTab === 'phhc' &&
        !courtLower.includes('punjab and haryana') &&
        !courtLower.includes('p&h')
      ) {
        continue;
      }
      if (
        filter.courtTab === 'sangrur' &&
        !courtLower.includes('sangrur') &&
        !courtLower.includes('sunam')
      ) {
        continue;
      }
      if (
        filter.courtTab === 'statutes' &&
        docClass !== 'statutory_amendment' &&
        docClass !== 'commencement_notification' &&
        docClass !== 'circular' &&
        !courtLower.includes('india code') &&
        !courtLower.includes('egazette') &&
        !courtLower.includes('ministry of home')
      ) {
        continue;
      }
    }

    // 2. Document class filter (Phase 08)
    if (filter.docClassFilter !== 'all') {
      const effectiveClass = j.documentClass || 'judgment';
      if (effectiveClass !== filter.docClassFilter) {
        continue;
      }
    }

    // 3. Court dropdown filter
    if (
      filter.courtFilter !== 'All Courts' &&
      !j.courtName.toLowerCase().includes(filter.courtFilter.toLowerCase())
    ) {
      continue;
    }

    // 4. Quick statute dropdown filter
    if (filter.statuteFilter !== 'All' && !j.statutes.includes(filter.statuteFilter)) {
      continue;
    }

    // 5. Verification status filter
    if (filter.verificationFilter === 'verified' && !isOwnerReviewed(j)) {
      continue;
    }
    if (filter.verificationFilter === 'sample' && j.isSample !== true) {
      continue;
    }

    // 6. Attached PDF filter
    if (filter.hasPdfOnly && (!j.pdfUrl || !j.pdfUrl.trim())) {
      continue;
    }

    // 7. Decision date range filter
    if (hasDateBounds) {
      const normalizedDate = normalizeJudgmentDecisionDate(j.decisionDate);
      if (!normalizedDate) {
        continue;
      }
      if (dateFrom && normalizedDate < dateFrom) {
        continue;
      }
      if (dateTo && normalizedDate > dateTo) {
        continue;
      }
    }

    // 8. Dedicated multi-field checks
    const matchedFieldsSet = new Set<JudgmentMatchField>();
    let relevanceScore = isOwnerReviewed(j) ? 15 : 0;

    if (titleTokens.length > 0) {
      if (!matchesAllTokens(j.caseTitle, titleTokens)) continue;
      matchedFieldsSet.add('Case Title');
      relevanceScore += 30;
    }

    if (citationTokens.length > 0) {
      if (!matchesAllTokens(j.citation, citationTokens)) continue;
      matchedFieldsSet.add('Citation');
      relevanceScore += 35;
    }

    const caseNumbersJoined = [
      ...(j.caseNumbers || []),
      j.orderSeries || '',
      j.citation,
    ].join(' ');
    if (caseNumberTokens.length > 0) {
      if (!matchesAllTokens(caseNumbersJoined, caseNumberTokens)) continue;
      matchedFieldsSet.add('Case Number');
      relevanceScore += 34;
    }

    if (benchTokens.length > 0) {
      if (!matchesAllTokens(j.bench, benchTokens)) continue;
      matchedFieldsSet.add('Bench / Coram');
      relevanceScore += 20;
    }

    const statutesJoined = j.statutes.join(' ');
    if (statuteTokens.length > 0) {
      if (!matchesAllTokens(statutesJoined, statuteTokens)) continue;
      matchedFieldsSet.add('Statutes');
      relevanceScore += 28;
    }

    if (headnoteTokens.length > 0) {
      const combinedHeadnote = [j.headnote, j.headnotePa, j.headnoteHi, j.fullSummary].join(' ');
      if (!matchesAllTokens(combinedHeadnote, headnoteTokens)) continue;
      if (headnoteTokens.some((t) => j.headnote.toLowerCase().includes(t))) {
        matchedFieldsSet.add('Headnote (EN)');
      }
      if (headnoteTokens.some((t) => j.headnotePa.toLowerCase().includes(t))) {
        matchedFieldsSet.add('Headnote (PA)');
      }
      if (headnoteTokens.some((t) => j.headnoteHi.toLowerCase().includes(t))) {
        matchedFieldsSet.add('Headnote (HI)');
      }
      if (headnoteTokens.some((t) => j.fullSummary.toLowerCase().includes(t))) {
        matchedFieldsSet.add('Full Summary');
      }
      relevanceScore += 22;
    }

    // 9. Global keyword search (every token must appear in at least one searchable field)
    if (globalTokens.length > 0) {
      const fieldPairs: Array<{ field: JudgmentMatchField; value: string; weight: number }> = [
        { field: 'Case Title', value: j.caseTitle.toLowerCase(), weight: 24 },
        { field: 'Citation', value: j.citation.toLowerCase(), weight: 28 },
        { field: 'Case Number', value: caseNumbersJoined.toLowerCase(), weight: 26 },
        { field: 'Court', value: j.courtName.toLowerCase(), weight: 14 },
        { field: 'Bench / Coram', value: j.bench.toLowerCase(), weight: 14 },
        { field: 'Statutes', value: statutesJoined.toLowerCase(), weight: 22 },
        { field: 'Headnote (EN)', value: j.headnote.toLowerCase(), weight: 16 },
        { field: 'Headnote (PA)', value: j.headnotePa.toLowerCase(), weight: 16 },
        { field: 'Headnote (HI)', value: j.headnoteHi.toLowerCase(), weight: 16 },
        { field: 'Full Summary', value: j.fullSummary.toLowerCase(), weight: 10 },
      ];

      let allGlobalTokensMatched = true;
      for (const token of globalTokens) {
        let tokenMatched = false;
        for (const pair of fieldPairs) {
          if (pair.value.includes(token)) {
            tokenMatched = true;
            matchedFieldsSet.add(pair.field);
            relevanceScore += pair.weight;
          }
        }
        if (!tokenMatched) {
          allGlobalTokensMatched = false;
          break;
        }
      }

      if (!allGlobalTokensMatched) {
        continue;
      }
    }

    results.push({
      judgment: j,
      matchedFields: Array.from(matchedFieldsSet),
      relevanceScore,
    });
  }

  // 10. Sort results deterministically: fixed locale (never the ambient
  // runtime locale) and an id tie-break, so equal titles/dates order the
  // same regardless of input order or environment.
  const byTitleThenId = (a: FilteredJudgmentResult, b: FilteredJudgmentResult) =>
    a.judgment.caseTitle.localeCompare(b.judgment.caseTitle, 'en-IN') ||
    (a.judgment.id < b.judgment.id ? -1 : a.judgment.id > b.judgment.id ? 1 : 0);
  results.sort((a, b) => {
    const dateA = normalizeJudgmentDecisionDate(a.judgment.decisionDate) ?? a.judgment.decisionDate;
    const dateB = normalizeJudgmentDecisionDate(b.judgment.decisionDate) ?? b.judgment.decisionDate;
    const pubA =
      normalizeJudgmentDecisionDate(
        a.judgment.academyPublicationDate || a.judgment.sourcePostingDate || a.judgment.decisionDate
      ) ?? dateA;
    const pubB =
      normalizeJudgmentDecisionDate(
        b.judgment.academyPublicationDate || b.judgment.sourcePostingDate || b.judgment.decisionDate
      ) ?? dateB;

    switch (filter.sortBy) {
      case 'publication-desc':
        return (
          Number(a.judgment.isSample) - Number(b.judgment.isSample) ||
          pubB.localeCompare(pubA, 'en-IN') ||
          dateB.localeCompare(dateA, 'en-IN') ||
          byTitleThenId(a, b)
        );
      case 'date-asc':
        return dateA.localeCompare(dateB, 'en-IN') || byTitleThenId(a, b);
      case 'title-asc':
        return byTitleThenId(a, b);
      case 'relevance':
        return (
          b.relevanceScore - a.relevanceScore ||
          dateB.localeCompare(dateA, 'en-IN') ||
          byTitleThenId(a, b)
        );
      case 'date-desc':
      default:
        return (
          Number(a.judgment.isSample) - Number(b.judgment.isSample) ||
          dateB.localeCompare(dateA, 'en-IN') ||
          byTitleThenId(a, b)
        );
    }
  });

  return {
    items: results,
    totalCount: judgments.length,
    dateRangeError: null,
  };
}

/**
 * Returns a list of human-readable active filter descriptors for removable filter controls.
 */
export function getActiveFilterDescriptors(
  filterInput: JudgmentSearchFilter
): ActiveFilterDescriptor[] {
  const filter = lenientFilter(filterInput);
  if (!filter) return [];
  const active: ActiveFilterDescriptor[] = [];

  if (filter.courtTab !== 'all') {
    active.push({ key: 'courtTab', label: 'Court Desk', value: filter.courtTab.toUpperCase() });
  }
  if (filter.query.trim()) {
    active.push({ key: 'query', label: 'Keyword', value: filter.query.trim() });
  }
  if (filter.titleQuery.trim()) {
    active.push({ key: 'titleQuery', label: 'Case Title', value: filter.titleQuery.trim() });
  }
  if (filter.citationQuery.trim()) {
    active.push({ key: 'citationQuery', label: 'Citation', value: filter.citationQuery.trim() });
  }
  if (filter.caseNumberQuery.trim()) {
    active.push({ key: 'caseNumberQuery', label: 'Case Number', value: filter.caseNumberQuery.trim() });
  }
  if (filter.benchQuery.trim()) {
    active.push({ key: 'benchQuery', label: 'Bench / Coram', value: filter.benchQuery.trim() });
  }
  if (filter.statuteQuery.trim()) {
    active.push({ key: 'statuteQuery', label: 'Section Query', value: filter.statuteQuery.trim() });
  }
  if (filter.headnoteQuery.trim()) {
    active.push({ key: 'headnoteQuery', label: 'Headnote / Ratio', value: filter.headnoteQuery.trim() });
  }
  if (filter.courtFilter !== 'All Courts') {
    active.push({ key: 'courtFilter', label: 'Court', value: filter.courtFilter });
  }
  if (filter.statuteFilter !== 'All') {
    active.push({ key: 'statuteFilter', label: 'Statute Tag', value: filter.statuteFilter });
  }
  if (filter.docClassFilter !== 'all') {
    active.push({ key: 'docClassFilter', label: 'Doc Class', value: filter.docClassFilter });
  }
  if (filter.verificationFilter !== 'all') {
    active.push({
      key: 'verificationFilter',
      label: 'Verification',
      value: filter.verificationFilter === 'verified' ? 'Owner-Reviewed Only' : 'Sample Previews Only',
    });
  }
  if (filter.dateFrom.trim() || filter.dateTo.trim()) {
    const fromLabel = filter.dateFrom.trim() || 'Any';
    const toLabel = filter.dateTo.trim() || 'Present';
    active.push({
      key: 'dateRange',
      label: 'Decision Date',
      value: `${fromLabel} to ${toLabel}`,
    });
  }
  if (filter.hasPdfOnly) {
    active.push({ key: 'hasPdfOnly', label: 'PDF', value: 'Attached PDF Only' });
  }

  return active;
}

/**
 * Counts how many advanced-panel-specific filters (multi-field inputs, date bounds, PDF) are active.
 */
export function countAdvancedFilters(filterInput: JudgmentSearchFilter): number {
  const filter = lenientFilter(filterInput);
  if (!filter) return 0;
  let count = 0;
  if (filter.titleQuery.trim()) count += 1;
  if (filter.citationQuery.trim()) count += 1;
  if (filter.caseNumberQuery.trim()) count += 1;
  if (filter.benchQuery.trim()) count += 1;
  if (filter.statuteQuery.trim()) count += 1;
  if (filter.headnoteQuery.trim()) count += 1;
  if (filter.docClassFilter !== 'all') count += 1;
  if (filter.dateFrom.trim() || filter.dateTo.trim()) count += 1;
  if (filter.hasPdfOnly) count += 1;
  return count;
}

/**
 * Parses URL search parameters into a partial JudgmentSearchFilter for deep-linked archive queries.
 */
export function parseJudgmentFilterFromSearchParams(
  params: URLSearchParams
): Partial<JudgmentSearchFilter> {
  const next: Partial<JudgmentSearchFilter> = {};
  if (!params || typeof params.get !== 'function') return next;
  const cache = new Map<string, string>();
  const str = (key: string): string => {
    if (!cache.has(key)) {
      let value: unknown;
      try {
        // Duplicate parameters are ambiguous across parsers (first-vs-last
        // wins): an ambiguous key is ignored, never resolved to either.
        const all = typeof params.getAll === 'function' ? params.getAll(key) : null;
        value = all === null ? params.get(key) : all.length === 1 ? all[0] : null;
      } catch {
        value = null;
      }
      cache.set(
        key,
        typeof value === 'string' && value.length <= MAX_QUERY_CHARS ? value.trim() : ''
      );
    }
    return cache.get(key) as string;
  };

  if (str('q')) next.query = str('q');
  if (str('title')) next.titleQuery = str('title');
  if (str('citation')) next.citationQuery = str('citation');
  if (str('case')) next.caseNumberQuery = str('case');
  if (str('bench')) next.benchQuery = str('bench');
  if (str('section')) next.statuteQuery = str('section');
  if (str('headnote')) next.headnoteQuery = str('headnote');
  if (str('court')) next.courtFilter = str('court');
  if (str('statute')) next.statuteFilter = str('statute');

  const tab = str('tab');
  if (tab === 'all' || tab === 'sci' || tab === 'phhc' || tab === 'sangrur' || tab === 'statutes') {
    next.courtTab = tab;
  }

  const docClass = str('class');
  if (
    docClass === 'judgment' ||
    docClass === 'daily_order' ||
    docClass === 'circular' ||
    docClass === 'statutory_amendment' ||
    docClass === 'commencement_notification'
  ) {
    next.docClassFilter = docClass;
  }

  const verification = str('verification');
  if (verification === 'verified' || verification === 'sample' || verification === 'all') {
    next.verificationFilter = verification;
  }

  const from = str('from');
  if (from && isStrictIsoDate(from)) {
    next.dateFrom = from;
  }

  const to = str('to');
  if (to && isStrictIsoDate(to)) {
    next.dateTo = to;
  }

  if (str('pdf') === '1' || str('pdf') === 'true') {
    next.hasPdfOnly = true;
  }

  const sort = str('sort');
  if (
    sort === 'date-desc' ||
    sort === 'publication-desc' ||
    sort === 'date-asc' ||
    sort === 'title-asc' ||
    sort === 'relevance'
  ) {
    next.sortBy = sort;
  }

  return next;
}

/**
 * Serializes non-default JudgmentSearchFilter values into URLSearchParams.
 */
export function serializeJudgmentFilterToSearchParams(
  filterInput: JudgmentSearchFilter
): URLSearchParams {
  const params = new URLSearchParams();
  const filter = lenientFilter(filterInput);
  if (!filter) return params;
  if (filter.courtTab !== 'all') params.set('tab', filter.courtTab);
  if (filter.query.trim()) params.set('q', filter.query.trim());
  if (filter.titleQuery.trim()) params.set('title', filter.titleQuery.trim());
  if (filter.citationQuery.trim()) params.set('citation', filter.citationQuery.trim());
  if (filter.caseNumberQuery.trim()) params.set('case', filter.caseNumberQuery.trim());
  if (filter.benchQuery.trim()) params.set('bench', filter.benchQuery.trim());
  if (filter.statuteQuery.trim()) params.set('section', filter.statuteQuery.trim());
  if (filter.headnoteQuery.trim()) params.set('headnote', filter.headnoteQuery.trim());
  if (filter.courtFilter !== 'All Courts') params.set('court', filter.courtFilter);
  if (filter.statuteFilter !== 'All') params.set('statute', filter.statuteFilter);
  if (filter.docClassFilter !== 'all') params.set('class', filter.docClassFilter);
  if (filter.verificationFilter !== 'all') params.set('verification', filter.verificationFilter);
  if (filter.dateFrom.trim()) params.set('from', filter.dateFrom.trim());
  if (filter.dateTo.trim()) params.set('to', filter.dateTo.trim());
  if (filter.hasPdfOnly) params.set('pdf', '1');
  if (filter.sortBy !== 'date-desc') params.set('sort', filter.sortBy);
  return params;
}

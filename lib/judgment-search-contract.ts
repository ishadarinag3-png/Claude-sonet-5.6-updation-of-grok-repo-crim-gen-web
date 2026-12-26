/**
 * Client-safe contract for grouped judgment search.
 *
 * This module holds ONLY types, level definitions and locator wording.
 * Fixture records, canonical text and the search engine live in
 * lib/judgment-search-grouped.ts (server-side) so canonical text can
 * never be bundled into the browser through a shared import.
 */

export type AuthenticationLevel = 'A' | 'B' | 'C' | 'D';

export const LEVEL_DEFINITIONS: Readonly<Record<AuthenticationLevel, string>> = Object.freeze({
  A: 'Level A — matched against an official judicial source. Only Level A may carry an official-source-verified badge.',
  B: 'Level B — from a reputable bulk dataset with documented official-source provenance, not yet matched record-by-record against an official court source. Not official-verified.',
  C: 'Level C — secondary dataset, not independently matched.',
  D: 'Level D — unverified, incomplete, conflicting or privacy-flagged. Quarantined; never shown in search.',
});

/** While Level A count is 0, no result may show an official-verified badge. */
export const LEVEL_A_COUNT = 0;

/**
 * Passage locator — discriminated union, never optional fields.
 *
 * 'chunk_v2': pilot chunk-schema-v2 metadata (field names match the
 * pilot schema). char_start/char_end are Unicode code-point offsets
 * into the judgment's canonical text (half-open), NOT UTF-16 units.
 * paragraph_no(_end) are as printed in the judgment (null = unnumbered
 * in source); page_start/end are PDF pages, 1-based (null = no page
 * input at extraction, never guessed); heading is a detected section
 * label, not evidence. offset_verified is literally true: the server
 * emits this variant only after checking
 * chunk.text === canonical_text[char_start:char_end] in code points.
 *
 * 'legacy_unlocated': a pre-v2 chunk with no credible offsets. Every
 * locator field is honestly ABSENT (not null, not backfilled by
 * searching the passage inside re-extracted text) and no highlight
 * range is supplied for it.
 */
export type PassageLocator =
  | {
      kind: 'chunk_v2';
      chunk_index: number;
      paragraph_no: number | null;
      paragraph_no_end: number | null;
      page_start: number | null;
      page_end: number | null;
      char_start: number;
      char_end: number;
      heading: string | null;
      starts_mid_paragraph: boolean;
      offset_basis: 'unicode_code_points';
      offset_verified: true;
    }
  | { kind: 'legacy_unlocated' };

export interface GroupedSearchRequest {
  q: string;
  court?: 'all' | 'supreme_court' | 'phhc';
  dateFrom?: string;
  dateTo?: string;
  level?: 'all' | 'A' | 'B' | 'C';
  limit?: number;
}

export interface GroupedSearchResult {
  judgmentId: string;
  title: string;
  court: string;
  decisionDate: string;
  citation: string | null;
  cnr: string | null;
  authenticationLevel: Exclude<AuthenticationLevel, 'D'>;
  levelDefinition: string;
  officialVerifiedBadge: false; // literal false while LEVEL_A_COUNT === 0
  matchType: 'exact_citation' | 'exact_cnr' | 'text';
  bestPassage: string;
  locator: PassageLocator;
  /**
   * UTF-16 indices into bestPassage for <mark> rendering, converted
   * server-side from code-point offsets. Present only for a verified
   * chunk_v2 locator with a query-term occurrence; absent for legacy
   * passages and exact citation/CNR matches without a term hit.
   */
  highlight_utf16?: { start: number; end: number };
  sourceLabel: string;
  fixture: true;
}

export type GroupedSearchResponse =
  | {
      ok: true;
      state: 'results' | 'empty';
      abstain: boolean;
      results: GroupedSearchResult[];
      levelADefinition: string;
      levelBDefinition: string;
      prototype: true;
      notice: string;
    }
  | {
      ok: false;
      state: 'error';
      error: string;
      // Error is structurally distinct from empty: no results field at all,
      // so a failed request can never render as "no judgments found".
    };

/**
 * Advocate-facing locator wording. Qualifiers are load-bearing:
 * "as printed" (paragraph numbering restarts in quoted material),
 * "PDF page" (not printed pagination), "detected" heading (heuristic).
 * Null paragraph/page/heading segments are omitted, never invented.
 * Character offsets are not shown: meaningless precision in the UI.
 */
export function formatPassageLocator(locator: PassageLocator): string {
  const unavailable = 'Location in judgment not available for this passage.';
  // Snapshot every field exactly once and validate the whole
  // declaration: a bogus kind, a truthy-string offset_verified, a
  // NaN/string paragraph or a flipping getter must never be worded
  // as a verified locator. Anything malformed is honestly
  // unavailable, never partially described or coerced.
  let kind: unknown;
  try {
    if (!locator || typeof locator !== 'object') return unavailable;
    kind = (locator as Record<string, unknown>).kind;
  } catch {
    return unavailable;
  }
  if (kind === 'legacy_unlocated') return unavailable;
  if (kind !== 'chunk_v2') return unavailable;
  let chunkIndex: unknown; let para: unknown; let paraEnd: unknown;
  let page: unknown; let pageEnd: unknown;
  let charStart: unknown; let charEnd: unknown;
  let heading: unknown; let mid: unknown; let basis: unknown; let verified: unknown;
  try {
    const l = locator as unknown as Record<string, unknown>;
    chunkIndex = l.chunk_index; para = l.paragraph_no; paraEnd = l.paragraph_no_end;
    page = l.page_start; pageEnd = l.page_end;
    charStart = l.char_start; charEnd = l.char_end;
    heading = l.heading; mid = l.starts_mid_paragraph;
    basis = l.offset_basis; verified = l.offset_verified;
  } catch {
    return unavailable;
  }
  const posIntOrNull = (v: unknown): v is number | null =>
    v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1);
  if (
    verified !== true ||
    basis !== 'unicode_code_points' ||
    typeof chunkIndex !== 'number' || !Number.isSafeInteger(chunkIndex) || chunkIndex < 0 ||
    !posIntOrNull(para) || !posIntOrNull(paraEnd) ||
    (para === null) !== (paraEnd === null) ||
    (para !== null && paraEnd !== null && paraEnd < para) ||
    !posIntOrNull(page) || !posIntOrNull(pageEnd) ||
    (page === null) !== (pageEnd === null) ||
    (page !== null && pageEnd !== null && pageEnd < page) ||
    typeof charStart !== 'number' || !Number.isSafeInteger(charStart) || charStart < 0 ||
    typeof charEnd !== 'number' || !Number.isSafeInteger(charEnd) || charEnd <= charStart ||
    (heading !== null &&
      (typeof heading !== 'string' || heading.trim().length === 0 || heading.length > 256 ||
        // Control/bidi characters in a detected heading could forge
        // extra locator lines or verified wording in the UI.
        /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(heading))) ||
    typeof mid !== 'boolean'
  ) {
    return unavailable;
  }
  const parts: string[] = [];
  if (para !== null) {
    parts.push(
      paraEnd !== null && paraEnd !== para
        ? `Paras ${para}–${paraEnd} (as printed)`
        : `Para ${para} (as printed)`
    );
  }
  if (page !== null) {
    parts.push(
      pageEnd !== null && pageEnd !== page
        ? `PDF pages ${page}–${pageEnd}`
        : `PDF page ${page}`
    );
  }
  if (heading) parts.push(`Section heading (detected): ${heading}`);
  if (mid) {
    parts.push('Passage begins mid-paragraph — preceding text omitted');
  }
  return parts.length ? parts.join(' · ') : unavailable;
}

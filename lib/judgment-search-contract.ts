/**
 * Client-safe contract for grouped judgment search.
 *
 * This module holds ONLY types, level definitions and locator wording.
 * Fixture records, canonical text and the search engine live in
 * lib/judgment-search-grouped.ts (server-side) so canonical text can
 * never be bundled into the browser through a shared import.
 */

export type AuthenticationLevel = 'A' | 'B' | 'C' | 'D';

export const LEVEL_DEFINITIONS: Record<AuthenticationLevel, string> = {
  A: 'Level A — matched against an official judicial source. Only Level A may carry an official-source-verified badge.',
  B: 'Level B — from a reputable bulk dataset with documented official-source provenance, not yet matched record-by-record against an official court source. Not official-verified.',
  C: 'Level C — secondary dataset, not independently matched.',
  D: 'Level D — unverified, incomplete, conflicting or privacy-flagged. Quarantined; never shown in search.',
};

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
  if (locator.kind === 'legacy_unlocated') {
    return 'Location in judgment not available for this passage.';
  }
  const parts: string[] = [];
  if (locator.paragraph_no !== null) {
    parts.push(
      locator.paragraph_no_end !== null && locator.paragraph_no_end !== locator.paragraph_no
        ? `Paras ${locator.paragraph_no}–${locator.paragraph_no_end} (as printed)`
        : `Para ${locator.paragraph_no} (as printed)`
    );
  }
  if (locator.page_start !== null) {
    parts.push(
      locator.page_end !== null && locator.page_end !== locator.page_start
        ? `PDF pages ${locator.page_start}–${locator.page_end}`
        : `PDF page ${locator.page_start}`
    );
  }
  if (locator.heading) parts.push(`Section heading (detected): ${locator.heading}`);
  if (locator.starts_mid_paragraph) {
    parts.push('Passage begins mid-paragraph — preceding text omitted');
  }
  return parts.length ? parts.join(' · ') : 'Location in judgment not available for this passage.';
}

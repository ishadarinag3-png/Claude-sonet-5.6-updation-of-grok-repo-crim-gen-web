/**
 * Grouped judgment search — prototype engine (server-side only).
 *
 * Design target: pilot grouped search integrated behind a server API.
 * This prototype runs ONLY on clearly labelled fixture records. No
 * pilot database is copied into the repo, no full/canonical text is
 * exposed, and Level D (quarantined) records can never be returned —
 * they are filtered before ranking, not after.
 *
 * Chunk locators (pilot schema v2): a chunk claiming v2 metadata is
 * emitted only after its text is verified against the judgment's
 * canonical text at [char_start, char_end) in Unicode code points
 * (see lib/chunk-offsets.ts). Legacy chunks without offsets get
 * locator { kind: 'legacy_unlocated' } — fields absent, never
 * backfilled — and no highlight. A v2-claiming chunk that fails
 * verification is excluded; if it was the only matching passage the
 * response is state:'error' (integrity failure), never a misleading
 * 'empty'. Canonical text stays in this server module: the UI imports
 * only lib/judgment-search-contract.ts, so it cannot be bundled.
 */
import {
  findTermHighlightUtf16,
  verifyChunkAgainstCanonical,
} from './chunk-offsets';
import {
  LEVEL_DEFINITIONS,
  type AuthenticationLevel,
  type GroupedSearchRequest,
  type GroupedSearchResponse,
  type GroupedSearchResult,
  type PassageLocator,
} from './judgment-search-contract';

export { LEVEL_A_COUNT, LEVEL_DEFINITIONS } from './judgment-search-contract';
export type {
  AuthenticationLevel,
  GroupedSearchRequest,
  GroupedSearchResponse,
  GroupedSearchResult,
  PassageLocator,
} from './judgment-search-contract';

/** Internal v2 locator as stored (pilot field names); not yet verified. */
export interface InternalChunkLocator {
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
}

export interface FixtureChunk {
  text: string; // short fixture snippet only — never full text
  /** Denormalised chunk level (pilot ChunkRecord); must agree with the judgment. */
  authenticationLevel?: AuthenticationLevel;
  /** Absent = legacy chunk without credible offsets. Present = v2 claim, verified before use. */
  locator?: InternalChunkLocator;
}

export interface FixtureJudgment {
  judgmentId: string;
  title: string;
  court: 'supreme_court' | 'phhc';
  decisionDate: string; // ISO yyyy-mm-dd
  citation: string | null;
  cnr: string | null;
  authenticationLevel: AuthenticationLevel;
  sourceLabel: string;
  /** Server-only; used solely to verify chunk offsets. Never serialised. */
  canonicalTextInternalOnly?: string;
  chunks: FixtureChunk[];
}

const SC_CHUNK_V2 =
  'Fixture passage: \u{1F600} bail is the rule and jail the exception; anticipatory bail requires careful scrutiny.';
const SC_CHUNK_LEGACY =
  'Fixture passage: conditions must be proportionate and not punitive.';
const PHHC_CHUNK_V2 =
  'Fixture passage: quashing of FIR where allegations, taken at face value, disclose no offence.';
const D_CHUNK =
  'Fixture passage: bail quashing secret quarantined text.';

export const FIXTURE_JUDGMENTS: FixtureJudgment[] = [
  {
    judgmentId: 'FIXTURE-SC-1',
    title: 'Fixture Bail Principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: '[2099] 1 S.C.R. 1',
    cnr: 'ESCR999999999999',
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    // Astral emoji inside the v2 chunk: code-point and UTF-16 offsets
    // diverge after it, so a unit confusion fails verification/tests.
    canonicalTextInternalOnly: `${SC_CHUNK_V2}\n\n${SC_CHUNK_LEGACY}`,
    chunks: [
      {
        text: SC_CHUNK_V2,
        authenticationLevel: 'B',
        locator: {
          chunk_index: 0,
          paragraph_no: 2,
          paragraph_no_end: 2,
          page_start: 2,
          page_end: 3,
          char_start: 0,
          char_end: 104, // code points; UTF-16 length is 105
          heading: 'BAIL PRINCIPLES',
          starts_mid_paragraph: false,
          offset_basis: 'unicode_code_points',
        },
      },
      // Legacy chunk: no locator, honestly unlocated, no highlight.
      { text: SC_CHUNK_LEGACY, authenticationLevel: 'B' },
    ],
  },
  {
    judgmentId: 'FIXTURE-PHHC-1',
    title: 'Fixture FIR Quashing (sample record)',
    court: 'phhc',
    decisionDate: '2025-03-02',
    citation: null,
    cnr: 'PHHC999999999998',
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    // Gurmukhi + Devanagari combining sequences in the prefix (BMP:
    // 1 code point = 1 UTF-16 unit each, combining marks included).
    canonicalTextInternalOnly:
      'Fixture sample \u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40 \u0939\u093F\u0928\u094D\u0926\u0940 heading.\n\n' +
      PHHC_CHUNK_V2,
    chunks: [
      {
        text: PHHC_CHUNK_V2,
        authenticationLevel: 'B',
        locator: {
          chunk_index: 1,
          paragraph_no: 12,
          paragraph_no_end: 13,
          page_start: 3,
          page_end: 4,
          char_start: 39,
          char_end: 132,
          heading: 'QUASHING OF FIR',
          starts_mid_paragraph: true,
          offset_basis: 'unicode_code_points',
        },
      },
    ],
  },
  {
    judgmentId: 'FIXTURE-D-QUARANTINED',
    title: 'Fixture Quarantined Record (must never appear)',
    court: 'phhc',
    decisionDate: '2025-03-03',
    citation: null,
    cnr: 'PHHC999999999999',
    authenticationLevel: 'D',
    sourceLabel: 'Fixture quarantine sample',
    canonicalTextInternalOnly: D_CHUNK,
    chunks: [
      {
        text: D_CHUNK,
        authenticationLevel: 'D',
        locator: {
          chunk_index: 0,
          paragraph_no: 1,
          paragraph_no_end: 1,
          page_start: 1,
          page_end: 1,
          char_start: 0,
          char_end: 55,
          heading: null,
          starts_mid_paragraph: false,
          offset_basis: 'unicode_code_points',
        },
      },
    ],
  },
];

const CNR_RE = /\b[A-Za-z]{4}\d{12}\b/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}
function isPosIntOrNull(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1);
}

/**
 * Validate stored v2 metadata shape (boundary data, no coercion/repair)
 * and verify the offset invariant against canonical text. Returns the
 * public locator only when everything checks out; otherwise null.
 */
function verifyLocator(
  judgment: FixtureJudgment,
  chunk: FixtureChunk
): Extract<PassageLocator, { kind: 'chunk_v2' }> | null {
  const loc = chunk.locator as InternalChunkLocator | undefined;
  if (!loc || typeof loc !== 'object') return null;
  if (!isNonNegInt(loc.chunk_index)) return null;
  if (!isPosIntOrNull(loc.paragraph_no) || !isPosIntOrNull(loc.paragraph_no_end)) return null;
  if ((loc.paragraph_no === null) !== (loc.paragraph_no_end === null)) return null;
  if (loc.paragraph_no !== null && loc.paragraph_no_end! < loc.paragraph_no) return null;
  if (!isPosIntOrNull(loc.page_start) || !isPosIntOrNull(loc.page_end)) return null;
  if ((loc.page_start === null) !== (loc.page_end === null)) return null;
  if (loc.page_start !== null && loc.page_end! < loc.page_start) return null;
  if (loc.heading !== null && (typeof loc.heading !== 'string' || !loc.heading.trim())) return null;
  if (typeof loc.starts_mid_paragraph !== 'boolean') return null;
  if (loc.offset_basis !== 'unicode_code_points') return null;
  if (typeof judgment.canonicalTextInternalOnly !== 'string') return null;
  const check = verifyChunkAgainstCanonical(judgment.canonicalTextInternalOnly, {
    text: chunk.text,
    char_start: loc.char_start,
    char_end: loc.char_end,
  });
  if (!check.ok) return null;
  // Explicit allowlist: internal record fields never spread into output.
  return {
    kind: 'chunk_v2',
    chunk_index: loc.chunk_index,
    paragraph_no: loc.paragraph_no,
    paragraph_no_end: loc.paragraph_no_end,
    page_start: loc.page_start,
    page_end: loc.page_end,
    char_start: loc.char_start,
    char_end: loc.char_end,
    heading: loc.heading,
    starts_mid_paragraph: loc.starts_mid_paragraph,
    offset_basis: 'unicode_code_points',
    offset_verified: true,
  };
}

export function groupedJudgmentSearch(
  req: GroupedSearchRequest,
  corpus: FixtureJudgment[] = FIXTURE_JUDGMENTS
): GroupedSearchResponse {
  const q = (req.q ?? '').trim();
  if (!q) return { ok: false, state: 'error', error: 'Query is required.' };
  if (req.level && !['all', 'A', 'B', 'C'].includes(req.level)) {
    return { ok: false, state: 'error', error: 'Unsupported authentication level filter. Level D is quarantined and cannot be searched.' };
  }
  if ((req.dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(req.dateFrom)) ||
      (req.dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(req.dateTo))) {
    return { ok: false, state: 'error', error: 'Dates must be ISO yyyy-mm-dd.' };
  }
  const limit = Math.min(Math.max(req.limit ?? 10, 1), 25);

  // Quarantine first: Level D removed before any matching/ranking,
  // so even a corrupt D record can only ever yield 'empty'.
  let pool = corpus.filter((j) => j.authenticationLevel !== 'D');
  if (req.court && req.court !== 'all') pool = pool.filter((j) => j.court === req.court);
  if (req.level && req.level !== 'all') pool = pool.filter((j) => j.authenticationLevel === req.level);
  if (req.dateFrom) pool = pool.filter((j) => j.decisionDate >= req.dateFrom!);
  if (req.dateTo) pool = pool.filter((j) => j.decisionDate <= req.dateTo!);

  const cnrMatch = q.match(CNR_RE)?.[0].toUpperCase();
  const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);

  let integrityFailure = false;

  const scored = pool.map((j) => {
    let matchType: GroupedSearchResult['matchType'] = 'text';
    let score = 0;
    const exact =
      (cnrMatch !== undefined && j.cnr === cnrMatch) ||
      (j.citation !== null && norm(q).includes(norm(j.citation)));
    if (cnrMatch && j.cnr === cnrMatch) { matchType = 'exact_cnr'; score += 1000; }
    if (j.citation && norm(q).includes(norm(j.citation))) { matchType = 'exact_citation'; score += 1000; }

    let best: { chunk: FixtureChunk; locator: PassageLocator } | null = null;
    let bestScore = -1;
    for (const chunk of j.chunks) {
      // Chunk-level quarantine: a D or level-mismatched chunk is
      // excluded even inside a searchable judgment (fail closed).
      if (chunk.authenticationLevel && chunk.authenticationLevel !== j.authenticationLevel) continue;
      const termScore = terms.reduce(
        (acc, t) => acc + (chunk.text.toLowerCase().includes(t) ? 1 : 0), 0);
      let locator: PassageLocator;
      if (chunk.locator === undefined) {
        locator = { kind: 'legacy_unlocated' };
      } else {
        const verified = verifyLocator(j, chunk);
        if (!verified) {
          // Corrupt v2 claim: never shown, never repaired. It counts
          // as an integrity failure only if it would have matched.
          if (exact || termScore > 0) integrityFailure = true;
          continue;
        }
        locator = verified;
      }
      if (termScore > bestScore) { bestScore = termScore; best = { chunk, locator }; }
    }
    score += Math.max(bestScore, 0);
    if (terms.some((t) => j.title.toLowerCase().includes(t))) score += 2;
    return { j, matchType, score, best, bestScore };
  }).filter((r) => r.best !== null && (r.score >= 1000 || r.bestScore > 0));

  // Grouped by judgment: one result per judgment, best passage only.
  scored.sort((a, b) => b.score - a.score);
  const results: GroupedSearchResult[] = scored.slice(0, limit).map(({ j, matchType, best }) => {
    const { chunk, locator } = best!;
    const result: GroupedSearchResult = {
      judgmentId: j.judgmentId,
      title: j.title,
      court: j.court,
      decisionDate: j.decisionDate,
      citation: j.citation,
      cnr: j.cnr,
      authenticationLevel: j.authenticationLevel as Exclude<AuthenticationLevel, 'D'>,
      levelDefinition: LEVEL_DEFINITIONS[j.authenticationLevel],
      officialVerifiedBadge: false,
      matchType,
      bestPassage: chunk.text,
      locator,
      sourceLabel: j.sourceLabel,
      fixture: true,
    };
    // Highlight only for offset-verified v2 chunks; legacy passages
    // get no fabricated range even when a term plainly occurs.
    if (locator.kind === 'chunk_v2') {
      const highlight = findTermHighlightUtf16(chunk.text, terms);
      if (highlight) result.highlight_utf16 = highlight;
    }
    return result;
  });

  if (results.length === 0 && integrityFailure) {
    return {
      ok: false,
      state: 'error',
      error: 'Judgment search integrity check failed for a matching passage (chunk offset verification). This is a failure, not an empty result set.',
    };
  }

  return {
    ok: true,
    state: results.length ? 'results' : 'empty',
    abstain: results.length === 0,
    results,
    levelADefinition: LEVEL_DEFINITIONS.A,
    levelBDefinition: LEVEL_DEFINITIONS.B,
    prototype: true,
    notice: 'Prototype on fixture sample records only. Level A count is 0; no official-verified badge is shown. Full text is not available through this endpoint.',
  };
}

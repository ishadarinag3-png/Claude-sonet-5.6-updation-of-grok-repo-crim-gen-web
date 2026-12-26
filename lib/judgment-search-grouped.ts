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
import { normalizeCitation, wordsOf } from './judgment-query';
import {
  LEVEL_A_COUNT,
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

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}
function isPosIntOrNull(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1);
}

/** Real calendar date, yyyy-mm-dd (2025-02-30 never filters/widens). */
function isRealDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const year = Number(m[1]); const month = Number(m[2]); const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function nonEmptyString(v: unknown, max = 512): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

/**
 * Validate stored v2 metadata shape (boundary data, no coercion/repair)
 * and verify the offset invariant against canonical text. Every field
 * is read exactly once into locals first, so a flipping getter cannot
 * verify as one locator and be emitted as another. Returns the public
 * locator only when everything checks out; otherwise null.
 */
function verifyLocator(
  canonicalText: unknown,
  chunkText: string,
  rawLocator: unknown
): Extract<PassageLocator, { kind: 'chunk_v2' }> | null {
  let chunkIndex: unknown; let para: unknown; let paraEnd: unknown;
  let page: unknown; let pageEnd: unknown;
  let charStart: unknown; let charEnd: unknown;
  let heading: unknown; let mid: unknown; let basis: unknown;
  try {
    if (!rawLocator || typeof rawLocator !== 'object') return null;
    const loc = rawLocator as Record<string, unknown>;
    chunkIndex = loc.chunk_index; para = loc.paragraph_no; paraEnd = loc.paragraph_no_end;
    page = loc.page_start; pageEnd = loc.page_end;
    charStart = loc.char_start; charEnd = loc.char_end;
    heading = loc.heading; mid = loc.starts_mid_paragraph; basis = loc.offset_basis;
  } catch {
    return null;
  }
  if (!isNonNegInt(chunkIndex)) return null;
  if (!isPosIntOrNull(para) || !isPosIntOrNull(paraEnd)) return null;
  if ((para === null) !== (paraEnd === null)) return null;
  if (para !== null && paraEnd !== null && paraEnd < para) return null;
  if (!isPosIntOrNull(page) || !isPosIntOrNull(pageEnd)) return null;
  if ((page === null) !== (pageEnd === null)) return null;
  if (page !== null && pageEnd !== null && pageEnd < page) return null;
  if (heading !== null && (!nonEmptyString(heading, 256) ||
      /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(heading))) return null;
  if (typeof mid !== 'boolean') return null;
  if (basis !== 'unicode_code_points') return null;
  if (typeof canonicalText !== 'string') return null;
  const check = verifyChunkAgainstCanonical(canonicalText, {
    text: chunkText,
    char_start: charStart as number,
    char_end: charEnd as number,
  });
  if (!check.ok) return null;
  // Explicit allowlist of snapshotted values: internal record fields
  // (and flipping getters) never reach the output.
  return {
    kind: 'chunk_v2',
    chunk_index: chunkIndex,
    paragraph_no: para,
    paragraph_no_end: paraEnd,
    page_start: page,
    page_end: pageEnd,
    char_start: charStart as number,
    char_end: charEnd as number,
    heading: heading as string | null,
    starts_mid_paragraph: mid,
    offset_basis: 'unicode_code_points',
    offset_verified: true,
  };
}

interface SnapshotChunk {
  text: string;
  authenticationLevel: unknown;
  locator: unknown;
  hasLocator: boolean;
}

interface SnapshotJudgment {
  judgmentId: string;
  title: string;
  court: 'supreme_court' | 'phhc';
  decisionDate: string;
  citation: string | null;
  cnr: string | null;
  authenticationLevel: Exclude<AuthenticationLevel, 'D'>;
  sourceLabel: string;
  canonicalText: unknown;
  chunks: SnapshotChunk[];
}

const REQUEST_KEYS = ['q', 'court', 'dateFrom', 'dateTo', 'level', 'limit'] as const;

export function groupedJudgmentSearch(
  req: GroupedSearchRequest,
  corpus: FixtureJudgment[] = FIXTURE_JUDGMENTS
): GroupedSearchResponse {
  const error = (message: string): GroupedSearchResponse =>
    ({ ok: false, state: 'error', error: message });

  // Snapshot the request reading each field exactly once: bogus
  // sort/filter/mode declarations (unknown keys, non-string q, bogus
  // court/level, impossible dates, NaN/string/fractional limit) are a
  // typed error, never a silently widened or narrowed search, and a
  // flipping getter cannot validate narrow and execute wide.
  let qRaw: unknown; let court: unknown; let level: unknown;
  let dateFrom: unknown; let dateTo: unknown; let limitRaw: unknown;
  try {
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
      return error('A search request is required.');
    }
    for (const key of Object.keys(req)) {
      if (!(REQUEST_KEYS as readonly string[]).includes(key)) {
        return error('Unsupported search declaration.');
      }
    }
    const r = req as unknown as Record<string, unknown>;
    qRaw = r.q; court = r.court; level = r.level;
    dateFrom = r.dateFrom; dateTo = r.dateTo; limitRaw = r.limit;
  } catch {
    return error('A search request is required.');
  }
  if (typeof qRaw !== 'string' || !qRaw.trim()) return error('Query is required.');
  if (qRaw.length > 500) return error('Query is too long.');
  const q = qRaw.trim();
  if (court !== undefined && court !== 'all' && court !== 'supreme_court' && court !== 'phhc') {
    return error('Unsupported court filter.');
  }
  if (level !== undefined && level !== 'all' && level !== 'A' && level !== 'B' && level !== 'C') {
    return error('Unsupported authentication level filter. Level D is quarantined and cannot be searched.');
  }
  if ((dateFrom !== undefined && !isRealDate(dateFrom)) ||
      (dateTo !== undefined && !isRealDate(dateTo))) {
    return error('Dates must be real ISO yyyy-mm-dd dates.');
  }
  if (dateFrom !== undefined && dateTo !== undefined &&
      (dateFrom as string) > (dateTo as string)) {
    return error('Date range is inverted.');
  }
  if (limitRaw !== undefined &&
      (typeof limitRaw !== 'number' || !Number.isSafeInteger(limitRaw) || limitRaw < 1)) {
    return error('Limit must be a positive integer.');
  }
  const limit = Math.min(limitRaw ?? 10, 25);

  if (!Array.isArray(corpus) || corpus.length > 10_000) {
    return error('Judgment search corpus is unavailable.');
  }

  // Snapshot + validate the corpus. Quarantine first: only an exact
  // Level A/B/C declaration is searchable — Level D and every bogus,
  // lowercase or non-string level are excluded before matching, and
  // each record/chunk field is read exactly once so flipping getters
  // cannot pass quarantine as B and be emitted as D (or emit text /
  // locator offsets that were never verified).
  const pool: SnapshotJudgment[] = [];
  const seenJudgmentIds = new Set<string>();
  for (let i = 0; i < corpus.length; i += 1) {
    let raw: Record<string, unknown> | null;
    let jLevel: unknown;
    try {
      const entry = corpus[i] as unknown;
      if (!entry || typeof entry !== 'object') continue;
      raw = entry as Record<string, unknown>;
      jLevel = raw.authenticationLevel;
    } catch {
      continue;
    }
    // While real Level A is 0, a self-declared 'A' is not evidence of
    // official-source matching and must not be emitted with the
    // Level A definition; only B/C are searchable.
    if (jLevel !== 'B' && jLevel !== 'C' && !(LEVEL_A_COUNT > 0 && jLevel === 'A')) continue;
    let judgmentId: unknown; let title: unknown; let jCourt: unknown;
    let decisionDate: unknown; let citation: unknown; let cnr: unknown;
    let sourceLabel: unknown; let canonicalText: unknown; let rawChunks: unknown;
    try {
      judgmentId = raw.judgmentId; title = raw.title; jCourt = raw.court;
      decisionDate = raw.decisionDate; citation = raw.citation; cnr = raw.cnr;
      sourceLabel = raw.sourceLabel;
      canonicalText = raw.canonicalTextInternalOnly; rawChunks = raw.chunks;
    } catch {
      continue;
    }
    if (
      !nonEmptyString(judgmentId, 128) || !nonEmptyString(title) ||
      (jCourt !== 'supreme_court' && jCourt !== 'phhc') ||
      !isRealDate(decisionDate) || !nonEmptyString(sourceLabel) ||
      (citation !== null && !nonEmptyString(citation)) ||
      (cnr !== null && (typeof cnr !== 'string' || !/^[A-Z]{4}\d{12}$/.test(cnr))) ||
      !Array.isArray(rawChunks)
    ) {
      continue;
    }
    if (court !== undefined && court !== 'all' && jCourt !== court) continue;
    if (level !== undefined && level !== 'all' && jLevel !== level) continue;
    if (dateFrom !== undefined && decisionDate < (dateFrom as string)) continue;
    if (dateTo !== undefined && decisionDate > (dateTo as string)) continue;
    if (seenJudgmentIds.has(judgmentId)) continue; // one result per judgment
    seenJudgmentIds.add(judgmentId);
    const chunks: SnapshotChunk[] = [];
    for (let c = 0; c < Math.min(rawChunks.length, 200); c += 1) {
      try {
        const entry = rawChunks[c] as unknown;
        if (!entry || typeof entry !== 'object') continue;
        const chunk = entry as Record<string, unknown>;
        const text = chunk.text;
        const chunkLevel = chunk.authenticationLevel;
        const locator = chunk.locator;
        if (typeof text !== 'string' || text.length === 0 || text.length > 5_000) continue;
        chunks.push({
          text,
          authenticationLevel: chunkLevel,
          locator,
          hasLocator: locator !== undefined,
        });
      } catch {
        continue;
      }
    }
    pool.push({
      judgmentId, title, court: jCourt, decisionDate,
      citation: citation as string | null, cnr: cnr as string | null,
      authenticationLevel: jLevel, sourceLabel,
      canonicalText: typeof canonicalText === 'string' && canonicalText.length <= 200_000
        ? canonicalText : undefined,
      chunks,
    });
  }

  const cnrMatch = q.match(CNR_RE)?.[0].toUpperCase();
  // Unicode tokenisation (NFC, combining marks): PA/HI queries match
  // PA/HI text; short numeric terms (e.g. section 35) stay searchable.
  const terms = [...new Set(wordsOf(q).filter(
    (t) => [...t].length > 2 || /^\p{N}+$/u.test(t),
  ))].slice(0, 32);
  const normQ = ` ${normalizeCitation(q)} `;

  let integrityFailure = false;

  const scored = pool.map((j) => {
    let matchType: GroupedSearchResult['matchType'] = 'text';
    let score = 0;
    // An empty-normalising citation ("---") is contained in every
    // query; it must never manufacture an exact-citation match.
    const citationNorm = j.citation !== null ? normalizeCitation(j.citation) : '';
    // Token-boundary containment: embedded digits (120201SCR19) must
    // not manufacture an exact-citation match for 2020 1 SCR 1.
    const citationExact = citationNorm.length >= 4 && normQ.includes(` ${citationNorm} `);
    const cnrExact = cnrMatch !== undefined && j.cnr === cnrMatch;
    const exact = cnrExact || citationExact;
    if (cnrExact) { matchType = 'exact_cnr'; score += 1000; }
    if (citationExact) { matchType = 'exact_citation'; score += 1000; }

    let best: { chunk: SnapshotChunk; locator: PassageLocator } | null = null;
    let bestScore = -1;
    for (const chunk of j.chunks) {
      // Chunk-level quarantine: a D or level-mismatched chunk is
      // excluded even inside a searchable judgment (fail closed).
      if (chunk.authenticationLevel !== j.authenticationLevel) continue;
      const termScore = terms.reduce(
        (acc, t) => acc + (chunk.text.normalize('NFC').toLowerCase().includes(t) ? 1 : 0), 0);
      let locator: PassageLocator;
      if (!chunk.hasLocator) {
        locator = { kind: 'legacy_unlocated' };
      } else {
        const verified = verifyLocator(j.canonicalText, chunk.text, chunk.locator);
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
    if (terms.some((t) => j.title.normalize('NFC').toLowerCase().includes(t))) score += 2;
    return { j, matchType, score, best, bestScore };
  }).filter((r) => r.best !== null && (r.score >= 1000 || r.bestScore > 0));

  // Grouped by judgment: one result per judgment, best passage only.
  // Deterministic tie-break (date desc, id asc) so equal scores never
  // depend on corpus order.
  scored.sort((a, b) =>
    b.score - a.score ||
    (a.j.decisionDate < b.j.decisionDate ? 1 : a.j.decisionDate > b.j.decisionDate ? -1 : 0) ||
    (a.j.judgmentId < b.j.judgmentId ? -1 : a.j.judgmentId > b.j.judgmentId ? 1 : 0));
  const results: GroupedSearchResult[] = scored.slice(0, limit).map(({ j, matchType, best }) => {
    const { chunk, locator } = best!;
    const result: GroupedSearchResult = {
      judgmentId: j.judgmentId,
      title: j.title,
      court: j.court,
      decisionDate: j.decisionDate,
      citation: j.citation,
      cnr: j.cnr,
      authenticationLevel: j.authenticationLevel,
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
    return error(
      'Judgment search integrity check failed for a matching passage (chunk offset verification). This is a failure, not an empty result set.');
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

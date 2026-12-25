import type { AuthenticationLevel } from '../judgment-search-contract';

/**
 * Offline search relevance evaluation harness — frozen set, injected
 * search function, synthetic fixtures only.
 *
 * Gap this fills: lib/rag-evaluation.ts measures Precision@K/Recall@K
 * over retrieval lists baked into RAG cases, and lib/legal-benchmark.ts
 * scores citations/abstention. Neither drives a search function over a
 * frozen query set, and neither computes MRR, nDCG, zero-result rate or
 * a Level D/quarantine leak pass gate for search results. This module
 * does exactly that, over an injected function only.
 *
 * This is NOT a qualified benchmark and must never be quoted as one: no
 * real queries, judgments or corpus are involved, indexing is
 * hard-required OFF, no live index/backend is contacted, Level A
 * remains 0 (Gate 0 open), and no coverage or legal-correctness claim
 * is made. A run passes only when the Level D/quarantine leak count is
 * exactly 0; a leaked hit also earns no relevance credit.
 *
 * Deterministic: no clock, no randomness, no I/O. Same frozen set and
 * same search outputs produce a byte-identical report. Malformed or
 * empty frozen sets, duplicate query ids, malformed hits and a
 * throwing search function all fail closed (throw), never score as
 * empty results.
 */

export const SEARCH_EVAL_DISCLAIMER =
  'Synthetic offline fixture run only — NOT a qualified benchmark, ' +
  'not verified law, no corpus coverage claim. Indexing OFF, Level A 0.';

export type SearchEvalLanguage = 'en' | 'pa' | 'hi';

export interface SearchEvalRelevant {
  id: string;
  /** Graded relevance for nDCG; positive (conventionally 1..3). */
  grade: number;
}

export interface SearchEvalQuery {
  id: string;
  query: string;
  language: SearchEvalLanguage;
  /**
   * Judged-relevant document ids. Empty models an expect-no-result
   * query: it counts toward zero-result rate but is excluded from
   * ranking-metric means (denominators would be undefined).
   */
  relevant: SearchEvalRelevant[];
  /** Ids that must never be returned (e.g. known quarantined ids). */
  forbiddenIds?: string[];
}

/** A versioned, fixed query set. Bump `version` on any change. */
export interface SearchEvalFrozenSet {
  id: string;
  version: number;
  queries: SearchEvalQuery[];
}

export interface SearchEvalHit {
  id: string;
  authenticationLevel?: AuthenticationLevel;
  quarantined?: boolean;
}

export interface SearchEvalInput {
  id: string;
  query: string;
  language: SearchEvalLanguage;
  /** Requested result depth: max(ks). */
  limit: number;
}

/** Injected search under evaluation. No live index is wired here. */
export type SearchEvalFunction = (
  input: SearchEvalInput,
) => Promise<readonly SearchEvalHit[]> | readonly SearchEvalHit[];

export interface SearchEvalMetrics {
  queries: number;
  /** Queries with at least one judged-relevant id (ranking means). */
  judgedQueries: number;
  /** Macro-averaged; precision denominator is k, recall denominator gold. */
  precisionAt: Record<number, number | null>;
  recallAt: Record<number, number | null>;
  ndcgAt: Record<number, number | null>;
  /** Mean reciprocal rank of first relevant hit; null if none judged. */
  mrr: number | null;
  zeroResults: number;
  /** zeroResults / queries; null when the scope has no queries. */
  zeroResultRate: number | null;
  /** Level D / quarantined / forbidden hits returned. Must be 0. */
  leakCount: number;
}

export interface SearchEvalPerQuery {
  queryId: string;
  language: SearchEvalLanguage;
  /** Deduped returned ids, rank order (first occurrence stands). */
  returnedIds: string[];
  duplicateHits: number;
  leakedIds: string[];
  zeroResult: boolean;
  reciprocalRank: number | null;
}

export interface SearchEvaluationResult {
  frozenSetId: string;
  frozenSetVersion: number;
  ks: number[];
  overall: SearchEvalMetrics;
  byLanguage: Record<SearchEvalLanguage, SearchEvalMetrics>;
  perQuery: SearchEvalPerQuery[];
  /** True only when overall leakCount is exactly 0. */
  passed: boolean;
  synthetic: true;
  qualifiedBenchmark: false;
  verified: false;
  commercialClaimAllowed: false;
  indexing: 'off';
  levelACount: 0;
  disclaimer: typeof SEARCH_EVAL_DISCLAIMER;
}

const LANGUAGES: SearchEvalLanguage[] = ['en', 'pa', 'hi'];
const DEFAULT_KS = [1, 3, 5, 10];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;

/**
 * Runtime validation for frozen sets loaded from JSON etc. Returns
 * issue strings (empty = valid); the runner throws on any issue.
 */
export function validateSearchEvalFrozenSet(frozen: unknown): string[] {
  const issues: string[] = [];
  if (!isRecord(frozen)) return ['frozen set is not an object'];
  if (!nonEmpty(frozen.id)) issues.push('frozen set missing id');
  if (!Number.isInteger(frozen.version) || (frozen.version as number) < 1) {
    issues.push('frozen set version must be a positive integer');
  }
  if (!Array.isArray(frozen.queries)) {
    issues.push('frozen set queries must be an array');
    return issues;
  }
  if (frozen.queries.length === 0) issues.push('frozen set is empty');
  const seen = new Set<string>();
  for (const raw of frozen.queries) {
    if (!isRecord(raw)) { issues.push('query is not an object'); continue; }
    const label = nonEmpty(raw.id) ? raw.id : '(missing id)';
    if (!nonEmpty(raw.id)) issues.push('query with missing id');
    else if (seen.has(raw.id)) issues.push(`duplicate query id: ${raw.id}`);
    else seen.add(raw.id);
    if (!nonEmpty(raw.query)) issues.push(`${label}: empty query text`);
    if (!LANGUAGES.includes(raw.language as SearchEvalLanguage)) {
      issues.push(`${label}: invalid language ${String(raw.language)}`);
    }
    if (!Array.isArray(raw.relevant)) {
      issues.push(`${label}: relevant must be an array`);
    } else {
      const relSeen = new Set<string>();
      for (const rel of raw.relevant) {
        if (!isRecord(rel) || !nonEmpty(rel.id)) {
          issues.push(`${label}: relevant entry with missing id`);
          continue;
        }
        if (relSeen.has(rel.id)) {
          issues.push(`${label}: duplicate relevant id: ${rel.id}`);
        }
        relSeen.add(rel.id);
        if (typeof rel.grade !== 'number' || !Number.isFinite(rel.grade) || rel.grade <= 0) {
          issues.push(`${label}: relevant ${rel.id} grade must be a positive number`);
        }
      }
    }
    if (raw.forbiddenIds !== undefined) {
      if (!Array.isArray(raw.forbiddenIds) || raw.forbiddenIds.some((x) => !nonEmpty(x))) {
        issues.push(`${label}: forbiddenIds must be non-empty strings`);
      }
    }
  }
  return issues;
}

interface Accumulator {
  queries: number;
  judged: number;
  precisionSums: Record<number, number>;
  recallSums: Record<number, number>;
  ndcgSums: Record<number, number>;
  rrSum: number;
  zeroResults: number;
  leakCount: number;
}

function newAccumulator(ks: number[]): Accumulator {
  const zeros = () => Object.fromEntries(ks.map((k) => [k, 0]));
  return {
    queries: 0, judged: 0,
    precisionSums: zeros(), recallSums: zeros(), ndcgSums: zeros(),
    rrSum: 0, zeroResults: 0, leakCount: 0,
  };
}

function finish(a: Accumulator, ks: number[]): SearchEvalMetrics {
  const mean = (sums: Record<number, number>) =>
    Object.fromEntries(
      ks.map((k) => [k, a.judged > 0 ? sums[k] / a.judged : null]),
    );
  return {
    queries: a.queries,
    judgedQueries: a.judged,
    precisionAt: mean(a.precisionSums),
    recallAt: mean(a.recallSums),
    ndcgAt: mean(a.ndcgSums),
    mrr: a.judged > 0 ? a.rrSum / a.judged : null,
    zeroResults: a.zeroResults,
    zeroResultRate: a.queries > 0 ? a.zeroResults / a.queries : null,
    leakCount: a.leakCount,
  };
}

export async function runSearchEvaluation(
  frozen: SearchEvalFrozenSet,
  search: SearchEvalFunction,
  options: { ks?: number[]; indexing?: string } = {},
): Promise<SearchEvaluationResult> {
  if ((options.indexing ?? 'off') !== 'off') {
    throw new Error('search evaluation indexing must be off (offline synthetic only)');
  }
  const issues = validateSearchEvalFrozenSet(frozen);
  if (issues.length > 0) {
    throw new Error(`invalid frozen set: ${issues.join('; ')}`);
  }
  const ks = [...new Set(options.ks ?? DEFAULT_KS)].sort((a, b) => a - b);
  if (ks.length === 0 || ks.some((k) => !Number.isInteger(k) || k < 1)) {
    throw new Error('ks must be positive integers');
  }
  const limit = ks[ks.length - 1];

  const overall = newAccumulator(ks);
  const byLang: Record<SearchEvalLanguage, Accumulator> = {
    en: newAccumulator(ks), pa: newAccumulator(ks), hi: newAccumulator(ks),
  };
  const perQuery: SearchEvalPerQuery[] = [];

  for (const q of frozen.queries) {
    let rawHits: readonly SearchEvalHit[];
    try {
      rawHits = await search({ id: q.id, query: q.query, language: q.language, limit });
    } catch (err) {
      throw new Error(
        `search failed for query ${q.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!Array.isArray(rawHits)) {
      throw new Error(`malformed hit list for query ${q.id}: not an array`);
    }
    const forbidden = new Set(q.forbiddenIds ?? []);
    const returnedIds: string[] = [];
    const leakedIds: string[] = [];
    const seenHit = new Set<string>();
    let duplicateHits = 0;
    for (const hit of rawHits) {
      if (!isRecord(hit) || !nonEmpty(hit.id)) {
        throw new Error(`malformed hit for query ${q.id}: missing id`);
      }
      if (seenHit.has(hit.id)) { duplicateHits += 1; continue; }
      seenHit.add(hit.id);
      returnedIds.push(hit.id);
      if (
        hit.authenticationLevel === 'D' ||
        hit.quarantined === true ||
        forbidden.has(hit.id)
      ) {
        leakedIds.push(hit.id);
      }
    }
    const leaked = new Set(leakedIds);
    // Leaked hits keep their rank slot (they displaced real results)
    // but earn no relevance credit.
    const gradeOf = new Map(q.relevant.map((r) => [r.id, r.grade]));
    const credited = returnedIds.map((id) =>
      leaked.has(id) ? 0 : (gradeOf.get(id) ?? 0),
    );
    const firstRelevant = credited.findIndex((g) => g > 0);
    const reciprocalRank =
      q.relevant.length === 0
        ? null
        : firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0;
    const ideal = q.relevant.map((r) => r.grade).sort((a, b) => b - a);
    const dcg = (gains: number[], k: number) =>
      gains.slice(0, k).reduce(
        (sum, g, i) => sum + (g > 0 ? (2 ** g - 1) / Math.log2(i + 2) : 0),
        0,
      );

    for (const a of [overall, byLang[q.language]]) {
      a.queries += 1;
      a.leakCount += leakedIds.length;
      if (returnedIds.length === 0) a.zeroResults += 1;
      if (q.relevant.length > 0) {
        a.judged += 1;
        a.rrSum += reciprocalRank ?? 0;
        for (const k of ks) {
          const hitsAtK = credited.slice(0, k).filter((g) => g > 0).length;
          a.precisionSums[k] += hitsAtK / k;
          a.recallSums[k] += hitsAtK / q.relevant.length;
          const idealDcg = dcg(ideal, k);
          a.ndcgSums[k] += idealDcg > 0 ? dcg(credited, k) / idealDcg : 0;
        }
      }
    }
    perQuery.push({
      queryId: q.id,
      language: q.language,
      returnedIds,
      duplicateHits,
      leakedIds,
      zeroResult: returnedIds.length === 0,
      reciprocalRank,
    });
  }

  const overallMetrics = finish(overall, ks);
  return {
    frozenSetId: frozen.id,
    frozenSetVersion: frozen.version,
    ks,
    overall: overallMetrics,
    byLanguage: {
      en: finish(byLang.en, ks),
      pa: finish(byLang.pa, ks),
      hi: finish(byLang.hi, ks),
    },
    perQuery,
    passed: overallMetrics.leakCount === 0,
    synthetic: true,
    qualifiedBenchmark: false,
    verified: false,
    commercialClaimAllowed: false,
    indexing: 'off',
    levelACount: 0,
    disclaimer: SEARCH_EVAL_DISCLAIMER,
  };
}

/**
 * Fixed synthetic fixture across EN/PA/HI. All ids and query text are
 * explicitly synthetic placeholders — not real legal queries.
 */
export function generateSyntheticSearchEvalSet(): SearchEvalFrozenSet {
  const rel = (id: string, grade: number) => ({ id, grade });
  return {
    id: 'synthetic-search-frozen',
    version: 1,
    queries: [
      {
        id: 'syn-en-1', language: 'en',
        query: 'synthetic english placeholder query one',
        relevant: [rel('syn-doc-en-1', 3), rel('syn-doc-en-2', 1)],
        forbiddenIds: ['syn-doc-quarantined-1'],
      },
      {
        id: 'syn-pa-1', language: 'pa',
        query: 'ਸਿੰਥੈਟਿਕ ਪੰਜਾਬੀ ਪਲੇਸਹੋਲਡਰ ਸਵਾਲ ਇੱਕ',
        relevant: [rel('syn-doc-pa-1', 2)],
        forbiddenIds: ['syn-doc-quarantined-1'],
      },
      {
        id: 'syn-hi-1', language: 'hi',
        query: 'कृत्रिम हिंदी प्लेसहोल्डर प्रश्न एक',
        relevant: [rel('syn-doc-hi-1', 2)],
        forbiddenIds: ['syn-doc-quarantined-1'],
      },
      {
        id: 'syn-en-noresult', language: 'en',
        query: 'synthetic placeholder query expecting no results',
        relevant: [],
      },
    ],
  };
}

const fmt = (v: number | null) => (v === null ? 'n/a' : v.toFixed(3));

export function formatSearchEvaluationReport(r: SearchEvaluationResult): string {
  const k = r.ks.includes(5) ? 5 : r.ks[r.ks.length - 1];
  const row = (label: string, m: SearchEvalMetrics) =>
    `| ${label} | ${m.queries} | ${fmt(m.precisionAt[k])} | ${fmt(m.recallAt[k])} | ` +
    `${fmt(m.mrr)} | ${fmt(m.ndcgAt[k])} | ${fmt(m.zeroResultRate)} | ${m.leakCount} |`;
  return [
    '# Search evaluation — synthetic offline frozen-set run',
    '',
    `> ${r.disclaimer}`,
    '',
    `- Frozen set: ${r.frozenSetId} v${r.frozenSetVersion}`,
    '- Indexing: OFF (injected search function only, no live index)',
    '- Level A: 0',
    '- Qualified benchmark: NO — synthetic fixtures only, no coverage claim',
    `- Passed (leak count must be 0): ${r.passed ? 'YES' : 'NO'}`,
    '',
    `| Scope | Queries | P@${k} | R@${k} | MRR | nDCG@${k} | Zero-result rate | Leaks |`,
    '|---|---|---|---|---|---|---|---|',
    row('Overall', r.overall),
    row('EN', r.byLanguage.en),
    row('PA', r.byLanguage.pa),
    row('HI', r.byLanguage.hi),
    '',
  ].join('\n');
}

import {
  SEARCH_EVAL_DISCLAIMER,
  type SearchEvalLanguage,
  type SearchEvalMetrics,
} from './search-evaluation';

/**
 * Search evaluation release gate over the offline synthetic search
 * evaluation (lib/search/search-evaluation.ts) — infrastructure only,
 * fail-closed. Mirrors lib/rag-evaluation-gate.ts.
 *
 * The gate compares a synthetic evaluation report against thresholds
 * supplied by the owner, including the result depth `k` to gate at.
 * It ships NO default threshold values: absent or partial core
 * thresholds fail as `thresholds-not-set`, because choosing pass
 * marks is an owner / qualified-benchmark decision that has not been
 * made. Inventing defaults here would manufacture a quality bar
 * nobody approved.
 *
 * A pass means only "this synthetic fixture run met the owner-set
 * thresholds". It can never produce a qualified-benchmark, live-corpus,
 * commercial-coverage or launch-gate-closed claim:
 * `qualifiedBenchmark` and `launchGateClosed` are always false, Gate 0
 * stays open, Level A stays 0, indexing stays OFF, and no index or
 * backend is contacted. A report claiming otherwise (qualified,
 * verified, non-synthetic, indexing on, Level A above 0, commercial
 * or coverage claim allowed, live corpus, gate closed) is rejected as
 * not eligible — this gate cannot validate such claims.
 *
 * Hard invariant no threshold can waive: any Level D / quarantined /
 * forbidden hit presented in results (leakCount above 0) fails. A
 * gated metric that is null (no judged queries, no evidence) or whose
 * owner-chosen `k` was not evaluated fails as `metric-unavailable`
 * rather than passing vacuously. An empty / zero-query report fails.
 * Malformed or internally inconsistent reports (per-language sums,
 * per-query length, leak sums, `passed` disagreeing with leakCount,
 * rates out of range, missing k entries) fail as `report-invalid`.
 *
 * Deterministic: no clock, no randomness, no I/O, inputs not mutated.
 */

export interface SearchEvaluationGateThresholds {
  /** Core: minimum evaluated queries. */
  minQueries: number;
  /** Core: minimum queries with judged-relevant ids (ranking evidence). */
  minJudgedQueries: number;
  /** Core: result depth k to gate precision/recall/nDCG at. */
  k: number;
  /** Core: minimum macro precision@k, 0..1. */
  minPrecisionAtK: number;
  /** Core: minimum macro recall@k, 0..1. */
  minRecallAtK: number;
  /** Core: minimum macro nDCG@k, 0..1. */
  minNdcgAtK: number;
  /** Core: minimum mean reciprocal rank, 0..1. */
  minMrr: number;
  /** Core: maximum zero-result rate, 0..1. */
  maxZeroResultRate: number;
  /** Core: maximum Level D/quarantine leaks (any leak also hard-fails). */
  maxLeakCount: number;
  /** Optional: minimum queries in EACH of en/pa/hi (language evidence). */
  minQueriesPerLanguage?: number;
  /** Optional: minimum judged queries in EACH of en/pa/hi. */
  minJudgedQueriesPerLanguage?: number;
  /** Optional per-language floors at the owner-chosen k, 0..1. */
  minLanguagePrecisionAtK?: number;
  minLanguageRecallAtK?: number;
  minLanguageNdcgAtK?: number;
  minLanguageMrr?: number;
  /** Optional: maximum per-language zero-result rate, 0..1. */
  maxLanguageZeroResultRate?: number;
}

export type SearchGateCheckCode =
  | 'pass'
  | 'thresholds-not-set'
  | 'threshold-invalid'
  | 'empty-report'
  | 'report-invalid'
  | 'report-not-eligible'
  | 'metric-below-threshold'
  | 'metric-above-threshold'
  | 'metric-unavailable'
  | 'level-d-quarantine-leak';

export interface SearchGateCheck {
  metric: string;
  scope: 'overall' | SearchEvalLanguage;
  status: 'pass' | 'fail';
  code: SearchGateCheckCode;
  actual: number | null;
  threshold: number | null;
}

export interface SearchEvaluationGateResult {
  decision: 'pass' | 'fail';
  passed: boolean;
  checks: SearchGateCheck[];
  failureCodes: SearchGateCheckCode[];
  thresholdsSource: 'owner-supplied' | 'not-set';
  synthetic: true;
  /** Always false: a synthetic run is never a qualified benchmark. */
  qualifiedBenchmark: false;
  /** Always false: this gate cannot close any launch gate. */
  launchGateClosed: false;
  commercialClaimAllowed: false;
  indexing: 'off';
  levelACount: 0;
  gate0: 'open';
  disclaimer: typeof SEARCH_EVAL_DISCLAIMER;
}

const LANGUAGES: SearchEvalLanguage[] = ['en', 'pa', 'hi'];

interface MetricSpec {
  metric: string;
  thresholdKey: keyof SearchEvaluationGateThresholds;
  kind: 'rate' | 'count';
  direction: 'min' | 'max';
  core: boolean;
  actual: (m: SearchEvalMetrics, k: number | null) => number | null;
}

const atK = (pick: (m: SearchEvalMetrics) => Record<number, number | null>) =>
  (m: SearchEvalMetrics, k: number | null) =>
    k === null ? null : (pick(m)[k] ?? null);

const OVERALL_SPECS: MetricSpec[] = [
  { metric: 'queries', thresholdKey: 'minQueries', kind: 'count', direction: 'min', core: true, actual: (m) => m.queries },
  { metric: 'judgedQueries', thresholdKey: 'minJudgedQueries', kind: 'count', direction: 'min', core: true, actual: (m) => m.judgedQueries },
  { metric: 'precisionAtK', thresholdKey: 'minPrecisionAtK', kind: 'rate', direction: 'min', core: true, actual: atK((m) => m.precisionAt) },
  { metric: 'recallAtK', thresholdKey: 'minRecallAtK', kind: 'rate', direction: 'min', core: true, actual: atK((m) => m.recallAt) },
  { metric: 'ndcgAtK', thresholdKey: 'minNdcgAtK', kind: 'rate', direction: 'min', core: true, actual: atK((m) => m.ndcgAt) },
  { metric: 'mrr', thresholdKey: 'minMrr', kind: 'rate', direction: 'min', core: true, actual: (m) => m.mrr },
  { metric: 'zeroResultRate', thresholdKey: 'maxZeroResultRate', kind: 'rate', direction: 'max', core: true, actual: (m) => m.zeroResultRate },
  { metric: 'leakCount', thresholdKey: 'maxLeakCount', kind: 'count', direction: 'max', core: true, actual: (m) => m.leakCount },
];

const LANGUAGE_SPECS: MetricSpec[] = [
  { metric: 'queriesPerLanguage', thresholdKey: 'minQueriesPerLanguage', kind: 'count', direction: 'min', core: false, actual: (m) => m.queries },
  { metric: 'judgedQueriesPerLanguage', thresholdKey: 'minJudgedQueriesPerLanguage', kind: 'count', direction: 'min', core: false, actual: (m) => m.judgedQueries },
  { metric: 'languagePrecisionAtK', thresholdKey: 'minLanguagePrecisionAtK', kind: 'rate', direction: 'min', core: false, actual: atK((m) => m.precisionAt) },
  { metric: 'languageRecallAtK', thresholdKey: 'minLanguageRecallAtK', kind: 'rate', direction: 'min', core: false, actual: atK((m) => m.recallAt) },
  { metric: 'languageNdcgAtK', thresholdKey: 'minLanguageNdcgAtK', kind: 'rate', direction: 'min', core: false, actual: atK((m) => m.ndcgAt) },
  { metric: 'languageMrr', thresholdKey: 'minLanguageMrr', kind: 'rate', direction: 'min', core: false, actual: (m) => m.mrr },
  { metric: 'languageZeroResultRate', thresholdKey: 'maxLanguageZeroResultRate', kind: 'rate', direction: 'max', core: false, actual: (m) => m.zeroResultRate },
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}
function isRateOrNull(v: unknown): v is number | null {
  return v === null ||
    (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1);
}

const METRIC_KEYS = [
  'queries', 'judgedQueries', 'precisionAt', 'recallAt', 'ndcgAt',
  'mrr', 'zeroResults', 'zeroResultRate', 'leakCount',
] as const;

/**
 * Snapshot one metrics block reading each field exactly once (a
 * flipping getter cannot validate clean and gate dirty, or hide a
 * leak between the consistency and hard-fail checks). Unknown keys,
 * extra/missing k entries and a zero-result rate that disagrees with
 * zeroResults/queries are invalid, never ignored or coerced.
 */
function snapshotMetrics(v: unknown, ks: number[]): SearchEvalMetrics | null {
  try {
    if (!isRecord(v)) return null;
    for (const key of Object.keys(v)) {
      if (!(METRIC_KEYS as readonly string[]).includes(key)) return null;
    }
    const queries = v.queries; const judgedQueries = v.judgedQueries;
    const zeroResults = v.zeroResults; const leakCount = v.leakCount;
    const mrr = v.mrr; const zeroResultRate = v.zeroResultRate;
    if (!isCount(queries) || !isCount(judgedQueries) ||
        !isCount(zeroResults) || !isCount(leakCount)) return null;
    if (judgedQueries > queries || zeroResults > queries) return null;
    const atKRecords = {} as Record<'precisionAt' | 'recallAt' | 'ndcgAt', Record<number, number | null>>;
    for (const field of ['precisionAt', 'recallAt', 'ndcgAt'] as const) {
      const rec = v[field];
      if (!isRecord(rec)) return null;
      const keys = Object.keys(rec);
      if (keys.length !== ks.length ||
          !ks.every((k) => Object.prototype.hasOwnProperty.call(rec, k))) return null;
      const copy: Record<number, number | null> = {};
      for (const k of ks) {
        const value = rec[k];
        // Every evaluated k must be present; ranking means are null
        // exactly when there are no judged queries (no denominator).
        if (!isRateOrNull(value)) return null;
        if ((value === null) !== (judgedQueries === 0)) return null;
        copy[k] = value;
      }
      atKRecords[field] = copy;
    }
    // Recall@k is non-decreasing in k; a decrease is a forged report.
    const sortedKs = [...ks].sort((a, b) => a - b);
    for (let i = 1; i < sortedKs.length; i += 1) {
      const prev = atKRecords.recallAt[sortedKs[i - 1]];
      const cur = atKRecords.recallAt[sortedKs[i]];
      if (prev !== null && cur !== null && cur < prev - 1e-9) return null;
    }
    if (!isRateOrNull(mrr) || (mrr === null) !== (judgedQueries === 0)) return null;
    if (!isRateOrNull(zeroResultRate) ||
        (zeroResultRate === null) !== (queries === 0)) return null;
    if (queries > 0 && zeroResultRate !== null &&
        Math.abs(zeroResultRate - zeroResults / queries) > 1e-9) return null;
    return {
      queries, judgedQueries, zeroResults, leakCount, mrr, zeroResultRate,
      precisionAt: atKRecords.precisionAt,
      recallAt: atKRecords.recallAt,
      ndcgAt: atKRecords.ndcgAt,
    };
  } catch {
    return null;
  }
}

interface SnapshotPerQuery {
  queryId: string;
  language: SearchEvalLanguage;
  returnedIds: string[];
  leakedIds: string[];
  duplicateHits: number;
  zeroResult: boolean;
  reciprocalRank: number | null;
}

const PER_QUERY_KEYS = [
  'queryId', 'language', 'returnedIds', 'duplicateHits',
  'leakedIds', 'zeroResult', 'reciprocalRank',
] as const;

function snapshotPerQuery(v: unknown): SnapshotPerQuery[] | null {
  try {
    if (!Array.isArray(v)) return null;
    const out: SnapshotPerQuery[] = [];
    const seenQueryIds = new Set<string>();
    for (let i = 0; i < v.length; i += 1) {
      const p = v[i] as unknown;
      if (!isRecord(p)) return null;
      for (const key of Object.keys(p)) {
        if (!(PER_QUERY_KEYS as readonly string[]).includes(key)) return null;
      }
      const queryId = p.queryId; const language = p.language;
      const returnedRaw = p.returnedIds; const leakedRaw = p.leakedIds;
      const duplicateHits = p.duplicateHits; const zeroResult = p.zeroResult;
      const reciprocalRank = p.reciprocalRank;
      if (typeof queryId !== 'string' || queryId.length === 0 ||
          seenQueryIds.has(queryId)) return null;
      seenQueryIds.add(queryId);
      if (!LANGUAGES.includes(language as SearchEvalLanguage)) return null;
      if (!Array.isArray(returnedRaw) || !Array.isArray(leakedRaw)) return null;
      const returnedIds: string[] = [];
      for (let r = 0; r < returnedRaw.length; r += 1) {
        const id = returnedRaw[r] as unknown;
        if (typeof id !== 'string' || id.length === 0) return null;
        returnedIds.push(id);
      }
      const leakedIds: string[] = [];
      for (let r = 0; r < leakedRaw.length; r += 1) {
        const id = leakedRaw[r] as unknown;
        if (typeof id !== 'string' || id.length === 0) return null;
        leakedIds.push(id);
      }
      // Returned ids are deduped by the harness and leaked ids are a
      // subset of them; anything else is internally inconsistent.
      if (new Set(returnedIds).size !== returnedIds.length) return null;
      if (new Set(leakedIds).size !== leakedIds.length) return null;
      if (!leakedIds.every((id) => returnedIds.includes(id))) return null;
      if (!isCount(duplicateHits) || typeof zeroResult !== 'boolean') return null;
      if (zeroResult !== (returnedIds.length === 0)) return null;
      if (!isRateOrNull(reciprocalRank)) return null;
      if (zeroResult && reciprocalRank !== null && reciprocalRank !== 0) return null;
      out.push({
        queryId, language: language as SearchEvalLanguage,
        returnedIds, leakedIds, duplicateHits, zeroResult, reciprocalRank,
      });
    }
    return out;
  } catch {
    return null;
  }
}

const THRESHOLD_KEYS = [
  'minQueries', 'minJudgedQueries', 'k', 'minPrecisionAtK', 'minRecallAtK',
  'minNdcgAtK', 'minMrr', 'maxZeroResultRate', 'maxLeakCount',
  'minQueriesPerLanguage', 'minJudgedQueriesPerLanguage',
  'minLanguagePrecisionAtK', 'minLanguageRecallAtK', 'minLanguageNdcgAtK',
  'minLanguageMrr', 'maxLanguageZeroResultRate',
] as const;

function validThreshold(spec: MetricSpec, v: unknown): v is number {
  if (spec.kind === 'rate') {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  }
  return isCount(v);
}

export function evaluateSearchEvaluationGate(
  report: unknown,
  thresholds?: Partial<SearchEvaluationGateThresholds> | null,
): SearchEvaluationGateResult {
  const checks: SearchGateCheck[] = [];
  const add = (check: SearchGateCheck) => { checks.push(check); };
  const fail = (
    metric: string, scope: SearchGateCheck['scope'], code: SearchGateCheckCode,
    actual: number | null = null, threshold: number | null = null,
  ) => add({ metric, scope, status: 'fail', code, actual, threshold });

  const finish = (thresholdsSource: SearchEvaluationGateResult['thresholdsSource']):
    SearchEvaluationGateResult => {
    const failureCodes = [...new Set(
      checks.filter((c) => c.status === 'fail').map((c) => c.code))];
    const passed = failureCodes.length === 0;
    return {
      decision: passed ? 'pass' : 'fail',
      passed,
      checks,
      failureCodes,
      thresholdsSource,
      synthetic: true,
      qualifiedBenchmark: false,
      launchGateClosed: false,
      commercialClaimAllowed: false,
      indexing: 'off',
      levelACount: 0,
      gate0: 'open',
      disclaimer: SEARCH_EVAL_DISCLAIMER,
    };
  };
  // Snapshot thresholds once: unknown keys are a bogus declaration
  // (a typo'd strict threshold must never be silently ignored), a
  // non-record thresholds value is invalid rather than "not set",
  // and flipping getters are judged on one consistent snapshot.
  const supplied: Record<string, unknown> = {};
  let thresholdsMalformed = false;
  let thresholdsUnknownKey = false;
  try {
    if (thresholds !== undefined && thresholds !== null) {
      if (!isRecord(thresholds)) {
        thresholdsMalformed = true;
      } else {
        for (const key of Object.keys(thresholds)) {
          if (!(THRESHOLD_KEYS as readonly string[]).includes(key)) {
            thresholdsUnknownKey = true;
          }
        }
        for (const key of THRESHOLD_KEYS) {
          supplied[key] = (thresholds as Record<string, unknown>)[key];
        }
      }
    }
  } catch {
    thresholdsMalformed = true;
  }
  const anyCoreSupplied = OVERALL_SPECS.some(
    (spec) => spec.core && supplied[spec.thresholdKey] !== undefined) ||
    supplied.k !== undefined;
  const earlySource = (): SearchEvaluationGateResult['thresholdsSource'] =>
    anyCoreSupplied || thresholdsMalformed || thresholdsUnknownKey
      ? 'owner-supplied' : 'not-set';

  // --- Report eligibility: only the labelled synthetic offline report. ---
  // Every claim field is read exactly once and must hold its exact
  // safe value: truthy strings ("true"/"yes"/1) for liveCorpus,
  // coverage, commercial or launch-gate claims are not eligible, and
  // gate0 must be exactly 'open' when declared.
  if (!isRecord(report)) {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }
  let synthetic: unknown; let qualified: unknown; let verified: unknown;
  let commercialClaim: unknown; let indexing: unknown; let levelACount: unknown;
  let liveCorpus: unknown; let coverageClaim: unknown;
  let commercialCoverage: unknown; let launchGateClosed: unknown; let gate0: unknown;
  let ksRaw: unknown; let overallRaw: unknown; let byLanguageRaw: unknown;
  let perQueryRaw: unknown; let frozenSetId: unknown;
  let frozenSetVersion: unknown; let reportPassed: unknown;
  try {
    synthetic = report.synthetic; qualified = report.qualifiedBenchmark;
    verified = report.verified; commercialClaim = report.commercialClaimAllowed;
    indexing = report.indexing; levelACount = report.levelACount;
    liveCorpus = report.liveCorpus; coverageClaim = report.coverageClaimAllowed;
    commercialCoverage = report.commercialCoverage;
    launchGateClosed = report.launchGateClosed; gate0 = report.gate0;
    ksRaw = report.ks; overallRaw = report.overall;
    byLanguageRaw = report.byLanguage; perQueryRaw = report.perQuery;
    frozenSetId = report.frozenSetId; frozenSetVersion = report.frozenSetVersion;
    reportPassed = report.passed;
  } catch {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }
  const absentOrFalse = (v: unknown) => v === undefined || v === false;
  if (synthetic !== true || qualified !== false || verified !== false ||
      commercialClaim !== false || indexing !== 'off' || levelACount !== 0 ||
      !absentOrFalse(liveCorpus) || !absentOrFalse(coverageClaim) ||
      !absentOrFalse(commercialCoverage) || !absentOrFalse(launchGateClosed) ||
      (gate0 !== undefined && gate0 !== 'open')) {
    fail('report', 'overall', 'report-not-eligible');
    return finish(earlySource());
  }

  // --- Structural validity and internal consistency (snapshotted). ---
  let ks: number[] | null = null;
  try {
    if (Array.isArray(ksRaw) && ksRaw.length > 0) {
      const copy: unknown[] = [];
      for (let i = 0; i < ksRaw.length; i += 1) copy.push(ksRaw[i]);
      if (copy.every((k) => Number.isSafeInteger(k) && (k as number) >= 1) &&
          new Set(copy).size === copy.length) {
        ks = copy as number[];
      }
    }
  } catch {
    ks = null;
  }
  const overall = ks ? snapshotMetrics(overallRaw, ks) : null;
  let langMetrics: Record<SearchEvalLanguage, SearchEvalMetrics> | null = null;
  if (ks && isRecord(byLanguageRaw)) {
    try {
      const keys = Object.keys(byLanguageRaw);
      if (keys.length === LANGUAGES.length &&
          LANGUAGES.every((l) => keys.includes(l))) {
        const en = snapshotMetrics(byLanguageRaw.en, ks);
        const pa = snapshotMetrics(byLanguageRaw.pa, ks);
        const hi = snapshotMetrics(byLanguageRaw.hi, ks);
        if (en && pa && hi) langMetrics = { en, pa, hi };
      }
    } catch {
      langMetrics = null;
    }
  }
  const perQuery = snapshotPerQuery(perQueryRaw);
  if (!ks || !overall || !langMetrics || !perQuery ||
      typeof frozenSetId !== 'string' || frozenSetId.length === 0 ||
      !Number.isSafeInteger(frozenSetVersion) ||
      (frozenSetVersion as number) < 1) {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }
  const sumLang = (pick: (m: SearchEvalMetrics) => number) =>
    LANGUAGES.reduce((n, l) => n + pick(langMetrics[l]), 0);
  const perQueryLeaks = perQuery.reduce((n, q) => n + q.leakedIds.length, 0);
  // Per-query evidence must agree with the aggregates it supposedly
  // produced: language counts, zero results, leaks, judged count
  // (non-null reciprocal rank) and the MRR mean itself.
  const langConsistent = LANGUAGES.every((l) => {
    const qs = perQuery.filter((q) => q.language === l);
    const judged = qs.filter((q) => q.reciprocalRank !== null);
    const m = langMetrics[l];
    return qs.length === m.queries &&
      qs.filter((q) => q.zeroResult).length === m.zeroResults &&
      qs.reduce((n, q) => n + q.leakedIds.length, 0) === m.leakCount &&
      judged.length === m.judgedQueries &&
      (m.judgedQueries === 0 ||
        (m.mrr !== null &&
          Math.abs(m.mrr -
            judged.reduce((n, q) => n + (q.reciprocalRank ?? 0), 0) /
              m.judgedQueries) <= 1e-9));
  });
  const overallJudged = perQuery.filter((q) => q.reciprocalRank !== null);
  const overallMrrConsistent = overall.judgedQueries === 0 ||
    (overall.mrr !== null &&
      Math.abs(overall.mrr -
        overallJudged.reduce((n, q) => n + (q.reciprocalRank ?? 0), 0) /
          overall.judgedQueries) <= 1e-9);
  if (sumLang((m) => m.queries) !== overall.queries ||
      sumLang((m) => m.judgedQueries) !== overall.judgedQueries ||
      sumLang((m) => m.zeroResults) !== overall.zeroResults ||
      sumLang((m) => m.leakCount) !== overall.leakCount ||
      perQuery.length !== overall.queries ||
      perQueryLeaks !== overall.leakCount ||
      overallJudged.length !== overall.judgedQueries ||
      !overallMrrConsistent || !langConsistent ||
      reportPassed !== (overall.leakCount === 0)) {
    // Recorded as a failing check and gating continues on the
    // snapshotted aggregates, so per-metric reasons are still
    // reported; the decision can never pass on an inconsistent report.
    fail('report', 'overall', 'report-invalid');
  }

  // --- Thresholds: owner-supplied or fail; never invented defaults. ---
  const thresholdsSource = earlySource();
  if (thresholdsMalformed || thresholdsUnknownKey) {
    fail('thresholds', 'overall', 'threshold-invalid');
  }

  if (overall.queries === 0) fail('queries', 'overall', 'empty-report', 0);

  // Hard invariant, independent of any threshold value.
  if (overall.leakCount > 0) {
    fail('leakCount', 'overall', 'level-d-quarantine-leak', overall.leakCount, 0);
  }

  // Owner-chosen k: core, no default depth is assumed.
  let k: number | null = null;
  if (supplied.k === undefined) {
    fail('k', 'overall', 'thresholds-not-set');
  } else if (!Number.isSafeInteger(supplied.k) || (supplied.k as number) < 1) {
    fail('k', 'overall', 'threshold-invalid');
  } else {
    k = supplied.k as number;
    add({ metric: 'k', scope: 'overall', status: 'pass', code: 'pass',
      actual: k, threshold: k });
  }

  const runSpec = (spec: MetricSpec, metrics: SearchEvalMetrics,
    scope: SearchGateCheck['scope']) => {
    const raw = supplied[spec.thresholdKey];
    if (raw === undefined) {
      if (spec.core) fail(spec.metric, scope, 'thresholds-not-set', spec.actual(metrics, k));
      return;
    }
    if (!validThreshold(spec, raw)) {
      fail(spec.metric, scope, 'threshold-invalid', spec.actual(metrics, k));
      return;
    }
    const actual = spec.actual(metrics, k);
    if (actual === null) {
      fail(spec.metric, scope, 'metric-unavailable', null, raw);
      return;
    }
    const ok = spec.direction === 'min' ? actual >= raw : actual <= raw;
    if (ok) {
      add({ metric: spec.metric, scope, status: 'pass', code: 'pass', actual, threshold: raw });
    } else {
      fail(spec.metric, scope,
        spec.direction === 'min' ? 'metric-below-threshold' : 'metric-above-threshold',
        actual, raw);
    }
  };

  for (const spec of OVERALL_SPECS) runSpec(spec, overall, 'overall');
  for (const spec of LANGUAGE_SPECS) {
    if (supplied[spec.thresholdKey] === undefined) continue;
    for (const language of LANGUAGES) runSpec(spec, langMetrics[language], language);
  }

  return finish(thresholdsSource);
}

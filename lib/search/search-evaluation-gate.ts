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

function isMetrics(v: unknown, ks: number[]): v is SearchEvalMetrics {
  if (!isRecord(v)) return false;
  if (!isCount(v.queries) || !isCount(v.judgedQueries) ||
      !isCount(v.zeroResults) || !isCount(v.leakCount)) return false;
  if (v.judgedQueries > v.queries || v.zeroResults > v.queries) return false;
  for (const field of ['precisionAt', 'recallAt', 'ndcgAt'] as const) {
    const rec = v[field];
    if (!isRecord(rec)) return false;
    // Every evaluated k must be present; ranking means are null
    // exactly when there are no judged queries (no denominator).
    for (const k of ks) {
      if (!isRateOrNull(rec[k])) return false;
      if ((rec[k] === null) !== (v.judgedQueries === 0)) return false;
    }
  }
  if (!isRateOrNull(v.mrr) || (v.mrr === null) !== (v.judgedQueries === 0)) {
    return false;
  }
  if (!isRateOrNull(v.zeroResultRate) ||
      (v.zeroResultRate === null) !== (v.queries === 0)) return false;
  return true;
}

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
  const earlySource = (): SearchEvaluationGateResult['thresholdsSource'] =>
    isRecord(thresholds) && Object.keys(thresholds).length > 0
      ? 'owner-supplied' : 'not-set';

  // --- Report eligibility: only the labelled synthetic offline report. ---
  if (!isRecord(report)) {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }
  if (report.synthetic !== true || report.qualifiedBenchmark !== false ||
      report.verified !== false || report.commercialClaimAllowed !== false ||
      report.indexing !== 'off' || report.levelACount !== 0 ||
      report.liveCorpus === true || report.coverageClaimAllowed === true ||
      report.commercialCoverage === true ||
      report.launchGateClosed === true || report.gate0 === 'closed') {
    fail('report', 'overall', 'report-not-eligible');
    return finish(earlySource());
  }

  // --- Structural validity and internal consistency. ---
  const ks = report.ks;
  const ksValid = Array.isArray(ks) && ks.length > 0 &&
    ks.every((k) => Number.isSafeInteger(k) && (k as number) >= 1) &&
    new Set(ks).size === ks.length;
  const byLanguage = report.byLanguage;
  const perQuery = report.perQuery;
  const sumLang = (pick: (m: SearchEvalMetrics) => number) =>
    LANGUAGES.reduce(
      (n, l) => n + pick((byLanguage as Record<string, SearchEvalMetrics>)[l]), 0);
  const perQueryValid = Array.isArray(perQuery) && perQuery.every((p) =>
    isRecord(p) && typeof p.queryId === 'string' && p.queryId.length > 0 &&
    LANGUAGES.includes(p.language as SearchEvalLanguage) &&
    Array.isArray(p.returnedIds) && Array.isArray(p.leakedIds) &&
    p.leakedIds.every((id) => typeof id === 'string') &&
    isCount(p.duplicateHits) && typeof p.zeroResult === 'boolean' &&
    isRateOrNull(p.reciprocalRank));
  if (!ksValid || !isMetrics(report.overall, ks as number[]) ||
      !isRecord(byLanguage) ||
      !LANGUAGES.every((l) => isMetrics(byLanguage[l], ks as number[])) ||
      !perQueryValid ||
      typeof report.frozenSetId !== 'string' || report.frozenSetId.length === 0 ||
      !Number.isSafeInteger(report.frozenSetVersion) ||
      (report.frozenSetVersion as number) < 1) {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }
  const overall = report.overall;
  const langMetrics = byLanguage as Record<SearchEvalLanguage, SearchEvalMetrics>;
  const perQueryLeaks = (perQuery as { leakedIds: string[] }[])
    .reduce((n, p) => n + p.leakedIds.length, 0);
  if (sumLang((m) => m.queries) !== overall.queries ||
      sumLang((m) => m.judgedQueries) !== overall.judgedQueries ||
      sumLang((m) => m.zeroResults) !== overall.zeroResults ||
      sumLang((m) => m.leakCount) !== overall.leakCount ||
      (perQuery as unknown[]).length !== overall.queries ||
      perQueryLeaks !== overall.leakCount ||
      report.passed !== (overall.leakCount === 0)) {
    fail('report', 'overall', 'report-invalid');
    return finish(earlySource());
  }

  // --- Thresholds: owner-supplied or fail; never invented defaults. ---
  const supplied: Record<string, unknown> = isRecord(thresholds) ? thresholds : {};
  const anyCoreSupplied = OVERALL_SPECS.some(
    (s) => s.core && supplied[s.thresholdKey] !== undefined) ||
    supplied.k !== undefined;
  const thresholdsSource = anyCoreSupplied ? 'owner-supplied' : 'not-set';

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

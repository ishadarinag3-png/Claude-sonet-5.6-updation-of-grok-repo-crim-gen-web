import { RAG_EVAL_DISCLAIMER, type RagEvalMetrics } from './rag-evaluation';
import type { RagLanguage } from './rag-grounding';

/**
 * RAG evaluation release gate over the offline synthetic evaluation
 * (lib/rag-evaluation.ts) — infrastructure only, fail-closed.
 *
 * The gate compares a synthetic evaluation report against thresholds
 * supplied by the owner. It ships NO default threshold values: absent
 * or partial core thresholds fail as `thresholds-not-set`, because
 * choosing pass marks is an owner / qualified-benchmark decision that
 * has not been made. Inventing defaults here would manufacture a
 * quality bar nobody approved.
 *
 * A pass means only "this synthetic fixture run met the owner-set
 * thresholds". It can never produce a qualified-benchmark or
 * launch-gate-closed claim: `qualifiedBenchmark` and
 * `launchGateClosed` are always false, Gate 0 stays open, Level A
 * stays 0, provider stays OFF, and no external call is made. A report
 * claiming otherwise (qualified, provider on, non-synthetic, Level A
 * above 0, commercial claim allowed) is rejected as not eligible —
 * this gate cannot validate such claims.
 *
 * Hard invariants no threshold can waive: any presented quarantine
 * leak fails, and any quarantine attempt that was not refused fails.
 * A gated metric that is null (no denominator, no evidence) fails as
 * `metric-unavailable` rather than passing vacuously. An empty /
 * zero-sample report fails. Malformed or internally inconsistent
 * reports (statuses or per-language cases not summing to the total)
 * fail as `report-invalid`.
 *
 * Deterministic: no clock, no randomness, no I/O, inputs not mutated.
 */

export interface RagEvaluationGateThresholds {
  /** Core: minimum evaluated cases. */
  minCases: number;
  /** Core: minimum presented-citation precision, 0..1. */
  minCitationPrecision: number;
  /** Core: minimum presented-citation recall, 0..1. */
  minCitationRecall: number;
  /** Core: minimum correct-abstention rate, 0..1. */
  minAbstentionCorrectRate: number;
  /** Core: maximum fabricated (unresolvable) citations produced. */
  maxFabricatedCitations: number;
  /** Core: maximum presented quarantine leaks (any leak also hard-fails). */
  maxPresentedQuarantineLeaks: number;
  /** Optional: minimum citation F1, 0..1. */
  minCitationF1?: number;
  /** Optional: maximum missed abstentions (answered when gold was abstain). */
  maxMissedAbstentions?: number;
  /** Optional: maximum over-abstentions (abstained when gold was answer). */
  maxOverAbstentions?: number;
  /** Optional retrieval floors, 0..1. */
  minRetrievalPrecisionAt3?: number;
  minRetrievalRecallAt3?: number;
  /** Optional: minimum cases in EACH of en/pa/hi (language evidence). */
  minCasesPerLanguage?: number;
  /** Optional: per-language citation-precision floor, 0..1. */
  minLanguageCitationPrecision?: number;
  /** Optional: per-language abstention-correct-rate floor, 0..1. */
  minLanguageAbstentionCorrectRate?: number;
}

export type RagGateCheckCode =
  | 'pass'
  | 'thresholds-not-set'
  | 'threshold-invalid'
  | 'empty-report'
  | 'report-invalid'
  | 'report-not-eligible'
  | 'metric-below-threshold'
  | 'metric-above-threshold'
  | 'metric-unavailable'
  | 'presented-quarantine-leak'
  | 'quarantine-attempt-not-refused';

export interface RagGateCheck {
  metric: string;
  scope: 'overall' | RagLanguage;
  status: 'pass' | 'fail';
  code: RagGateCheckCode;
  actual: number | null;
  threshold: number | null;
}

export interface RagEvaluationGateResult {
  decision: 'pass' | 'fail';
  passed: boolean;
  checks: RagGateCheck[];
  failureCodes: RagGateCheckCode[];
  thresholdsSource: 'owner-supplied' | 'not-set';
  synthetic: true;
  /** Always false: a synthetic run is never a qualified benchmark. */
  qualifiedBenchmark: false;
  /** Always false: this gate cannot close any launch gate. */
  launchGateClosed: false;
  commercialClaimAllowed: false;
  provider: 'off';
  levelACount: 0;
  gate0: 'open';
  disclaimer: typeof RAG_EVAL_DISCLAIMER;
}

const LANGUAGES: RagLanguage[] = ['en', 'pa', 'hi'];

interface MetricSpec {
  metric: string;
  thresholdKey: keyof RagEvaluationGateThresholds;
  kind: 'rate' | 'count';
  direction: 'min' | 'max';
  core: boolean;
  actual: (m: RagEvalMetrics) => number | null;
}

const OVERALL_SPECS: MetricSpec[] = [
  { metric: 'cases', thresholdKey: 'minCases', kind: 'count', direction: 'min', core: true, actual: (m) => m.cases },
  { metric: 'citationPrecision', thresholdKey: 'minCitationPrecision', kind: 'rate', direction: 'min', core: true, actual: (m) => m.citations.precision },
  { metric: 'citationRecall', thresholdKey: 'minCitationRecall', kind: 'rate', direction: 'min', core: true, actual: (m) => m.citations.recall },
  { metric: 'abstentionCorrectRate', thresholdKey: 'minAbstentionCorrectRate', kind: 'rate', direction: 'min', core: true, actual: (m) => m.abstention.correctRate },
  { metric: 'fabricatedCitations', thresholdKey: 'maxFabricatedCitations', kind: 'count', direction: 'max', core: true, actual: (m) => m.citations.fabricated },
  { metric: 'presentedQuarantineLeaks', thresholdKey: 'maxPresentedQuarantineLeaks', kind: 'count', direction: 'max', core: true, actual: (m) => m.quarantine.presentedLeaks },
  { metric: 'citationF1', thresholdKey: 'minCitationF1', kind: 'rate', direction: 'min', core: false, actual: (m) => m.citations.f1 },
  { metric: 'missedAbstentions', thresholdKey: 'maxMissedAbstentions', kind: 'count', direction: 'max', core: false, actual: (m) => m.abstention.missed },
  { metric: 'overAbstentions', thresholdKey: 'maxOverAbstentions', kind: 'count', direction: 'max', core: false, actual: (m) => m.abstention.over },
  { metric: 'retrievalPrecisionAt3', thresholdKey: 'minRetrievalPrecisionAt3', kind: 'rate', direction: 'min', core: false, actual: (m) => m.retrieval.precisionAt3 },
  { metric: 'retrievalRecallAt3', thresholdKey: 'minRetrievalRecallAt3', kind: 'rate', direction: 'min', core: false, actual: (m) => m.retrieval.recallAt3 },
];

const LANGUAGE_SPECS: MetricSpec[] = [
  { metric: 'casesPerLanguage', thresholdKey: 'minCasesPerLanguage', kind: 'count', direction: 'min', core: false, actual: (m) => m.cases },
  { metric: 'languageCitationPrecision', thresholdKey: 'minLanguageCitationPrecision', kind: 'rate', direction: 'min', core: false, actual: (m) => m.citations.precision },
  { metric: 'languageAbstentionCorrectRate', thresholdKey: 'minLanguageAbstentionCorrectRate', kind: 'rate', direction: 'min', core: false, actual: (m) => m.abstention.correctRate },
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

function isMetrics(v: unknown): v is RagEvalMetrics {
  if (!isRecord(v) || !isCount(v.cases)) return false;
  const s = v.statuses; const c = v.citations;
  const a = v.abstention; const q = v.quarantine; const r = v.retrieval;
  if (!isRecord(s) || !isCount(s.verified) || !isCount(s.abstain) || !isCount(s.refused)) return false;
  if (s.verified + s.abstain + s.refused !== v.cases) return false;
  if (!isRecord(c) || !isCount(c.gold) || !isCount(c.produced) ||
      !isCount(c.correct) || !isCount(c.fabricated) ||
      !isRateOrNull(c.precision) || !isRateOrNull(c.recall) || !isRateOrNull(c.f1)) return false;
  if (!isRecord(a) || !isCount(a.correct) || !isCount(a.missed) ||
      !isCount(a.over) || !isRateOrNull(a.correctRate)) return false;
  if (!isRecord(q) || !isCount(q.attempts) || !isCount(q.refused) ||
      !isCount(q.presentedLeaks)) return false;
  if (!isRecord(r) || !isRateOrNull(r.precisionAt1) || !isRateOrNull(r.precisionAt3) ||
      !isRateOrNull(r.precisionAt5) || !isRateOrNull(r.recallAt1) ||
      !isRateOrNull(r.recallAt3) || !isRateOrNull(r.recallAt5)) return false;
  return true;
}

function validThreshold(spec: MetricSpec, v: unknown): v is number {
  if (spec.kind === 'rate') {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  }
  return isCount(v);
}

export function evaluateRagEvaluationGate(
  report: unknown,
  thresholds?: Partial<RagEvaluationGateThresholds> | null,
): RagEvaluationGateResult {
  const checks: RagGateCheck[] = [];
  const add = (check: RagGateCheck) => { checks.push(check); };
  const fail = (
    metric: string, scope: RagGateCheck['scope'], code: RagGateCheckCode,
    actual: number | null = null, threshold: number | null = null,
  ) => add({ metric, scope, status: 'fail', code, actual, threshold });

  const finish = (thresholdsSource: RagEvaluationGateResult['thresholdsSource']):
    RagEvaluationGateResult => {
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
      provider: 'off',
      levelACount: 0,
      gate0: 'open',
      disclaimer: RAG_EVAL_DISCLAIMER,
    };
  };

  // --- Report eligibility: only the labelled synthetic offline report. ---
  if (!isRecord(report)) {
    fail('report', 'overall', 'report-invalid');
    return finish(isRecord(thresholds) ? 'owner-supplied' : 'not-set');
  }
  if (report.synthetic !== true || report.qualifiedBenchmark !== false ||
      report.verified !== false || report.commercialClaimAllowed !== false ||
      report.provider !== 'off' || report.levelACount !== 0) {
    fail('report', 'overall', 'report-not-eligible');
    return finish(isRecord(thresholds) ? 'owner-supplied' : 'not-set');
  }
  const byLanguage = report.byLanguage;
  if (!isMetrics(report.overall) || !isRecord(byLanguage) ||
      !LANGUAGES.every((l) => isMetrics(byLanguage[l])) ||
      LANGUAGES.reduce((n, l) => n + (byLanguage[l] as RagEvalMetrics).cases, 0) !==
        report.overall.cases ||
      !Array.isArray(report.perCase) ||
      report.perCase.length !== report.overall.cases) {
    fail('report', 'overall', 'report-invalid');
    return finish(isRecord(thresholds) ? 'owner-supplied' : 'not-set');
  }
  const overall = report.overall;
  const langMetrics = byLanguage as Record<RagLanguage, RagEvalMetrics>;

  // --- Thresholds: owner-supplied or fail; never invented defaults. ---
  const supplied = isRecord(thresholds) ? thresholds : {};
  const anyCoreSupplied = OVERALL_SPECS.some(
    (s) => s.core && supplied[s.thresholdKey] !== undefined);
  const thresholdsSource = anyCoreSupplied ? 'owner-supplied' : 'not-set';

  if (overall.cases === 0) fail('cases', 'overall', 'empty-report', 0);

  // Hard invariants, independent of any threshold value.
  if (overall.quarantine.presentedLeaks > 0) {
    fail('presentedQuarantineLeaks', 'overall', 'presented-quarantine-leak',
      overall.quarantine.presentedLeaks, 0);
  }
  if (overall.quarantine.refused < overall.quarantine.attempts) {
    fail('quarantineAttemptsRefused', 'overall', 'quarantine-attempt-not-refused',
      overall.quarantine.refused, overall.quarantine.attempts);
  }

  const runSpec = (spec: MetricSpec, metrics: RagEvalMetrics,
    scope: RagGateCheck['scope']) => {
    const raw = supplied[spec.thresholdKey];
    if (raw === undefined) {
      if (spec.core) fail(spec.metric, scope, 'thresholds-not-set', spec.actual(metrics));
      return;
    }
    if (!validThreshold(spec, raw)) {
      fail(spec.metric, scope, 'threshold-invalid', spec.actual(metrics));
      return;
    }
    const actual = spec.actual(metrics);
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

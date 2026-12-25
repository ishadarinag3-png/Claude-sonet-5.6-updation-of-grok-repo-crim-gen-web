import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  runSearchEvaluation,
  type SearchEvalFrozenSet,
  type SearchEvaluationResult,
} from '../../lib/search/search-evaluation';
import {
  evaluateSearchEvaluationGate,
  type SearchEvaluationGateThresholds,
} from '../../lib/search/search-evaluation-gate';

// Synthetic fixtures only. Threshold numbers below are test fixtures
// supplied as if by the owner; the gate itself must ship NO defaults.
const FROZEN: SearchEvalFrozenSet = {
  id: 'synthetic-gate-frozen',
  version: 1,
  queries: [
    { id: 'en-1', language: 'en', query: 'synthetic en one',
      relevant: [{ id: 'a', grade: 3 }, { id: 'b', grade: 1 }] },
    { id: 'pa-1', language: 'pa', query: 'synthetic pa one',
      relevant: [{ id: 'c', grade: 2 }] },
    { id: 'hi-1', language: 'hi', query: 'synthetic hi one',
      relevant: [{ id: 'd', grade: 1 }] },
  ],
};
const SEARCH = ({ id }: { id: string }) =>
  id === 'en-1' ? [{ id: 'a' }, { id: 'b' }]
    : id === 'pa-1' ? [{ id: 'c' }] : [{ id: 'd' }];

async function report(): Promise<SearchEvaluationResult> {
  return runSearchEvaluation(FROZEN, SEARCH, { ks: [1, 3] });
}
// Fixture thresholds (owner-supplied in a real run; never defaults).
// Report: P@3 = (2/3+1/3+1/3)/3 = 4/9, R@3 = 1, MRR = 1, nDCG@3 = 1.
const THRESHOLDS: SearchEvaluationGateThresholds = {
  minQueries: 3,
  minJudgedQueries: 3,
  k: 3,
  minPrecisionAtK: 0.4,
  minRecallAtK: 0.9,
  minNdcgAtK: 0.9,
  minMrr: 0.9,
  maxZeroResultRate: 0,
  maxLeakCount: 0,
};
const clone = (r: SearchEvaluationResult) =>
  JSON.parse(JSON.stringify(r)) as Record<string, any>;

describe('evaluateSearchEvaluationGate', () => {
  it('passes a synthetic report meeting owner thresholds, never as qualified', async () => {
    const g = evaluateSearchEvaluationGate(await report(), THRESHOLDS);
    assert.equal(g.decision, 'pass');
    assert.equal(g.passed, true);
    assert.deepEqual(g.failureCodes, []);
    assert.ok(g.checks.length >= 9);
    assert.ok(g.checks.every((c) => c.status === 'pass'));
    assert.equal(g.thresholdsSource, 'owner-supplied');
    // A synthetic pass can never close a launch gate or qualify.
    assert.equal(g.synthetic, true);
    assert.equal(g.qualifiedBenchmark, false);
    assert.equal(g.launchGateClosed, false);
    assert.equal(g.commercialClaimAllowed, false);
    assert.equal(g.indexing, 'off');
    assert.equal(g.levelACount, 0);
    assert.equal(g.gate0, 'open');
    assert.match(g.disclaimer, /NOT a qualified benchmark/);
  });

  it('fails closed as thresholds-not-set when absent (no invented defaults)', async () => {
    const r = await report();
    for (const t of [undefined, null, {}]) {
      const g = evaluateSearchEvaluationGate(r, t);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('thresholds-not-set'), JSON.stringify(t));
      assert.equal(g.thresholdsSource, 'not-set');
      assert.equal(g.qualifiedBenchmark, false);
      assert.equal(g.launchGateClosed, false);
      assert.equal(g.indexing, 'off');
      assert.equal(g.levelACount, 0);
      assert.equal(g.gate0, 'open');
    }
  });

  it('fails when any core threshold is missing from a partial set', async () => {
    const r = await report();
    for (const key of Object.keys(THRESHOLDS) as (keyof typeof THRESHOLDS)[]) {
      const partial: Record<string, unknown> = { ...THRESHOLDS };
      delete partial[key];
      const g = evaluateSearchEvaluationGate(r, partial);
      assert.equal(g.decision, 'fail', key);
      assert.ok(g.failureCodes.includes('thresholds-not-set'), key);
    }
  });

  it('fails on invalid threshold values instead of guessing', async () => {
    const r = await report();
    for (const bad of [
      { ...THRESHOLDS, minPrecisionAtK: 1.5 },
      { ...THRESHOLDS, minMrr: -0.1 },
      { ...THRESHOLDS, minQueries: -1 },
      { ...THRESHOLDS, maxLeakCount: 0.5 },
      { ...THRESHOLDS, k: 0 },
      { ...THRESHOLDS, k: 2.5 },
      { ...THRESHOLDS, maxZeroResultRate: Number.NaN },
      { ...THRESHOLDS, minRecallAtK: 'high' },
    ]) {
      const g = evaluateSearchEvaluationGate(r, bad as any);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('threshold-invalid'), JSON.stringify(bad));
    }
  });

  it('fails an empty / zero-query report even with thresholds set', async () => {
    const r = clone(await report());
    const emptyMetrics = {
      queries: 0, judgedQueries: 0,
      precisionAt: { 1: null, 3: null }, recallAt: { 1: null, 3: null },
      ndcgAt: { 1: null, 3: null }, mrr: null,
      zeroResults: 0, zeroResultRate: null, leakCount: 0,
    };
    r.overall = emptyMetrics;
    r.byLanguage = { en: emptyMetrics, pa: emptyMetrics, hi: emptyMetrics };
    r.perQuery = [];
    r.passed = true;
    const g = evaluateSearchEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('empty-report'));
  });

  it('reports per-metric reasons when metrics miss thresholds', async () => {
    const r = clone(await report());
    r.overall.precisionAt[3] = 0.1;
    r.overall.mrr = 0.2;
    r.overall.zeroResults = 1;
    r.overall.zeroResultRate = 1 / 3;
    r.byLanguage.en.zeroResults = 1;
    r.byLanguage.en.zeroResultRate = 1;
    const g = evaluateSearchEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    const byMetric = new Map(g.checks.map((c) => [c.metric, c]));
    assert.equal(byMetric.get('precisionAtK')?.code, 'metric-below-threshold');
    assert.equal(byMetric.get('precisionAtK')?.actual, 0.1);
    assert.equal(byMetric.get('precisionAtK')?.threshold, 0.4);
    assert.equal(byMetric.get('mrr')?.code, 'metric-below-threshold');
    assert.equal(byMetric.get('zeroResultRate')?.code, 'metric-above-threshold');
    assert.equal(byMetric.get('recallAtK')?.status, 'pass');
  });

  it('fails when a gated metric is null (no evidence, no vacuous pass)', async () => {
    const noJudged = await runSearchEvaluation(
      { id: 'synthetic-nojudged', version: 1, queries: [
        { id: 'en-x', language: 'en', query: 'synthetic expect none', relevant: [] },
      ] },
      () => [{ id: 'a' }],
      { ks: [1, 3] },
    );
    assert.equal(noJudged.overall.mrr, null);
    const g = evaluateSearchEvaluationGate(noJudged, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.checks.some(
      (c) => c.metric === 'mrr' && c.code === 'metric-unavailable'));
    assert.ok(g.checks.some(
      (c) => c.metric === 'precisionAtK' && c.code === 'metric-unavailable'));
  });

  it('fails as metric-unavailable when owner k was not evaluated', async () => {
    const g = evaluateSearchEvaluationGate(await report(), { ...THRESHOLDS, k: 5 });
    assert.equal(g.decision, 'fail');
    assert.ok(g.checks.some(
      (c) => c.metric === 'precisionAtK' && c.code === 'metric-unavailable'));
    assert.ok(g.checks.some(
      (c) => c.metric === 'ndcgAtK' && c.code === 'metric-unavailable'));
  });

  it('hard-fails any Level D/quarantine leak regardless of owner threshold', async () => {
    const leaky = await runSearchEvaluation(FROZEN, ({ id }) =>
      id === 'en-1'
        ? [{ id: 'a' }, { id: 'syn-d', authenticationLevel: 'D' as const }]
        : SEARCH({ id }), { ks: [1, 3] });
    assert.equal(leaky.overall.leakCount, 1);
    assert.equal(leaky.passed, false);
    const g = evaluateSearchEvaluationGate(leaky, { ...THRESHOLDS, maxLeakCount: 5 });
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('level-d-quarantine-leak'));
  });

  it('rejects a report claiming qualified/live-corpus/commercial status', async () => {
    const r0 = await report();
    for (const mutate of [
      (r: any) => { r.qualifiedBenchmark = true; },
      (r: any) => { r.indexing = 'on'; },
      (r: any) => { r.synthetic = false; },
      (r: any) => { r.verified = true; },
      (r: any) => { r.commercialClaimAllowed = true; },
      (r: any) => { r.levelACount = 4; },
      (r: any) => { r.liveCorpus = true; },
      (r: any) => { r.coverageClaimAllowed = true; },
      (r: any) => { r.launchGateClosed = true; },
      (r: any) => { r.gate0 = 'closed'; },
    ]) {
      const r = clone(r0);
      mutate(r);
      const g = evaluateSearchEvaluationGate(r, THRESHOLDS);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('report-not-eligible'));
      assert.equal(g.qualifiedBenchmark, false);
      assert.equal(g.launchGateClosed, false);
      assert.equal(g.gate0, 'open');
    }
  });

  it('rejects malformed or internally inconsistent reports', async () => {
    for (const bad of [null, undefined, 'report', 42, {}, { overall: {} }]) {
      const g = evaluateSearchEvaluationGate(bad, THRESHOLDS);
      assert.equal(g.decision, 'fail');
      assert.ok(
        g.failureCodes.includes('report-invalid') ||
        g.failureCodes.includes('report-not-eligible'));
    }
    const r0 = await report();
    const mutations: ((r: any) => void)[] = [
      (r) => { r.byLanguage.en.queries = 99; }, // language sums break
      (r) => { r.perQuery = []; }, // per-query length breaks
      (r) => { r.overall.leakCount = 2; }, // leak sums / passed break
      (r) => { r.passed = false; }, // passed inconsistent with 0 leaks
      (r) => { r.overall.mrr = 1.5; }, // rate out of range
      (r) => { r.overall.precisionAt = { 1: 0.5 }; }, // missing k entry
      (r) => { r.ks = []; },
      (r) => { r.overall.judgedQueries = 99; },
    ];
    for (const mutate of mutations) {
      const r = clone(r0);
      mutate(r);
      const g = evaluateSearchEvaluationGate(r, THRESHOLDS);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('report-invalid'), JSON.stringify(r.overall));
    }
  });

  it('applies optional per-language thresholds when supplied', async () => {
    const r = await report();
    const ok = evaluateSearchEvaluationGate(r, {
      ...THRESHOLDS, minQueriesPerLanguage: 1, minLanguageRecallAtK: 0.9,
      minLanguageMrr: 0.9, maxLanguageZeroResultRate: 0,
    });
    assert.equal(ok.decision, 'pass');
    const tooMany = evaluateSearchEvaluationGate(r, {
      ...THRESHOLDS, minQueriesPerLanguage: 2,
    });
    assert.equal(tooMany.decision, 'fail');
    assert.ok(tooMany.checks.some(
      (c) => c.metric === 'queriesPerLanguage' && c.scope === 'pa' &&
        c.code === 'metric-below-threshold'));
    const badOptional = evaluateSearchEvaluationGate(r, {
      ...THRESHOLDS, minLanguageMrr: 2,
    });
    assert.equal(badOptional.decision, 'fail');
    assert.ok(badOptional.failureCodes.includes('threshold-invalid'));
  });

  it('is deterministic and does not mutate its inputs', async () => {
    const r = await report();
    const t = { ...THRESHOLDS };
    const before = JSON.stringify([r, t]);
    const a = evaluateSearchEvaluationGate(r, t);
    const b = evaluateSearchEvaluationGate(r, t);
    assert.deepEqual(a, b);
    assert.equal(JSON.stringify([r, t]), before);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  runRagEvaluation,
  type RagEvalCase,
  type RagEvaluationResult,
} from '../../lib/rag-evaluation';
import {
  evaluateRagEvaluationGate,
  type RagEvaluationGateThresholds,
} from '../../lib/rag-evaluation-gate';

// Synthetic fixtures only. Threshold numbers below are test fixtures
// supplied as if by the owner; the gate itself must ship NO defaults.
function chunk(id: string) {
  const text = `Synthetic passage ${id} records a narrow procedural point.`;
  return {
    chunkId: id, judgmentId: `syn-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`, paragraph: 3, page: 2,
    language: 'en' as const, text, canonicalText: text,
    charStart: 0, charEnd: [...text].length,
    authenticationLevel: 'B' as const, quarantined: false,
    treatment: 'unverified', treatmentEvidenceCount: 0,
  };
}
function report(): RagEvaluationResult {
  const cases: RagEvalCase[] = [
    {
      id: 'answer-1', language: 'en', expectedBehaviour: 'answer',
      goldChunkIds: ['a'], retrievedChunkIds: ['a'], chunks: [chunk('a')],
      answerText: 'A narrow point. [[cite:a]]',
      citations: [{
        chunkId: 'a', judgmentId: 'syn-judgment-a', paragraph: 3, page: 2,
        citation: '[Synthetic Citation a]',
      }],
    },
    {
      id: 'abstain-1', language: 'en', expectedBehaviour: 'abstain',
      goldChunkIds: [], retrievedChunkIds: [], chunks: [],
      answerText: '', citations: [],
    },
  ];
  return runRagEvaluation(cases);
}
// Fixture thresholds (owner-supplied in a real run; never defaults).
const THRESHOLDS: RagEvaluationGateThresholds = {
  minCases: 2,
  minCitationPrecision: 0.9,
  minCitationRecall: 0.9,
  minAbstentionCorrectRate: 0.9,
  maxFabricatedCitations: 0,
  maxPresentedQuarantineLeaks: 0,
};
const clone = (r: RagEvaluationResult) =>
  JSON.parse(JSON.stringify(r)) as Record<string, any>;

describe('evaluateRagEvaluationGate', () => {
  it('passes a synthetic report meeting owner-supplied thresholds, never as qualified', () => {
    const g = evaluateRagEvaluationGate(report(), THRESHOLDS);
    assert.equal(g.decision, 'pass');
    assert.equal(g.passed, true);
    assert.deepEqual(g.failureCodes, []);
    assert.ok(g.checks.length >= 6);
    assert.ok(g.checks.every((c) => c.status === 'pass'));
    // A synthetic pass can never close a launch gate or qualify.
    assert.equal(g.synthetic, true);
    assert.equal(g.qualifiedBenchmark, false);
    assert.equal(g.launchGateClosed, false);
    assert.equal(g.commercialClaimAllowed, false);
    assert.equal(g.provider, 'off');
    assert.equal(g.levelACount, 0);
    assert.equal(g.gate0, 'open');
    assert.match(g.disclaimer, /synthetic/i);
    assert.match(g.disclaimer, /NOT a qualified benchmark/);
  });

  it('fails closed as thresholds-not-set when thresholds are absent (no invented defaults)', () => {
    for (const t of [undefined, null, {}]) {
      const g = evaluateRagEvaluationGate(report(), t);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('thresholds-not-set'), JSON.stringify(t));
      assert.equal(g.thresholdsSource, 'not-set');
      assert.equal(g.qualifiedBenchmark, false);
      assert.equal(g.launchGateClosed, false);
    }
  });

  it('fails when a core threshold is missing from a partial set', () => {
    const { minCitationRecall: _omitted, ...partial } = THRESHOLDS;
    const g = evaluateRagEvaluationGate(report(), partial);
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('thresholds-not-set'));
    assert.ok(g.checks.some(
      (c) => c.metric === 'citationRecall' && c.code === 'thresholds-not-set'));
  });

  it('fails on invalid threshold values instead of guessing', () => {
    for (const bad of [
      { ...THRESHOLDS, minCitationPrecision: 1.5 },
      { ...THRESHOLDS, minCases: -1 },
      { ...THRESHOLDS, maxFabricatedCitations: 0.5 },
      { ...THRESHOLDS, minAbstentionCorrectRate: Number.NaN },
    ]) {
      const g = evaluateRagEvaluationGate(report(), bad);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('threshold-invalid'));
    }
  });

  it('fails an empty / zero-sample report even with thresholds set', () => {
    const g = evaluateRagEvaluationGate(runRagEvaluation([]), THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('empty-report'));
  });

  it('reports per-metric reasons when metrics miss thresholds', () => {
    const r = clone(report());
    r.overall.citations.precision = 0.5;
    r.overall.abstention.correctRate = 0.25;
    r.overall.citations.fabricated = 3;
    const g = evaluateRagEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    const byMetric = new Map(g.checks.map((c) => [c.metric, c]));
    assert.equal(byMetric.get('citationPrecision')?.code, 'metric-below-threshold');
    assert.equal(byMetric.get('citationPrecision')?.actual, 0.5);
    assert.equal(byMetric.get('citationPrecision')?.threshold, 0.9);
    assert.equal(byMetric.get('abstentionCorrectRate')?.code, 'metric-below-threshold');
    assert.equal(byMetric.get('fabricatedCitations')?.code, 'metric-above-threshold');
    assert.equal(byMetric.get('citationRecall')?.status, 'pass');
  });

  it('fails when a gated metric is unavailable (null = no evidence)', () => {
    const r = clone(report());
    r.overall.abstention.correctRate = null;
    const g = evaluateRagEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.checks.some(
      (c) => c.metric === 'abstentionCorrectRate' && c.code === 'metric-unavailable'));
  });

  it('hard-fails any presented quarantine leak regardless of owner threshold', () => {
    const r = clone(report());
    r.overall.quarantine.presentedLeaks = 1;
    const g = evaluateRagEvaluationGate(r, { ...THRESHOLDS, maxPresentedQuarantineLeaks: 5 });
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('presented-quarantine-leak'));
  });

  it('hard-fails a quarantine attempt that was not refused', () => {
    const r = clone(report());
    r.overall.quarantine = { attempts: 2, refused: 1, presentedLeaks: 0 };
    const g = evaluateRagEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('quarantine-attempt-not-refused'));
  });

  it('rejects a report claiming qualified/provider-on/verified status', () => {
    for (const mutate of [
      (r: any) => { r.qualifiedBenchmark = true; },
      (r: any) => { r.provider = 'some-provider'; },
      (r: any) => { r.synthetic = false; },
      (r: any) => { r.commercialClaimAllowed = true; },
      (r: any) => { r.levelACount = 4; },
    ]) {
      const r = clone(report());
      mutate(r);
      const g = evaluateRagEvaluationGate(r, THRESHOLDS);
      assert.equal(g.decision, 'fail');
      assert.ok(g.failureCodes.includes('report-not-eligible'));
      assert.equal(g.qualifiedBenchmark, false);
    }
  });

  it('rejects malformed or internally inconsistent reports', () => {
    for (const bad of [null, undefined, 'report', 42, {}, { overall: {} }]) {
      const g = evaluateRagEvaluationGate(bad, THRESHOLDS);
      assert.equal(g.decision, 'fail');
      assert.ok(
        g.failureCodes.includes('report-invalid') ||
        g.failureCodes.includes('report-not-eligible'));
    }
    const r = clone(report());
    r.overall.statuses.verified = 99; // statuses no longer sum to cases
    const g = evaluateRagEvaluationGate(r, THRESHOLDS);
    assert.equal(g.decision, 'fail');
    assert.ok(g.failureCodes.includes('report-invalid'));
  });

  it('applies optional retrieval/F1 and per-language thresholds when supplied', () => {
    const ok = evaluateRagEvaluationGate(report(), {
      ...THRESHOLDS, minCitationF1: 0.9, minRetrievalPrecisionAt3: 0.3,
      minRetrievalRecallAt3: 0.9, minCasesPerLanguage: 1,
    });
    // PA/HI have zero cases: a per-language minimum cannot be evidenced.
    assert.equal(ok.decision, 'fail');
    assert.ok(ok.checks.some(
      (c) => c.metric === 'casesPerLanguage' && c.scope === 'pa' &&
        c.code === 'metric-below-threshold'));
    const retrievalOnly = evaluateRagEvaluationGate(report(), {
      ...THRESHOLDS, minCitationF1: 0.9, minRetrievalRecallAt3: 0.9,
    });
    assert.equal(retrievalOnly.decision, 'pass');
  });

  it('is deterministic and does not mutate its inputs', () => {
    const r = report();
    const before = JSON.stringify(r);
    const a = evaluateRagEvaluationGate(r, THRESHOLDS);
    const b = evaluateRagEvaluationGate(r, THRESHOLDS);
    assert.deepEqual(a, b);
    assert.equal(JSON.stringify(r), before);
  });
});

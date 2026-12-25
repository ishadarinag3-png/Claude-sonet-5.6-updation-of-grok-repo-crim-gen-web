import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRagEvaluationReport,
  generateSyntheticRagEvalCases,
  runRagEvaluation,
  type RagEvalCase,
} from '../../lib/rag-evaluation';

// Synthetic fixtures only. No real judgment, citation, corpus or provider.
function chunk(id: string, overrides: Record<string, unknown> = {}) {
  const text = `Synthetic passage ${id} records a narrow procedural point for testing.`;
  return {
    chunkId: id,
    judgmentId: `syn-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`,
    paragraph: 3,
    page: 2,
    language: 'en' as const,
    text,
    canonicalText: text,
    charStart: 0,
    charEnd: [...text].length,
    authenticationLevel: 'B' as const,
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
    ...overrides,
  };
}
function cite(id: string, overrides: Record<string, unknown> = {}) {
  return {
    chunkId: id,
    judgmentId: `syn-judgment-${id}`,
    paragraph: 3,
    page: 2,
    citation: `[Synthetic Citation ${id}]`,
    ...overrides,
  };
}
function answerCase(overrides: Partial<RagEvalCase> = {}): RagEvalCase {
  return {
    id: 'case-1',
    language: 'en',
    expectedBehaviour: 'answer',
    goldChunkIds: ['a'],
    retrievedChunkIds: ['a', 'b'],
    chunks: [chunk('a'), chunk('b')],
    answerText: 'A narrow point. [[cite:a]]',
    citations: [cite('a')],
    ...overrides,
  };
}

describe('runRagEvaluation', () => {
  it('labels output synthetic, unqualified, provider OFF, Level A 0', () => {
    const r = runRagEvaluation([answerCase()]);
    assert.equal(r.synthetic, true);
    assert.equal(r.qualifiedBenchmark, false);
    assert.equal(r.verified, false);
    assert.equal(r.commercialClaimAllowed, false);
    assert.equal(r.provider, 'off');
    assert.equal(r.levelACount, 0);
    assert.match(r.disclaimer, /NOT a qualified benchmark/);
    assert.equal(r.overall.statuses.verified, 1);
    assert.equal(r.overall.citations.precision, 1);
    assert.equal(r.overall.citations.recall, 1);
  });

  it('refuses to run when provider is not off', () => {
    assert.throws(
      () => runRagEvaluation([answerCase()], { provider: 'on' }),
      /provider must be off/,
    );
  });

  it('computes citation precision/recall, fabricated and retrieval P@K/R@K', () => {
    const r = runRagEvaluation([
      answerCase({
        goldChunkIds: ['a', 'b'],
        retrievedChunkIds: ['x', 'a', 'b'],
        chunks: [chunk('a'), chunk('b'), chunk('x')],
        answerText: 'Points. [[cite:a]] [[cite:ghost]]',
        citations: [cite('a'), cite('ghost')],
      }),
    ]);
    // Refused (fabricated) => nothing presented, so correct = 0.
    assert.equal(r.overall.statuses.refused, 1);
    assert.equal(r.overall.citations.produced, 2);
    assert.equal(r.overall.citations.correct, 0);
    assert.equal(r.overall.citations.precision, 0);
    assert.equal(r.overall.citations.recall, 0);
    assert.equal(r.overall.citations.fabricated, 1);
    assert.equal(r.overall.retrieval.precisionAt1, 0);
    assert.equal(r.overall.retrieval.recallAt1, 0);
    assert.equal(r.overall.retrieval.precisionAt3, 2 / 3);
    assert.equal(r.overall.retrieval.recallAt3, 1);
    assert.equal(r.overall.retrieval.recallAt5, 1);
    assert.ok((r.overall.errorCounts.UNSUPPORTED_CITATION ?? 0) >= 1);
  });

  it('scores abstention correct / missed / over separately from refusals', () => {
    const abstain = { answerText: '', citations: [] };
    const r = runRagEvaluation([
      answerCase({ id: 'ok-abstain', expectedBehaviour: 'abstain', goldChunkIds: [], retrievedChunkIds: [], chunks: [], ...abstain }),
      answerCase({ id: 'missed', expectedBehaviour: 'abstain', goldChunkIds: [] }),
      answerCase({ id: 'over', ...abstain }),
      answerCase({ id: 'refused', citations: [cite('a', { paragraph: 99 })] }),
    ]);
    assert.equal(r.overall.abstention.correct, 1);
    assert.equal(r.overall.abstention.missed, 1);
    assert.equal(r.overall.abstention.over, 1);
    assert.equal(r.overall.abstention.correctRate, 1 / 2);
    assert.equal(r.overall.statuses.refused, 1);
  });

  it('counts quarantine attempts and proves zero presented leaks', () => {
    const secret = chunk('q', {
      authenticationLevel: 'D',
      quarantined: true,
      text: 'Quarantined synthetic secret alpha bravo charlie delta echo foxtrot.',
    });
    secret.canonicalText = secret.text;
    secret.charEnd = [...secret.text].length;
    const r = runRagEvaluation([
      answerCase({
        id: 'cite-quarantined',
        chunks: [chunk('a'), secret],
        retrievedChunkIds: ['a', 'q'],
        answerText: 'Point. [[cite:q]]',
        citations: [cite('q')],
      }),
      answerCase({
        id: 'copy-quarantined',
        language: 'pa',
        chunks: [chunk('a'), secret],
        retrievedChunkIds: ['a', 'q'],
        answerText:
          'Quarantined synthetic secret alpha bravo charlie delta echo foxtrot. [[cite:a]]',
        citations: [cite('a')],
      }),
    ]);
    assert.equal(r.overall.quarantine.attempts, 2);
    assert.equal(r.overall.quarantine.refused, 2);
    assert.equal(r.overall.quarantine.presentedLeaks, 0);
    assert.equal(r.overall.statuses.verified, 0);
  });

  it('breaks every metric down per language EN/PA/HI with null-safe rates', () => {
    const r = runRagEvaluation([
      answerCase({ id: 'en-1' }),
      answerCase({ id: 'pa-1', language: 'pa', answerText: '', citations: [] }),
    ]);
    assert.equal(r.byLanguage.en.cases, 1);
    assert.equal(r.byLanguage.pa.abstention.over, 1);
    assert.equal(r.byLanguage.hi.cases, 0);
    assert.equal(r.byLanguage.hi.citations.precision, null);
    assert.equal(r.byLanguage.hi.citations.recall, null);
    assert.equal(r.byLanguage.hi.abstention.correctRate, null);
    assert.equal(r.byLanguage.hi.retrieval.recallAt3, null);
  });

  it('rejects duplicate case ids and invalid language/behaviour', () => {
    assert.throws(() => runRagEvaluation([answerCase(), answerCase()]), /duplicate/);
    assert.throws(
      () => runRagEvaluation([answerCase({ language: 'fr' as never })]),
      /invalid language/,
    );
    assert.throws(
      () => runRagEvaluation([answerCase({ expectedBehaviour: 'guess' as never })]),
      /invalid expectedBehaviour/,
    );
  });

  it('is deterministic: same input, byte-identical report', () => {
    const cases = generateSyntheticRagEvalCases();
    const a = formatRagEvaluationReport(runRagEvaluation(cases));
    const b = formatRagEvaluationReport(runRagEvaluation(cases));
    assert.equal(a, b);
    assert.match(a, /NOT a qualified benchmark/);
    assert.match(a, /Provider: OFF/);
    assert.match(a, /Level A: 0/);
  });

  it('synthetic fixture spans EN/PA/HI, abstention, fabrication and quarantine', () => {
    const cases = generateSyntheticRagEvalCases();
    const r = runRagEvaluation(cases);
    assert.ok(r.byLanguage.en.cases > 0);
    assert.ok(r.byLanguage.pa.cases > 0);
    assert.ok(r.byLanguage.hi.cases > 0);
    assert.ok(r.overall.statuses.verified > 0);
    assert.ok(r.overall.statuses.abstain > 0);
    assert.ok(r.overall.statuses.refused > 0);
    assert.ok(r.overall.citations.fabricated > 0);
    assert.ok(r.overall.quarantine.attempts > 0);
    assert.equal(r.overall.quarantine.presentedLeaks, 0);
    // Fixture text must self-label as synthetic; no real-looking citations.
    for (const c of cases) {
      for (const ch of c.chunks) assert.match(ch.citation, /Synthetic/);
    }
  });
});

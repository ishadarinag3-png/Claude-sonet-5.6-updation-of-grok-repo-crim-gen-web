import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decideRagAnswer } from '../../lib/rag-answer-policy';
import { verifyRagProvenance } from '../../lib/rag-provenance.server';
import {
  formatRagEvaluationReport,
  generateSyntheticRagEvalCases,
  runRagEvaluation,
} from '../../lib/rag-evaluation';
import { buildCorpusFreeze } from '../../lib/corpus-freeze.server';
import { SEARCHABLE_KNOWLEDGE_CORPUS } from '../../lib/searchable-knowledge-corpus.server';

// Fail-closed residuals (slice AB): flipping/throwing getters read
// once, truthy non-boolean flags, bogus Level A / verified / Gate-0
// declarations, malformed scores/counts/citations/timestamps.
// Synthetic fixtures only; provider OFF, Gate 0 open, Level A 0.

const CANON =
  'Synthetic opening. The synthetic court recorded a narrow procedural point. Synthetic closing.';
const CHUNK_TEXT = 'The synthetic court recorded a narrow procedural point.';
const START = CANON.indexOf('The synthetic');

function flip<T>(first: T, rest: T): () => T {
  let n = 0;
  return () => (n++ === 0 ? first : rest);
}
function throwing(): never {
  throw new Error('getter boom');
}
function withGetter<T extends Record<string, unknown>>(
  obj: T, key: string, get: () => unknown,
): T {
  Object.defineProperty(obj, key, { enumerable: true, get });
  return obj;
}

function chunk(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chunkId: 'syn-chunk-1',
    caseId: 'syn-judgment-1',
    judgmentId: 'syn-judgment-1',
    citation: '[Synthetic Citation]',
    paragraph: 12,
    page: 4,
    language: 'en',
    text: CHUNK_TEXT,
    canonicalText: CANON,
    charStart: START,
    charEnd: START + CHUNK_TEXT.length,
    authenticationLevel: 'B',
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
    ...overrides,
  };
}
function citation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chunkId: 'syn-chunk-1',
    judgmentId: 'syn-judgment-1',
    paragraph: 12,
    page: 4,
    citation: '[Synthetic Citation]',
    ...overrides,
  };
}
function policyInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    language: 'en',
    provider: 'off',
    answerText: 'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
    citations: [citation()],
    chunks: [chunk()],
    ...overrides,
  };
}

describe('decideRagAnswer fail-closed residuals', () => {
  it('binds chunk language to one snapshot read (en cannot flip to pa)', () => {
    const paChunk = withGetter(
      chunk(), 'language', flip('en', 'pa'),
    );
    const decision = decideRagAnswer(policyInput({
      language: 'pa',
      answerText: 'ਸਿੰਥੈਟਿਕ ਨੁਕਤਾ ਦਰਜ ਹੈ। [[cite:syn-chunk-1]]',
      chunks: [paChunk],
    }));
    assert.equal(decision.decision, 'abstain');
    assert.ok(decision.reasonCodes.includes('LANGUAGE_GROUNDING_INSUFFICIENT'));
  });

  it('binds answerText/citations to one snapshot read', () => {
    const overclaimFirst = withGetter(
      policyInput(), 'answerText',
      flip(
        'This is officially verified good law. [[cite:syn-chunk-1]]',
        'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
      ),
    );
    assert.equal(decideRagAnswer(overclaimFirst).decision, 'abstain');

    const fabricatedFirst = withGetter(
      policyInput(), 'citations',
      flip(
        [citation({ chunkId: 'syn-ghost', judgmentId: 'syn-ghost-j' })],
        [citation()],
      ),
    );
    assert.equal(decideRagAnswer(fabricatedFirst).decision, 'abstain');
  });

  it('truthy-string quarantined and bogus level are invisible, never usable', () => {
    for (const bad of [
      chunk({ quarantined: 'yes' }),
      chunk({ authenticationLevel: 'X' }),
      chunk({ authenticationLevel: 'a' }),
    ]) {
      const decision = decideRagAnswer(policyInput({ chunks: [bad] }));
      assert.equal(decision.decision, 'abstain');
      assert.equal(decision.counts.retrievedChunks, 0);
      assert.equal(decision.counts.verifiedCitations, 0);
    }
  });

  it('rejects bogus verified/Level A/Gate-0 declarations on input and chunk', () => {
    for (const decl of [
      { verified: true },
      { officialVerifiedBadge: true },
      { levelACount: 3 },
      { gate0: 'closed' },
      { commercialClaimAllowed: true },
      { translationVerified: true },
      { generationPerformed: true },
      { decision: 'allow' },
    ]) {
      const decision = decideRagAnswer(policyInput(decl));
      assert.equal(decision.decision, 'abstain', JSON.stringify(decl));
      assert.ok(decision.reasonCodes.includes('INVALID_INPUT'));
    }
    const badChunk = decideRagAnswer(policyInput({
      chunks: [chunk({ officialVerifiedBadge: true })],
    }));
    assert.equal(badChunk.decision, 'abstain');
  });

  it('throwing getters abstain instead of throwing', () => {
    for (const input of [
      withGetter(policyInput(), 'provider', throwing),
      withGetter(policyInput(), 'language', throwing),
      policyInput({ chunks: [withGetter(chunk(), 'quarantined', throwing)] }),
      policyInput({ citations: [withGetter(citation(), 'chunkId', throwing)] }),
    ]) {
      const decision = decideRagAnswer(input);
      assert.equal(decision.decision, 'abstain');
      assert.equal(decision.counts.verifiedCitations, 0);
    }
  });
});

function manifest() {
  return buildCorpusFreeze({
    corpusId: 'synthetic-rageval2-v1',
    frozenAt: '2026-12-26T00:00:00.000Z',
    records: [
      { id: 'syn-judgment-1', level: 'B', text: CANON, chunkCount: 2 },
      { id: 'syn-judgment-a', level: 'A', text: CANON, chunkCount: 1 },
    ],
  });
}
function provenanceInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { provider: 'off', manifest: manifest(), chunks: [chunk()], ...overrides };
}

describe('verifyRagProvenance fail-closed residuals', () => {
  it('binds chunk caseId to one snapshot read', () => {
    const flipping = withGetter(
      chunk(), 'caseId', flip('syn-judgment-a', 'syn-judgment-1'),
    );
    const result = verifyRagProvenance(provenanceInput({ chunks: [flipping] }));
    assert.equal(result.status, 'rejected');
    assert.equal(result.counts.boundChunks, 0);
    assert.equal(result.counts.boundLevelA, 0);
  });

  it('binds the chunks array to one snapshot read', () => {
    const dChunk = chunk({ authenticationLevel: 'D', quarantined: true });
    const input = withGetter(
      provenanceInput(), 'chunks', flip([dChunk], [chunk()]),
    );
    const result = verifyRagProvenance(input);
    assert.equal(result.status, 'rejected');
    assert.equal(result.counts.boundChunks, 0);
  });

  it('rejects bogus declarations and truthy flags', () => {
    for (const decl of [
      { gate0: 'closed' },
      { commercialUse: true },
      { levelACount: 2 },
      { officialVerifiedBadgeAllowed: true },
      { status: 'bound' },
    ]) {
      const result = verifyRagProvenance(provenanceInput(decl));
      assert.equal(result.status, 'rejected', JSON.stringify(decl));
      assert.equal(result.counts.officialVerifiedBadgeCount, 0);
    }
    const badChunk = verifyRagProvenance(provenanceInput({
      chunks: [chunk({ officialVerifiedBadge: true })],
    }));
    assert.equal(badChunk.status, 'rejected');
    const truthy = verifyRagProvenance(provenanceInput({
      chunks: [chunk({ quarantined: 'yes' })],
    }));
    assert.equal(truthy.status, 'rejected');
  });

  it('rejects malformed manifest timestamps and badge declarations', () => {
    const m = manifest() as unknown as Record<string, unknown>;
    for (const bad of [
      { ...m, frozenAt: 'Dec 26 2026' },
      { ...m, frozenAt: '2026-13-40T00:00:00.000Z' },
      { ...m, officialVerifiedBadgeAllowed: 'yes' },
      { ...m, synthetic: 'yes' },
      { ...m, gate0: 'closed' },
    ]) {
      const result = verifyRagProvenance(provenanceInput({ manifest: bad }));
      assert.equal(result.status, 'rejected');
      assert.ok(result.reasons.includes('MANIFEST_INVALID'));
    }
  });

  it('throwing getters reject instead of throwing', () => {
    for (const input of [
      withGetter(provenanceInput(), 'provider', throwing),
      provenanceInput({ chunks: [withGetter(chunk(), 'chunkId', throwing)] }),
      provenanceInput({
        manifest: withGetter(
          manifest() as unknown as Record<string, unknown>, 'entries', throwing,
        ),
      }),
    ]) {
      const result = verifyRagProvenance(input);
      assert.equal(result.status, 'rejected');
      assert.equal(result.counts.boundChunks, 0);
    }
  });
});

describe('runRagEvaluation / formatRagEvaluationReport fail-closed residuals', () => {
  it('duplicate gold/retrieved ids cannot inflate scores past 1', () => {
    const [base] = generateSyntheticRagEvalCases();
    const result = runRagEvaluation([{
      ...base,
      goldChunkIds: [base.goldChunkIds[0], base.goldChunkIds[0]],
      retrievedChunkIds: [
        base.goldChunkIds[0], base.goldChunkIds[0], base.goldChunkIds[0],
      ],
    }]);
    assert.equal(result.overall.citations.gold, 1);
    assert.ok((result.overall.retrieval.recallAt3 ?? 2) <= 1);
    assert.ok((result.overall.citations.recall ?? 2) <= 1);
  });

  it('binds expectedBehaviour and chunk quarantine flag to one read', () => {
    const [base] = generateSyntheticRagEvalCases();
    const flippingCase = withGetter(
      { ...base, goldChunkIds: [] } as unknown as Record<string, unknown>,
      'expectedBehaviour', flip('abstain', 'answer'),
    );
    const result = runRagEvaluation(
      [flippingCase] as unknown as Parameters<typeof runRagEvaluation>[0],
    );
    assert.equal(result.overall.abstention.missed, 1);

    const flippingChunk = withGetter(
      { ...base.chunks[0] } as unknown as Record<string, unknown>,
      'quarantined', flip(false, true),
    );
    const result2 = runRagEvaluation([{
      ...base,
      chunks: [flippingChunk],
    }] as unknown as Parameters<typeof runRagEvaluation>[0]);
    assert.equal(result2.overall.quarantine.presentedLeaks, 0);
  });

  it('truthy-string quarantined cited chunk counts as quarantine attempt', () => {
    const [base] = generateSyntheticRagEvalCases();
    const result = runRagEvaluation([{
      ...base,
      chunks: [{ ...base.chunks[0], quarantined: 'yes' }],
    }] as unknown as Parameters<typeof runRagEvaluation>[0]);
    assert.equal(result.overall.quarantine.attempts, 1);
    assert.equal(result.overall.quarantine.presentedLeaks, 0);
    assert.equal(result.overall.statuses.verified, 0);
  });

  it('malformed cases/options/declarations throw closed', () => {
    const [base] = generateSyntheticRagEvalCases();
    const badCases: unknown[] = [
      'nope',
      [null],
      [{ ...base, goldChunkIds: [' padded '] }],
      [{ ...base, goldChunkIds: [42] }],
      [{ ...base, retrievedChunkIds: 'syn-en-1' }],
      [{ ...base, answerText: 42 }],
      [{ ...base, citations: [{ chunkId: 42 }] }],
      [{ ...base, verified: true }],
      [{ ...base, levelACount: 1 }],
      [{ ...base, qualifiedBenchmark: true }],
    ];
    for (const bad of badCases) {
      assert.throws(
        () => runRagEvaluation(bad as Parameters<typeof runRagEvaluation>[0]),
        /RAG eval/,
      );
    }
    assert.throws(
      () => runRagEvaluation([base], null as unknown as { provider?: string }),
      /RAG eval/,
    );
    assert.throws(
      () => runRagEvaluation([base], { provider: 'yes' } as { provider?: string }),
      /provider must be off/,
    );
    const throwingCase = withGetter(
      { ...base } as unknown as Record<string, unknown>, 'id', throwing,
    );
    assert.throws(
      () => runRagEvaluation(
        [throwingCase] as unknown as Parameters<typeof runRagEvaluation>[0],
      ),
      /RAG eval/,
    );
  });

  it('report formatter rejects bogus declarations and malformed scores/counts', () => {
    const good = runRagEvaluation(generateSyntheticRagEvalCases());
    assert.ok(formatRagEvaluationReport(good).includes('Level A: 0'));
    const clone = () => JSON.parse(JSON.stringify(good)) as Record<string, any>;
    const bads: Record<string, any>[] = [];
    for (const mutate of [
      (r: any) => { r.verified = true; },
      (r: any) => { r.levelACount = 5; },
      (r: any) => { r.qualifiedBenchmark = true; },
      (r: any) => { r.commercialClaimAllowed = true; },
      (r: any) => { r.synthetic = false; },
      (r: any) => { r.provider = 'external'; },
      (r: any) => { r.disclaimer = 'Verified benchmark.'; },
      (r: any) => { r.overall.citations.precision = 1.5; },
      (r: any) => { r.overall.citations.recall = -0.1; },
      (r: any) => { r.overall.cases = 2.5; },
      (r: any) => { r.overall.statuses.verified = -1; },
      (r: any) => { r.overall.statuses.verified += 1; },
      (r: any) => { r.overall.citations.correct = r.overall.citations.produced + 1; },
      (r: any) => { r.overall.errorCounts = { BOGUS: -1 }; },
      (r: any) => { r.byLanguage.pa = null; },
    ]) {
      const r = clone();
      mutate(r);
      bads.push(r);
    }
    const nan = clone();
    nan.overall.retrieval.precisionAt3 = Number.NaN;
    bads.push(nan);
    for (const bad of bads) {
      assert.throws(
        () => formatRagEvaluationReport(bad as Parameters<typeof formatRagEvaluationReport>[0]),
        /RAG eval/,
      );
    }
  });
});

describe('SEARCHABLE_KNOWLEDGE_CORPUS integrity', () => {
  it('is frozen with unique ids, internal hrefs and known types', () => {
    assert.ok(Object.isFrozen(SEARCHABLE_KNOWLEDGE_CORPUS));
    assert.ok(SEARCHABLE_KNOWLEDGE_CORPUS.every((e) => Object.isFrozen(e)));
    const ids = SEARCHABLE_KNOWLEDGE_CORPUS.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const entry of SEARCHABLE_KNOWLEDGE_CORPUS) {
      assert.ok(entry.href.startsWith('/') && !entry.href.startsWith('//'));
      assert.ok(entry.text.trim().length > 0);
      assert.ok(!entry.text.includes('undefined'));
    }
    assert.throws(() => {
      (SEARCHABLE_KNOWLEDGE_CORPUS as unknown as unknown[]).push({});
    });
  });
});

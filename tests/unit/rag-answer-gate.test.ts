import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorpusFreeze,
  hashCorpusText,
  type CorpusFreezeManifest,
  type CorpusRecordInput,
} from '../../lib/corpus-freeze.server';
import { evaluateRagAnswerGate } from '../../lib/rag-answer-gate.server';
import { RAG_ABSTENTION_MESSAGES } from '../../lib/rag-grounding';

// Synthetic fixtures only. Gate 0 is open, real Level A is 0, the
// provider stays OFF and nothing here is wired to a route or live AI.
// The gate composes, in order: rag-provenance (manifest binding of the
// cited chunks) -> rag-citation-verification -> rag-answer-policy.
const CANON =
  'Synthetic opening. The synthetic court recorded a narrow procedural point. Synthetic closing.';
const CHUNK_TEXT = 'The synthetic court recorded a narrow procedural point.';
const START = CANON.indexOf('The synthetic');
const CANON_D = 'Synthetic quarantined passage SECRET-D-TEXT never to be shown.';
const CANON_PA = 'ਸਿੰਥੈਟਿਕ ਪੰਜਾਬੀ ਪੈਰਾ ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕਰਦਾ ਹੈ।';

const RECORDS: CorpusRecordInput[] = [
  { id: 'syn-judgment-1', level: 'B', text: CANON, chunkCount: 2 },
  // Same canonical text under a second id: provenance alone would bind
  // a chunk claiming this caseId, citation alone would verify the
  // judgmentId — only the composed identity check catches the swap.
  { id: 'syn-judgment-2', level: 'B', text: CANON, chunkCount: 1 },
  { id: 'syn-judgment-pa', level: 'B', text: CANON_PA, chunkCount: 1 },
  { id: 'syn-judgment-a', level: 'A', text: CANON, chunkCount: 1 },
  { id: 'syn-judgment-d', level: 'D', text: CANON_D, chunkCount: 1 },
];

function manifest(records: CorpusRecordInput[] = RECORDS): CorpusFreezeManifest {
  return buildCorpusFreeze({
    corpusId: 'synthetic-gate-v1',
    frozenAt: '2026-12-26T00:00:00.000Z',
    records,
  });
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
    quote: 'recorded a narrow procedural point',
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'off',
    manifest: manifest(),
    language: 'en',
    answerText: 'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
    citations: [citation()],
    chunks: [chunk()],
    ...overrides,
  };
}

const LEAKS = [
  CANON, CHUNK_TEXT, CANON_D, 'SECRET-D-TEXT',
  'syn-chunk-1', 'syn-judgment-1', 'syn-judgment-d',
  '[Synthetic Citation]', 'recorded a narrow procedural point',
  'A narrow procedural point was recorded', hashCorpusText(CANON),
];

function assertNoLeak(result: unknown): void {
  const serialised = JSON.stringify(result);
  for (const leaked of LEAKS) {
    assert.ok(!serialised.includes(leaked), `gate output must not echo: ${leaked}`);
  }
}

describe('evaluateRagAnswerGate composition', () => {
  it('allows only when provenance, citation and policy all pass', () => {
    const result = evaluateRagAnswerGate(input());
    assert.equal(result.decision, 'allow');
    assert.equal(result.answerAllowed, true);
    assert.deepEqual(result.reasonCodes, ['ANSWER_ALLOWED']);
    assert.equal(result.stages.provenance.status, 'passed');
    assert.equal(result.stages.citation.status, 'passed');
    assert.equal(result.stages.policy.status, 'passed');
    assert.deepEqual(result.counts, {
      citedChunks: 1, citations: 1, boundChunks: 1, verifiedCitations: 1,
    });
    assert.equal(result.provider, 'off');
    assert.equal(result.generationPerformed, false);
    assert.equal(result.translationVerified, false);
    assert.equal(result.gate0, 'open');
    assert.equal(result.levelACount, 0);
    assert.equal(result.officialVerifiedBadge, false);
    assert.equal(result.commercialClaimAllowed, false);
    assert.equal(result.abstentionMessage, undefined);
    assertNoLeak(result);
    assert.equal(Object.isFrozen(result), true);
  });

  it('provenance failure abstains; citation/policy are not claimed passed', () => {
    // Canonical text tampered after the freeze: the slice still matches
    // and citation/policy alone would allow, provenance must block.
    const tampered = evaluateRagAnswerGate(input({
      chunks: [chunk({ canonicalText: `${CANON}!` })],
    }));
    assert.equal(tampered.decision, 'abstain');
    assert.equal(tampered.answerAllowed, false);
    assert.equal(tampered.stages.provenance.status, 'failed');
    assert.ok(tampered.stages.provenance.reasonCodes.includes('CANONICAL_HASH_MISMATCH'));
    assert.equal(tampered.stages.citation.status, 'not_run');
    assert.equal(tampered.stages.policy.status, 'not_run');
    assert.deepEqual(tampered.stages.citation.reasonCodes, []);
    assert.deepEqual(tampered.stages.policy.reasonCodes, []);
    assert.equal(tampered.counts.verifiedCitations, 0);
    assert.equal(tampered.abstentionMessage, RAG_ABSTENTION_MESSAGES.en);
    assertNoLeak(tampered);

    for (const badManifest of [null, undefined, 'x', { ...manifest(), gate0: 'closed' },
      { ...manifest(), officialVerifiedBadgeAllowed: true },
      { ...manifest(), manifestHash: '0'.repeat(64) }]) {
      const result = evaluateRagAnswerGate(input({ manifest: badManifest }));
      assert.equal(result.decision, 'abstain');
      assert.equal(result.stages.provenance.status, 'failed');
      assert.ok(result.stages.provenance.reasonCodes.includes('MANIFEST_INVALID'));
      assert.equal(result.stages.citation.status, 'not_run');
      assert.equal(result.stages.policy.status, 'not_run');
    }
  });

  it('provenance binds the cited identity: caseId must equal judgmentId', () => {
    // Chunk provenance-binds to syn-judgment-2 (same frozen text) while
    // the citation names syn-judgment-1: each stage alone passes.
    const swapped = evaluateRagAnswerGate(input({
      chunks: [chunk({ caseId: 'syn-judgment-2' })],
    }));
    assert.equal(swapped.decision, 'abstain');
    assert.equal(swapped.stages.provenance.status, 'failed');
    assert.ok(swapped.stages.provenance.reasonCodes.includes('PROVENANCE_IDENTITY_MISMATCH'));
    assert.equal(swapped.stages.citation.status, 'not_run');
    assert.equal(swapped.stages.policy.status, 'not_run');

    const unknown = evaluateRagAnswerGate(input({
      chunks: [chunk({ caseId: 'syn-missing', judgmentId: 'syn-missing' })],
      citations: [citation({ judgmentId: 'syn-missing' })],
    }));
    assert.equal(unknown.decision, 'abstain');
    assert.ok(unknown.stages.provenance.reasonCodes.includes('UNKNOWN_CASE_ID'));
    assert.equal(unknown.stages.citation.status, 'not_run');
  });

  it('cited Level D / quarantined / duplicate / over-count chunks fail provenance', () => {
    const levelD = evaluateRagAnswerGate(input({
      chunks: [chunk({
        chunkId: 'syn-chunk-d', caseId: 'syn-judgment-d', judgmentId: 'syn-judgment-d',
        authenticationLevel: 'D', text: CANON_D, canonicalText: CANON_D,
        charStart: 0, charEnd: CANON_D.length,
      })],
      citations: [citation({ chunkId: 'syn-chunk-d', judgmentId: 'syn-judgment-d', quote: undefined })],
      answerText: 'Claim. [[cite:syn-chunk-d]]',
    }));
    assert.equal(levelD.decision, 'abstain');
    assert.ok(levelD.stages.provenance.reasonCodes.includes('LEVEL_D_OR_QUARANTINED'));
    assert.equal(levelD.stages.citation.status, 'not_run');
    assertNoLeak(levelD);

    const flagged = evaluateRagAnswerGate(input({ chunks: [chunk({ quarantined: true })] }));
    assert.equal(flagged.decision, 'abstain');
    assert.ok(flagged.stages.provenance.reasonCodes.includes('LEVEL_D_OR_QUARANTINED'));

    const dup = evaluateRagAnswerGate(input({ chunks: [chunk(), chunk()] }));
    assert.equal(dup.decision, 'abstain');
    assert.ok(dup.stages.provenance.reasonCodes.includes('DUPLICATE_CHUNK_ID'));
    assert.equal(dup.stages.citation.status, 'not_run');

    const overCount = evaluateRagAnswerGate(input({
      manifest: manifest([{ id: 'syn-judgment-1', level: 'B', text: CANON, chunkCount: 0 }]),
    }));
    assert.equal(overCount.decision, 'abstain');
    assert.ok(overCount.stages.provenance.reasonCodes.includes('CHUNK_COUNT_EXCEEDED'));
  });

  it('fabricated citation fails at provenance, before citation verification', () => {
    const result = evaluateRagAnswerGate(input({
      answerText: 'Claim. [[cite:syn-ghost]]',
      citations: [citation({ chunkId: 'syn-ghost', judgmentId: 'syn-ghost-judgment' })],
    }));
    assert.equal(result.decision, 'abstain');
    assert.equal(result.stages.provenance.status, 'failed');
    assert.ok(result.stages.provenance.reasonCodes.includes('CITED_CHUNK_NOT_RETRIEVED'));
    assert.equal(result.stages.citation.status, 'not_run');
    assert.equal(result.stages.policy.status, 'not_run');
    assert.equal(result.counts.citedChunks, 0);
    assert.equal(result.counts.citations, 1);
  });

  it('citation failure abstains after provenance passes; policy not run', () => {
    for (const [overrides, code] of [
      [{ citations: [citation({ paragraph: 99 })] }, 'PARAGRAPH_MISMATCH'],
      [{ citations: [citation({ page: 9 })] }, 'PAGE_MISMATCH'],
      [{ citations: [citation({ quote: 'words never retrieved' })] }, 'QUOTE_NOT_IN_CHUNK'],
      [{ citations: [citation({ judgmentId: 'syn-judgment-2' })] }, 'JUDGMENT_MISMATCH'],
      [{ answerText: 'Claim with no marker.' }, 'CITATION_NOT_ANCHORED'],
      [{ answerText: 'Claim. [[cite:syn-chunk-1]] [[cite:syn-chunk-2]]' },
        'UNRESOLVED_CITATION_MARKER'],
    ] as const) {
      const result = evaluateRagAnswerGate(input(overrides));
      assert.equal(result.decision, 'abstain', code);
      assert.equal(result.answerAllowed, false, code);
      assert.equal(result.stages.provenance.status, 'passed', code);
      assert.equal(result.stages.citation.status, 'failed', code);
      assert.ok(result.stages.citation.reasonCodes.includes(code), code);
      assert.equal(result.stages.policy.status, 'not_run', code);
      assert.equal(result.counts.boundChunks, 1, code);
      assert.equal(result.counts.verifiedCitations, 0, code);
      assertNoLeak(result);
    }

    const overclaim = evaluateRagAnswerGate(input({
      answerText: 'This is officially verified good law. [[cite:syn-chunk-1]]',
    }));
    assert.equal(overclaim.decision, 'abstain');
    assert.equal(overclaim.stages.citation.status, 'failed');
    assert.ok(overclaim.stages.citation.reasonCodes.includes('GROUNDING_REJECTED'));
    assert.ok(overclaim.stages.citation.reasonCodes.includes('TREATMENT_OVERCLAIM'));
    assert.equal(overclaim.stages.policy.status, 'not_run');

    const empty = evaluateRagAnswerGate(input({ answerText: '   ' }));
    assert.equal(empty.decision, 'abstain');
    assert.equal(empty.stages.provenance.status, 'passed');
    assert.equal(empty.stages.citation.status, 'failed');
    assert.ok(empty.stages.citation.reasonCodes.includes('EMPTY_ANSWER'));
    assert.equal(empty.stages.policy.status, 'not_run');
  });

  it('policy failure abstains after provenance and citation pass', () => {
    const paOnEnglish = evaluateRagAnswerGate(input({
      language: 'pa',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕੀਤਾ ਗਿਆ। [[cite:syn-chunk-1]]',
      citations: [citation({ quote: undefined })],
    }));
    assert.equal(paOnEnglish.decision, 'abstain');
    assert.equal(paOnEnglish.answerAllowed, false);
    assert.equal(paOnEnglish.stages.provenance.status, 'passed');
    assert.equal(paOnEnglish.stages.citation.status, 'passed');
    assert.equal(paOnEnglish.stages.policy.status, 'failed');
    assert.deepEqual(paOnEnglish.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);
    assert.equal(paOnEnglish.abstentionMessage, RAG_ABSTENTION_MESSAGES.pa);
    // Citation verified, but no citation is presented on abstain.
    assert.equal(paOnEnglish.counts.verifiedCitations, 0);

    const paChunk = chunk({
      chunkId: 'syn-chunk-pa', caseId: 'syn-judgment-pa', judgmentId: 'syn-judgment-pa',
      language: 'pa', text: CANON_PA, canonicalText: CANON_PA,
      charStart: 0, charEnd: [...CANON_PA].length,
    });
    const paCitation = citation({
      chunkId: 'syn-chunk-pa', judgmentId: 'syn-judgment-pa', quote: undefined,
    });
    const script = evaluateRagAnswerGate(input({
      language: 'pa',
      answerText: 'A narrow point was recorded. [[cite:syn-chunk-pa]]',
      citations: [paCitation],
      chunks: [paChunk],
    }));
    assert.equal(script.decision, 'abstain');
    assert.equal(script.stages.policy.status, 'failed');
    assert.deepEqual(script.reasonCodes, ['ANSWER_SCRIPT_MISMATCH']);

    const paAllow = evaluateRagAnswerGate(input({
      language: 'pa',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕੀਤਾ ਗਿਆ। [[cite:syn-chunk-pa]]',
      citations: [paCitation],
      chunks: [paChunk],
    }));
    assert.equal(paAllow.decision, 'allow');
    assert.equal(paAllow.answerAllowed, true);
    assert.equal(paAllow.translationVerified, false);
  });

  it('provider must be OFF; anything else fails provenance first', () => {
    for (const provider of ['on', 'gemini', '', undefined, true, null]) {
      const result = evaluateRagAnswerGate(input({ provider }));
      assert.equal(result.decision, 'abstain', String(provider));
      assert.equal(result.stages.provenance.status, 'failed', String(provider));
      assert.deepEqual(result.stages.provenance.reasonCodes, ['PROVIDER_NOT_OFF']);
      assert.equal(result.stages.citation.status, 'not_run');
      assert.equal(result.stages.policy.status, 'not_run');
      assert.equal(result.provider, 'off');
    }
  });

  it('malformed input fails closed as abstain, never allow', () => {
    for (const bad of [null, undefined, 'x', 42, [], {}]) {
      const result = evaluateRagAnswerGate(bad);
      assert.equal(result.decision, 'abstain');
      assert.equal(result.answerAllowed, false);
      assert.ok(result.reasonCodes.length > 0);
      assert.notEqual(result.stages.policy.status, 'passed');
    }
    const noCitations = evaluateRagAnswerGate(input({ citations: [] }));
    assert.equal(noCitations.decision, 'abstain');
    assert.deepEqual(noCitations.reasonCodes, ['NO_CITATIONS']);
    assert.equal(noCitations.stages.citation.status, 'not_run');
    assert.equal(noCitations.stages.policy.status, 'not_run');

    for (const overrides of [
      { citations: 'no' }, { citations: [{}] }, { citations: [null] },
      { chunks: 'no' }, { chunks: [] },
    ]) {
      const result = evaluateRagAnswerGate(input(overrides));
      assert.equal(result.decision, 'abstain', JSON.stringify(overrides));
      assert.equal(result.stages.provenance.status, 'failed', JSON.stringify(overrides));
      assert.equal(result.stages.policy.status, 'not_run');
    }
    // Language/answer shape is the citation stage's to reject.
    for (const overrides of [{ language: 'fr' }, { answerText: 7 }, { chunks: [{}] }]) {
      const result = evaluateRagAnswerGate(input(overrides));
      assert.equal(result.decision, 'abstain', JSON.stringify(overrides));
      assert.equal(result.answerAllowed, false);
      assert.equal(result.stages.policy.status, 'not_run');
    }
  });

  it('uncited quarantined or unbound chunks neither leak nor change the result', () => {
    const baseline = evaluateRagAnswerGate(input());
    const seeded = evaluateRagAnswerGate(input({
      chunks: [
        chunk(),
        chunk({
          chunkId: 'syn-chunk-d', caseId: 'syn-judgment-d', judgmentId: 'syn-judgment-d',
          authenticationLevel: 'D', text: CANON_D, canonicalText: CANON_D,
          charStart: 0, charEnd: CANON_D.length,
        }),
        // Well-formed but never frozen in the manifest, and uncited.
        chunk({
          chunkId: 'syn-chunk-unbound', caseId: 'syn-unbound', judgmentId: 'syn-unbound',
        }),
      ],
    }));
    assert.equal(seeded.decision, 'allow');
    assert.deepEqual(seeded, baseline);
    assertNoLeak(seeded);
  });

  it('answer copying uncited quarantined content fails citation verification', () => {
    const result = evaluateRagAnswerGate(input({
      answerText:
        'Synthetic quarantined passage SECRET-D-TEXT never to be shown. [[cite:syn-chunk-1]]',
      chunks: [
        chunk(),
        chunk({
          chunkId: 'syn-chunk-d', caseId: 'syn-judgment-d', judgmentId: 'syn-judgment-d',
          authenticationLevel: 'D', text: CANON_D, canonicalText: CANON_D,
          charStart: 0, charEnd: CANON_D.length,
        }),
      ],
    }));
    assert.equal(result.decision, 'abstain');
    assert.equal(result.stages.provenance.status, 'passed');
    assert.equal(result.stages.citation.status, 'failed');
    assert.ok(result.stages.citation.reasonCodes.includes('QUARANTINED_CHUNK'));
    assert.equal(result.stages.policy.status, 'not_run');
    assertNoLeak(result);
  });

  it('synthetic Level A may bind but never earns the badge; Level A stays 0', () => {
    const result = evaluateRagAnswerGate(input({
      chunks: [chunk({
        caseId: 'syn-judgment-a', judgmentId: 'syn-judgment-a', authenticationLevel: 'A',
      })],
      citations: [citation({ judgmentId: 'syn-judgment-a' })],
    }));
    assert.equal(result.decision, 'allow');
    assert.equal(result.officialVerifiedBadge, false);
    assert.equal(result.levelACount, 0);
    assert.equal(result.gate0, 'open');
    assertNoLeak(result);
  });

  it('counts multiple citations and honours requireInlineMarkers: false', () => {
    const twice = evaluateRagAnswerGate(input({
      citations: [citation(), citation({ quote: undefined })],
    }));
    assert.equal(twice.decision, 'allow');
    assert.deepEqual(twice.counts, {
      citedChunks: 1, citations: 2, boundChunks: 1, verifiedCitations: 2,
    });

    const unmarked = evaluateRagAnswerGate(input({
      answerText: 'A narrow procedural point was recorded.',
      requireInlineMarkers: false,
    }));
    assert.equal(unmarked.decision, 'allow');
  });

  it('is deterministic: identical input yields a byte-identical result', () => {
    assert.equal(
      JSON.stringify(evaluateRagAnswerGate(input())),
      JSON.stringify(evaluateRagAnswerGate(input())),
    );
    const refused = input({ citations: [citation({ paragraph: 99 })] });
    assert.equal(
      JSON.stringify(evaluateRagAnswerGate(refused)),
      JSON.stringify(evaluateRagAnswerGate(refused)),
    );
  });
});

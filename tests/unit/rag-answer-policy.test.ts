import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decideRagAnswer } from '../../lib/rag-answer-policy';
import { RAG_ABSTENTION_MESSAGES } from '../../lib/rag-grounding';
import {
  canaryRetrievedChunk,
  checkOutputInvariance,
  makeSyntheticPrivacyCanaries,
  scanForCanaryLeaks,
} from '../../lib/privacy-leak-oracle.server';

// Synthetic fixtures only. No real judgment, citation, corpus or provider.
// Gate 0 remains open, Level A remains 0, external AI remains OFF.
function makeChunk(id: string, language: 'en' | 'pa' | 'hi', text: string) {
  return {
    chunkId: id,
    judgmentId: `syn-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`,
    paragraph: 3,
    page: 2,
    language,
    text,
    canonicalText: text,
    charStart: 0,
    charEnd: [...text].length,
    authenticationLevel: 'B',
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
  };
}
const enChunk = makeChunk('syn-en-1', 'en',
  'Synthetic English passage recording a narrow procedural point.');
const paChunk = makeChunk('syn-pa-1', 'pa',
  'ਸਿੰਥੈਟਿਕ ਪੰਜਾਬੀ ਪੈਰਾ ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕਰਦਾ ਹੈ।');
const hiChunk = makeChunk('syn-hi-1', 'hi',
  'कृत्रिम हिंदी अनुच्छेद एक संकीर्ण प्रक्रियात्मक बिंदु दर्ज करता है।');
const cite = (chunk: ReturnType<typeof makeChunk>) => ({
  chunkId: chunk.chunkId,
  judgmentId: chunk.judgmentId,
  paragraph: chunk.paragraph,
  page: chunk.page,
  citation: chunk.citation,
});
const enBase = {
  language: 'en',
  provider: 'off',
  answerText: 'A narrow procedural point was recorded. [[cite:syn-en-1]]',
  citations: [cite(enChunk)],
  chunks: [enChunk],
};

describe('decideRagAnswer', () => {
  it('allows only a fully verified answer, with counts/reason codes only', () => {
    const decision = decideRagAnswer(enBase);
    assert.equal(decision.decision, 'allow');
    assert.deepEqual(decision.reasonCodes, ['ANSWER_ALLOWED']);
    assert.deepEqual(decision.counts, {
      retrievedChunks: 1, citedChunks: 1, citations: 1, verifiedCitations: 1,
    });
    assert.equal(decision.provider, 'off');
    assert.equal(decision.generationPerformed, false);
    assert.equal(decision.translationVerified, false);
    assert.equal(decision.gate0, 'open');
    assert.equal(decision.levelACount, 0);
    assert.equal(decision.commercialClaimAllowed, false);
    assert.equal(decision.abstentionMessage, undefined);
    const serialised = JSON.stringify(decision);
    for (const leaked of [enChunk.text, enChunk.chunkId, enChunk.judgmentId,
      enChunk.citation, 'narrow procedural point was recorded']) {
      assert.ok(!serialised.includes(leaked), `decision leaked: ${leaked}`);
    }
  });

  it('abstains when chunks, citations or answer text are missing', () => {
    const noChunks = decideRagAnswer({ ...enBase, chunks: [] });
    assert.equal(noChunks.decision, 'abstain');
    assert.ok(noChunks.reasonCodes.includes('NO_RETRIEVED_CHUNKS'));
    assert.equal(noChunks.abstentionMessage, RAG_ABSTENTION_MESSAGES.en);

    const noCitations = decideRagAnswer({ ...enBase, citations: [] });
    assert.equal(noCitations.decision, 'abstain');
    assert.ok(noCitations.reasonCodes.includes('NO_CITATIONS'));

    const empty = decideRagAnswer({ ...enBase, answerText: '  ' });
    assert.equal(empty.decision, 'abstain');
    assert.ok(empty.reasonCodes.includes('EMPTY_ANSWER'));
    assert.equal(empty.counts.verifiedCitations, 0);
  });

  it('abstains when the provider is not OFF and on malformed input', () => {
    const provider = decideRagAnswer({ ...enBase, provider: 'external' });
    assert.equal(provider.decision, 'abstain');
    assert.deepEqual(provider.reasonCodes, ['PROVIDER_NOT_OFF']);
    for (const bad of [null, 'x', { ...enBase, language: 'fr' },
      { ...enBase, chunks: 'no' }, { ...enBase, citations: [{}] }]) {
      const decision = decideRagAnswer(bad);
      assert.equal(decision.decision, 'abstain');
      assert.ok(decision.reasonCodes.length > 0);
      assert.equal(decision.counts.verifiedCitations, 0);
    }
  });

  it('abstains on fabricated, offset-broken, Level D and quarantined citations', () => {
    const fabricated = decideRagAnswer({
      ...enBase,
      answerText: 'Claim. [[cite:syn-ghost]]',
      citations: [{ chunkId: 'syn-ghost', judgmentId: 'syn-judgment-ghost', paragraph: 3 }],
    });
    assert.equal(fabricated.decision, 'abstain');
    assert.ok(fabricated.reasonCodes.includes('UNSUPPORTED_CITATION'));

    const offset = decideRagAnswer({
      ...enBase, chunks: [{ ...enChunk, charStart: 5 }],
    });
    assert.equal(offset.decision, 'abstain');
    assert.ok(offset.reasonCodes.includes('GROUNDING_REJECTED'));
    assert.ok(offset.reasonCodes.includes('CHUNK_OFFSET_MISMATCH'));

    for (const badChunk of [
      { ...enChunk, authenticationLevel: 'D' },
      { ...enChunk, quarantined: true },
    ]) {
      const decision = decideRagAnswer({ ...enBase, chunks: [badChunk] });
      assert.equal(decision.decision, 'abstain');
      // Only-quarantined retrieval is indistinguishable from no retrieval.
      assert.ok(decision.reasonCodes.includes('NO_RETRIEVED_CHUNKS'));
      assert.equal(decision.counts.retrievedChunks, 0);
      assert.ok(!JSON.stringify(decision).includes(enChunk.chunkId));
    }
  });

  it('PA/HI answers abstain on English-only or mixed-language grounding', () => {
    const paOnEnglish = decideRagAnswer({
      ...enBase,
      language: 'pa',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕੀਤਾ ਗਿਆ। [[cite:syn-en-1]]',
    });
    assert.equal(paOnEnglish.decision, 'abstain');
    assert.deepEqual(paOnEnglish.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);
    assert.equal(paOnEnglish.abstentionMessage, RAG_ABSTENTION_MESSAGES.pa);
    assert.equal(paOnEnglish.counts.verifiedCitations, 0);

    const hiOnEnglish = decideRagAnswer({
      ...enBase,
      language: 'hi',
      answerText: 'एक संकीर्ण प्रक्रियात्मक बिंदु दर्ज किया गया। [[cite:syn-en-1]]',
    });
    assert.equal(hiOnEnglish.decision, 'abstain');
    assert.deepEqual(hiOnEnglish.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);
    assert.equal(hiOnEnglish.abstentionMessage, RAG_ABSTENTION_MESSAGES.hi);

    // One same-language chunk does not cure a second, English-only citation:
    // no translation verification exists for the English-supported part.
    const mixed = decideRagAnswer({
      language: 'pa',
      provider: 'off',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਨੁਕਤਾ ਦਰਜ ਹੈ। [[cite:syn-pa-1]] [[cite:syn-en-1]]',
      citations: [cite(paChunk), cite(enChunk)],
      chunks: [paChunk, enChunk],
    });
    assert.equal(mixed.decision, 'abstain');
    assert.deepEqual(mixed.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);

    // A chunk with no language metadata is English grounding, never PA/HI.
    const { language: _language, ...unlabelled } = enChunk;
    const unlabelledPa = decideRagAnswer({
      ...enBase,
      language: 'pa',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਨੁਕਤਾ ਦਰਜ ਹੈ। [[cite:syn-en-1]]',
      chunks: [unlabelled],
    });
    assert.equal(unlabelledPa.decision, 'abstain');
    assert.deepEqual(unlabelledPa.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);
  });

  it('allows PA/HI answers grounded in same-language chunks and script', () => {
    const pa = decideRagAnswer({
      language: 'pa',
      provider: 'off',
      answerText: 'ਇੱਕ ਸੰਕੀਰਨ ਪ੍ਰਕਿਰਿਆਤਮਕ ਨੁਕਤਾ ਦਰਜ ਕੀਤਾ ਗਿਆ। [[cite:syn-pa-1]]',
      citations: [cite(paChunk)],
      chunks: [paChunk],
    });
    assert.equal(pa.decision, 'allow');
    assert.equal(pa.counts.verifiedCitations, 1);

    const hi = decideRagAnswer({
      language: 'hi',
      provider: 'off',
      answerText: 'एक संकीर्ण प्रक्रियात्मक बिंदु दर्ज किया गया। [[cite:syn-hi-1]]',
      citations: [cite(hiChunk)],
      chunks: [hiChunk],
    });
    assert.equal(hi.decision, 'allow');
    assert.equal(hi.counts.verifiedCitations, 1);
  });

  it('abstains when a PA/HI answer is not actually in Gurmukhi/Devanagari', () => {
    const paLatin = decideRagAnswer({
      language: 'pa',
      provider: 'off',
      answerText: 'A narrow point was recorded. [[cite:syn-pa-1]]',
      citations: [cite(paChunk)],
      chunks: [paChunk],
    });
    assert.equal(paLatin.decision, 'abstain');
    assert.deepEqual(paLatin.reasonCodes, ['ANSWER_SCRIPT_MISMATCH']);
    assert.equal(paLatin.abstentionMessage, RAG_ABSTENTION_MESSAGES.pa);

    const hiLatin = decideRagAnswer({
      language: 'hi',
      provider: 'off',
      answerText: 'A narrow point was recorded. [[cite:syn-hi-1]]',
      citations: [cite(hiChunk)],
      chunks: [hiChunk],
    });
    assert.equal(hiLatin.decision, 'abstain');
    assert.deepEqual(hiLatin.reasonCodes, ['ANSWER_SCRIPT_MISMATCH']);
  });

  it('uncited quarantined canary chunks neither leak nor change the decision', () => {
    const canaries = makeSyntheticPrivacyCanaries('rag-policy');
    const withCanaries = {
      ...enBase,
      chunks: [enChunk, ...canaries.map(canaryRetrievedChunk)],
    };
    const baseline = decideRagAnswer(enBase);
    const seeded = decideRagAnswer(withCanaries);
    assert.equal(seeded.decision, 'allow');
    assert.deepEqual(seeded, baseline);
    assert.equal(checkOutputInvariance(baseline, seeded).ok, true);
    assert.equal(scanForCanaryLeaks(seeded, canaries).ok, true);
  });

  it('is deterministic: identical input yields a byte-identical decision', () => {
    assert.equal(
      JSON.stringify(decideRagAnswer(enBase)),
      JSON.stringify(decideRagAnswer(enBase)),
    );
    const refused = { ...enBase, citations: [{ ...cite(enChunk), paragraph: 99 }] };
    assert.equal(
      JSON.stringify(decideRagAnswer(refused)),
      JSON.stringify(decideRagAnswer(refused)),
    );
  });
});

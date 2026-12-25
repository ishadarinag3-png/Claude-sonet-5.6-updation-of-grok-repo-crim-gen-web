import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeQuoteText,
  verifyAnswerCitations,
} from '../../lib/rag-citation-verification';
import { RAG_ABSTENTION_MESSAGES } from '../../lib/rag-grounding';

// Synthetic fixtures only. No real judgment, citation, corpus or provider.
const canonical =
  'Synthetic opening. The synthetic court recorded a narrow\nprocedural point. Synthetic closing.';
const chunkText = 'The synthetic court recorded a narrow\nprocedural point.';
const start = canonical.indexOf('The synthetic');
const chunk = {
  chunkId: 'syn-chunk-1',
  judgmentId: 'syn-judgment-1',
  citation: '[Synthetic Citation]',
  paragraph: 12,
  page: 4,
  language: 'en',
  text: chunkText,
  canonicalText: canonical,
  charStart: start,
  charEnd: start + chunkText.length,
  authenticationLevel: 'B',
  quarantined: false,
  treatment: 'no_negative_treatment_found',
  treatmentEvidenceCount: 0,
};
const citation = {
  chunkId: 'syn-chunk-1',
  judgmentId: 'syn-judgment-1',
  paragraph: 12,
  page: 4,
  citation: '[Synthetic Citation]',
  quote: 'recorded a narrow procedural point',
};
const base = {
  language: 'en',
  provider: 'off',
  answerText: 'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
  citations: [citation],
  chunks: [chunk],
};

describe('verifyAnswerCitations', () => {
  it('verifies chunk id, judgment id, paragraph, page and normalised quote', () => {
    const result = verifyAnswerCitations(base);
    assert.equal(result.status, 'verified');
    assert.deepEqual(result.errors, []);
    assert.equal(result.resolvedCitations[0].chunkId, 'syn-chunk-1');
    assert.equal(result.resolvedCitations[0].judgmentId, 'syn-judgment-1');
    assert.equal(result.resolvedCitations[0].page, 4);
    assert.equal(result.translationVerified, false);
  });

  it('normalises whitespace, NBSP and smart punctuation but not case', () => {
    assert.equal(normalizeQuoteText('  a\u00a0“b”\n c—d  '), 'a "b" c-d');
    const ok = verifyAnswerCitations({
      ...base,
      citations: [{ ...citation, quote: 'recorded  a narrow\nprocedural point' }],
    });
    assert.equal(ok.status, 'verified');
    const wrongCase = verifyAnswerCitations({
      ...base,
      citations: [{ ...citation, quote: 'Recorded A Narrow Procedural Point' }],
    });
    assert.equal(wrongCase.status, 'refused');
  });

  it('refuses fabricated chunk, wrong judgment, paragraph, page or citation', () => {
    for (const bad of [
      { ...citation, chunkId: 'invented' },
      { ...citation, judgmentId: 'syn-judgment-999' },
      { ...citation, paragraph: 99 },
      { ...citation, page: 9 },
      { ...citation, citation: '[Invented Citation]' },
      { ...citation, quote: 'words never retrieved' },
    ]) {
      const text = `Claim. [[cite:${bad.chunkId}]]`;
      const result = verifyAnswerCitations({ ...base, answerText: text, citations: [bad] });
      assert.equal(result.status, 'refused', JSON.stringify(bad));
      assert.equal(result.resolvedCitations.length, 0);
      assert.equal(result.abstentionMessage, RAG_ABSTENTION_MESSAGES.en);
    }
  });

  it('refuses a claimed page when the chunk carries no page metadata', () => {
    const { page: _page, ...noPage } = chunk;
    const result = verifyAnswerCitations({ ...base, chunks: [noPage] });
    assert.equal(result.status, 'refused');
    assert.ok(result.errors.some((e) => e.code === 'PAGE_UNVERIFIABLE'));
  });

  it('rejects Level D and quarantined chunks even when otherwise exact', () => {
    for (const badChunk of [
      { ...chunk, authenticationLevel: 'D' },
      { ...chunk, quarantined: true },
    ]) {
      const result = verifyAnswerCitations({ ...base, chunks: [badChunk] });
      assert.equal(result.status, 'refused');
      assert.ok(result.errors.some((e) => e.code === 'QUARANTINED_CHUNK'));
    }
  });

  it('requires every inline marker to resolve and every citation to be anchored', () => {
    const orphanMarker = verifyAnswerCitations({
      ...base,
      answerText: 'Claim. [[cite:syn-chunk-1]] [[cite:syn-chunk-2]]',
    });
    assert.equal(orphanMarker.status, 'refused');
    assert.ok(orphanMarker.errors.some((e) => e.code === 'UNRESOLVED_CITATION_MARKER'));

    const unanchored = verifyAnswerCitations({ ...base, answerText: 'Claim with no marker.' });
    assert.equal(unanchored.status, 'refused');
    assert.ok(unanchored.errors.some((e) => e.code === 'CITATION_NOT_ANCHORED'));

    const malformed = verifyAnswerCitations({ ...base, answerText: 'Claim. [[cite:]]' });
    assert.equal(malformed.status, 'refused');
  });

  it('abstains with no citations/chunks and refuses when provider is not off', () => {
    const none = verifyAnswerCitations({ ...base, citations: [], chunks: [], answerText: 'Claim.' });
    assert.equal(none.status, 'abstain');
    const provider = verifyAnswerCitations({ ...base, provider: 'external' });
    assert.equal(provider.status, 'refused');
    assert.ok(provider.errors.some((e) => e.code === 'PROVIDER_NOT_OFF'));
  });

  it('verifies quote canonical offsets and refuses offsets outside the chunk', () => {
    const qStart = canonical.indexOf('recorded');
    const ok = verifyAnswerCitations({
      ...base,
      citations: [{
        ...citation,
        quote: 'recorded a narrow procedural point',
        quoteCharStart: qStart,
        quoteCharEnd: qStart + 'recorded a narrow\nprocedural point'.length,
      }],
    });
    assert.equal(ok.status, 'verified');
    const outside = verifyAnswerCitations({
      ...base,
      citations: [{ ...citation, quoteCharStart: 0, quoteCharEnd: 9 }],
    });
    assert.equal(outside.status, 'refused');
    assert.ok(outside.errors.some((e) => e.code === 'QUOTE_OFFSET_MISMATCH'));
  });

  it('PA/HI answers verify quotes against source text only; translation is never claimed', () => {
    for (const language of ['pa', 'hi'] as const) {
      const ok = verifyAnswerCitations({ ...base, language });
      assert.equal(ok.status, 'verified');
      assert.equal(ok.translationVerified, false);
      const translatedQuote = verifyAnswerCitations({
        ...base,
        language,
        citations: [{ ...citation, quote: 'ਅਨੁਵਾਦਿਤ ਹਵਾਲਾ', quoteLanguage: language }],
      });
      assert.equal(translatedQuote.status, 'refused');
      assert.ok(
        translatedQuote.errors.some((e) => e.code === 'TRANSLATED_QUOTE_NOT_VERIFIABLE')
      );
      const abstain = verifyAnswerCitations({
        ...base, language, citations: [], chunks: [], answerText: 'Claim.',
      });
      assert.equal(abstain.abstentionMessage, RAG_ABSTENTION_MESSAGES[language]);
    }
  });

  it('fails closed on malformed unknown input and duplicate chunk ids', () => {
    for (const bad of [null, 'x', { ...base, citations: 'no' }, { ...base, chunks: [{}] }]) {
      assert.equal(verifyAnswerCitations(bad).status, 'refused');
    }
    const dup = verifyAnswerCitations({ ...base, chunks: [chunk, chunk] });
    assert.equal(dup.status, 'refused');
    assert.ok(dup.errors.some((e) => e.code === 'DUPLICATE_CHUNK_ID'));
  });

  it('still applies grounding gates: chunk offsets, injection, treatment overclaim', () => {
    const offset = verifyAnswerCitations({ ...base, chunks: [{ ...chunk, charStart: 0 }] });
    assert.equal(offset.status, 'refused');
    const overclaim = verifyAnswerCitations({
      ...base,
      answerText: 'This is officially verified good law. [[cite:syn-chunk-1]]',
    });
    assert.equal(overclaim.status, 'refused');
  });
});

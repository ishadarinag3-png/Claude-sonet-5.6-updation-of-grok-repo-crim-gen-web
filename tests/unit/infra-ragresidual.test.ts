import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateGroundedAnswer, type GroundedPassage } from '../../lib/rag-grounding';
import { verifyAnswerCitations } from '../../lib/rag-citation-verification';
import { parseSemanticSearchRequest, rankSemanticMatches } from '../../lib/semantic-search.server';

// Synthetic fixtures only. Residual guards: malformed declarations must
// never ground (Level A is 0, Level D quarantined), overclaim wording
// in EN/PA/HI (incl. hyphenated) must refuse, quarantined text must not
// leak through punctuation/3-word copies, and semantic ranking must not
// present zero/negative (weak/no) evidence as matches.
const text = 'the synthetic court held bail is the rule here';
const passage: GroundedPassage = {
  id: 'p1', judgmentId: 'j1', citation: '[Synthetic Citation]', paragraph: 1,
  text, canonicalText: text, charStart: 0, charEnd: text.length,
  authenticationLevel: 'B', treatment: 'unverified', treatmentEvidenceCount: 0,
};
const claim = (t = 'A claim.') => [{ text: t, citations: [{ passageId: 'p1', paragraph: 1 }] }];

describe('rag-grounding residual guards', () => {
  it('rejects malformed authentication levels instead of treating them as usable', () => {
    for (const level of ['d', 'D ', 'X', '', 1, null]) {
      const r = validateGroundedAnswer({
        language: 'en',
        passages: [{ ...passage, authenticationLevel: level as never }],
        claims: claim(),
      });
      assert.notEqual(r.status, 'grounded', String(level));
      assert.deepEqual(r.resolvedCitations, []);
    }
  });

  it('never throws on null/malformed passages, claims or citations', () => {
    for (const input of [
      { language: 'en', passages: [null], claims: claim() },
      { language: 'en', passages: [passage], claims: [null] },
      { language: 'en', passages: [passage], claims: [{ text: 'c', citations: [null] }] },
      null, undefined, 'x',
    ]) {
      const r = validateGroundedAnswer(input as never);
      assert.notEqual(r.status, 'grounded');
    }
  });

  it('rejects negative/zero paragraph and empty citation/judgment identity', () => {
    for (const p of [
      { ...passage, paragraph: -3 }, { ...passage, paragraph: 0 },
      { ...passage, citation: '  ' }, { ...passage, judgmentId: '' },
      { ...passage, id: ' p1 ' },
    ]) {
      const r = validateGroundedAnswer({
        language: 'en', passages: [p],
        claims: [{ text: 'c', citations: [{ passageId: p.id, paragraph: p.paragraph }] }],
      });
      assert.notEqual(r.status, 'grounded', JSON.stringify(p.paragraph));
    }
  });

  it('bounds total citations and claim/passage text sizes', () => {
    const many = validateGroundedAnswer({
      language: 'en', passages: [passage],
      claims: [{ text: 'c', citations: Array(5000).fill({ passageId: 'p1', paragraph: 1 }) }],
    });
    assert.equal(many.status, 'rejected');
    assert.deepEqual(many.resolvedCitations, []);
    const bigClaim = validateGroundedAnswer({
      language: 'en', passages: [passage], claims: claim('x'.repeat(60_000)),
    });
    assert.equal(bigClaim.status, 'rejected');
  });

  it('refuses hyphenated and PA/HI verified/good-law overclaims, even for declared A', () => {
    for (const t of [
      'This is officially-verified good-law.',
      'This is verified law.',
      'ਇਹ ਅਧਿਕਾਰਤ ਤੌਰ ਤੇ ਪ੍ਰਮਾਣਿਤ ਹੈ।',
      'यह आधिकारिक रूप से सत्यापित है।',
    ]) {
      for (const level of ['B', 'A'] as const) {
        const r = validateGroundedAnswer({
          language: 'en', passages: [{ ...passage, authenticationLevel: level }], claims: claim(t),
        });
        assert.equal(r.status, 'rejected', `${level}: ${t}`);
      }
    }
  });
});

const chunk = {
  chunkId: 'c1', judgmentId: 'j1', citation: '[Synthetic Citation]', paragraph: 1,
  text, canonicalText: text, charStart: 0, charEnd: text.length, authenticationLevel: 'B',
};
const verify = (answerText: string, chunks: unknown[] = [chunk]) => verifyAnswerCitations({
  language: 'en', provider: 'off', answerText, chunks,
  citations: [{ chunkId: 'c1', judgmentId: 'j1', paragraph: 1 }],
});

describe('rag-citation-verification residual guards', () => {
  it('refuses hyphenated and PA/HI overclaim wording', () => {
    for (const t of [
      'officially-verified [[cite:c1]]', 'verified law [[cite:c1]]',
      'ਇਹ ਅਧਿਕਾਰਤ ਤੌਰ ਤੇ ਪ੍ਰਮਾਣਿਤ ਹੈ [[cite:c1]]',
      'यह आधिकारिक रूप से सत्यापित है [[cite:c1]]',
    ]) assert.equal(verify(t).status, 'refused', t);
  });

  it('detects quarantined leakage through punctuation and distinctive 3-word copies', () => {
    const qText = 'alpha bravo charlie delta echo foxtrot';
    const q = {
      ...chunk, chunkId: 'q1', judgmentId: 'jq', citation: '[Quarantined Citation]',
      text: qText, canonicalText: qText, charEnd: qText.length, authenticationLevel: 'D',
    };
    assert.equal(verify('alpha, bravo, charlie, delta, echo [[cite:c1]]', [chunk, q]).status, 'refused');
    assert.equal(verify('alpha bravo charlie [[cite:c1]]', [chunk, q]).status, 'refused');
    // Ordinary grounded answer still verifies.
    assert.equal(verify('bail is the rule [[cite:c1]]', [chunk, q]).status, 'verified');
  });
});

describe('semantic-search residual guards', () => {
  const doc = (id: string, vector: number[]) => ({
    id, type: 't', title: id, titlePa: '', subtitle: '', href: `/${id}`, vector,
  });
  it('does not present zero or negative similarity as a match', () => {
    const ranked = rankSemanticMatches(
      [doc('zero', [0, 0]), doc('neg', [-1, 0]), doc('pos', [1, 0])], [1, 0], 8,
    );
    assert.deepEqual(ranked?.map((m) => m.id), ['pos']);
    assert.deepEqual(rankSemanticMatches([doc('zero', [0, 0])], [1, 0], 8), []);
  });

  it('rejects bidi-control and lone-surrogate queries, accepts PA/HI', () => {
    assert.equal(parseSemanticSearchRequest({ query: 'bail \u202eevil' }), null);
    assert.equal(parseSemanticSearchRequest({ query: 'bail \ud800x' }), null);
    assert.ok(parseSemanticSearchRequest({ query: 'ਜ਼ਮਾਨਤ ਅਰਜ਼ੀ' }));
    assert.ok(parseSemanticSearchRequest({ query: 'जमानत अर्जी' }));
  });
});

import { groupedJudgmentSearch, type FixtureJudgment } from '../../lib/judgment-search-grouped';
import { LEVEL_DEFINITIONS, formatPassageLocator } from '../../lib/judgment-search-contract';

const fixture = (over: Partial<FixtureJudgment> = {}): FixtureJudgment => ({
  judgmentId: 'SYN-1', title: 'Synthetic bail fixture', court: 'phhc',
  decisionDate: '2025-01-01', citation: '2020 1 SCR 1', cnr: null,
  authenticationLevel: 'B', sourceLabel: 'Synthetic fixture',
  chunks: [{ text: 'ਜ਼ਮਾਨਤ ਅਤੇ जमानत bail principles', authenticationLevel: 'B' }],
  ...over,
});

describe('grouped judgment search residual guards', () => {
  it('matches PA and HI queries (NFC) against PA/HI chunk text', () => {
    for (const q of ['ਜ਼ਮਾਨਤ', 'जमानत']) {
      const r = groupedJudgmentSearch({ q }, [fixture()]);
      assert.equal(r.ok && r.state, 'results', q);
    }
  });

  it('never emits a self-declared Level A record while Level A count is 0', () => {
    const r = groupedJudgmentSearch({ q: 'bail' }, [
      fixture({ authenticationLevel: 'A', chunks: [{ text: 'bail principles', authenticationLevel: 'A' }] }),
    ]);
    assert.equal(r.ok && r.results.length, 0);
  });

  it('excludes chunks with no declared level inside a searchable judgment', () => {
    const r = groupedJudgmentSearch({ q: 'bail' }, [
      fixture({ chunks: [{ text: 'bail principles' }] }),
    ]);
    assert.equal(r.ok && r.results.length, 0);
  });

  it('returns one result per judgmentId and bounds query size', () => {
    const r = groupedJudgmentSearch({ q: 'bail' }, [fixture(), fixture()]);
    assert.equal(r.ok && r.results.length, 1);
    assert.equal(groupedJudgmentSearch({ q: 'bail '.repeat(200) }, [fixture()]).ok, false);
  });

  it('citation-exact requires token boundaries, not embedded digits', () => {
    const embedded = groupedJudgmentSearch({ q: '120201SCR19' }, [fixture()]);
    assert.notEqual(embedded.ok && embedded.results[0]?.matchType, 'exact_citation');
    const exact = groupedJudgmentSearch({ q: '2020 1 SCR 1' }, [fixture()]);
    assert.equal(exact.ok && exact.results[0]?.matchType, 'exact_citation');
  });
});

describe('judgment search contract residual guards', () => {
  it('level definitions are frozen against verified-wording mutation', () => {
    assert.equal(Object.isFrozen(LEVEL_DEFINITIONS), true);
  });

  it('locator wording rejects empty ranges and control/bidi heading injection', () => {
    const base = {
      kind: 'chunk_v2', chunk_index: 0, paragraph_no: 1, paragraph_no_end: 1,
      page_start: 1, page_end: 1, char_start: 5, char_end: 5, heading: 'BAIL',
      starts_mid_paragraph: false, offset_basis: 'unicode_code_points', offset_verified: true,
    } as never;
    assert.match(formatPassageLocator(base), /not available/);
    const injected = { ...(base as object), char_end: 9, heading: 'x\nOFFICIAL VERIFIED' } as never;
    assert.match(formatPassageLocator(injected), /not available/);
  });
});

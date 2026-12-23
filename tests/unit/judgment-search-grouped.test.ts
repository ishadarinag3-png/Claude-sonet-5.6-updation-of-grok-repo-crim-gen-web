import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupedJudgmentSearch,
  LEVEL_A_COUNT,
  type FixtureJudgment,
} from '../../lib/judgment-search-grouped';
import { formatPassageLocator } from '../../lib/judgment-search-contract';

function synthetic(overrides: Partial<FixtureJudgment>): FixtureJudgment[] {
  return [{
    judgmentId: 'SYNTH-1',
    title: 'Synthetic sample record',
    court: 'phhc',
    decisionDate: '2025-06-01',
    citation: null,
    cnr: null,
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    chunks: [{ text: 'Synthetic passage about bail.' }],
    ...overrides,
  }];
}
const v2Locator = (char_start: number, char_end: number) => ({
  chunk_index: 0,
  paragraph_no: null,
  paragraph_no_end: null,
  page_start: null,
  page_end: null,
  char_start,
  char_end,
  heading: null,
  starts_mid_paragraph: false,
  offset_basis: 'unicode_code_points' as const,
});

describe('Grouped judgment search prototype', () => {
  it('groups by judgment with best passage and honest Level B label', () => {
    const r = groupedJudgmentSearch({ q: 'bail anticipatory' });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.state, 'results');
    assert.equal(new Set(r.results.map((x) => x.judgmentId)).size, r.results.length);
    assert.match(r.levelBDefinition, /not yet matched/);
    assert.match(r.levelBDefinition, /Not official-verified/);
    assert.equal(LEVEL_A_COUNT, 0);
    assert.ok(r.results.every((x) => x.officialVerifiedBadge === false));
    assert.ok(r.results.every((x) => x.fixture === true));
  });

  it('exact citation and CNR rank first', () => {
    const c = groupedJudgmentSearch({ q: '[2099] 1 S.C.R. 1' });
    assert.equal(c.ok && c.results[0]?.matchType, 'exact_citation');
    const n = groupedJudgmentSearch({ q: 'PHHC999999999998' });
    assert.equal(n.ok && n.results[0]?.matchType, 'exact_cnr');
  });

  it('quarantined Level D never leaks, even on exact CNR', () => {
    const r = groupedJudgmentSearch({ q: 'bail quashing secret quarantined' });
    assert.equal(r.ok, true);
    if (r.ok) assert.ok(!r.results.some((x) => x.judgmentId.includes('QUARANTINED')));
    const exact = groupedJudgmentSearch({ q: 'PHHC999999999999' });
    assert.equal(exact.ok && exact.state, 'empty');
  });

  it('filters by court, date and level; Level D filter is an error', () => {
    const r = groupedJudgmentSearch({ q: 'quashing', court: 'phhc', dateFrom: '2025-01-01', dateTo: '2025-12-31', level: 'B' });
    assert.equal(r.ok && r.results.length, 1);
    const bad = groupedJudgmentSearch({ q: 'bail', level: 'D' as never });
    assert.equal(bad.ok, false);
    assert.equal(bad.state, 'error');
  });

  it('empty/abstain is distinct from error', () => {
    const empty = groupedJudgmentSearch({ q: 'zxqvbnm nonexistent' });
    assert.equal(empty.ok, true);
    if (empty.ok) { assert.equal(empty.state, 'empty'); assert.equal(empty.abstain, true); }
    const err = groupedJudgmentSearch({ q: '' });
    assert.equal(err.ok, false);
    assert.equal(err.state, 'error');
    assert.ok(!('results' in err));
  });

  it('never exposes full text fields', () => {
    const r = groupedJudgmentSearch({ q: 'bail' });
    assert.equal(r.ok, true);
    if (r.ok) assert.ok(r.results.every((x) => !('fullText' in x) && x.bestPassage.length < 300));
    const json = JSON.stringify(r);
    assert.ok(!json.includes('canonicalText'));
    assert.ok(!json.includes('heading.')); // canonical-only prefix never serialised
  });

  it('verified v2 chunk carries pilot locator fields and UTF-16 highlight', () => {
    const r = groupedJudgmentSearch({ q: 'bail anticipatory' });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const top = r.results[0];
    assert.deepEqual(top.locator, {
      kind: 'chunk_v2',
      chunk_index: 0,
      paragraph_no: 2,
      paragraph_no_end: 2,
      page_start: 2,
      page_end: 3,
      char_start: 0,
      char_end: 104,
      heading: 'BAIL PRINCIPLES',
      starts_mid_paragraph: false,
      offset_basis: 'unicode_code_points',
      offset_verified: true,
    });
    // Astral emoji before "bail": cp [19,23) -> utf16 [20,24).
    assert.deepEqual(top.highlight_utf16, { start: 20, end: 24 });
    assert.equal(top.bestPassage.slice(20, 24), 'bail');
    assert.match(formatPassageLocator(top.locator), /Para 2 \(as printed\)/);
    assert.match(formatPassageLocator(top.locator), /PDF pages 2–3/);
  });

  it('PHHC v2 locator: para range, PDF pages, mid-paragraph wording', () => {
    const r = groupedJudgmentSearch({ q: 'quashing' });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const loc = r.results[0].locator;
    assert.equal(loc.kind, 'chunk_v2');
    if (loc.kind !== 'chunk_v2') return;
    assert.equal(loc.paragraph_no, 12);
    assert.equal(loc.paragraph_no_end, 13);
    assert.equal(loc.char_start, 39);
    assert.equal(loc.starts_mid_paragraph, true);
    const wording = formatPassageLocator(loc);
    assert.match(wording, /Paras 12–13 \(as printed\)/);
    assert.match(wording, /PDF pages 3–4/);
    assert.match(wording, /begins mid-paragraph/);
    const h = r.results[0].highlight_utf16!;
    assert.equal(r.results[0].bestPassage.slice(h.start, h.end), 'quashing');
  });

  it('legacy chunk: locator fields absent, no fabricated highlight', () => {
    const r = groupedJudgmentSearch({ q: 'proportionate punitive' });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const top = r.results[0];
    assert.deepEqual(top.locator, { kind: 'legacy_unlocated' });
    assert.ok(!('char_start' in top.locator));
    assert.ok(!('paragraph_no' in top.locator));
    assert.ok(!('highlight_utf16' in top));
    assert.match(formatPassageLocator(top.locator), /not available/);
    const roundTripped = JSON.parse(JSON.stringify(top));
    assert.ok(!('char_start' in roundTripped.locator));
    assert.ok(!('highlight_utf16' in roundTripped));
  });

  it('Level D chunk data never appears in serialised response', () => {
    const r = groupedJudgmentSearch({ q: 'secret quarantined' });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.state, 'empty');
    const json = JSON.stringify(r);
    assert.ok(!json.includes('secret'));
    assert.ok(!json.includes('QUARANTINED'));
    assert.ok(!json.includes('PHHC999999999999'));
  });

  it('v2 chunk with null paragraph/page/heading is valid and omits segments', () => {
    const text = 'Synthetic passage about bail.';
    const corpus = synthetic({
      canonicalTextInternalOnly: `prefix ${text}`,
      chunks: [{ text, authenticationLevel: 'B', locator: v2Locator(7, 7 + text.length) }],
    });
    const r = groupedJudgmentSearch({ q: 'bail' }, corpus);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.results[0].locator.kind, 'chunk_v2');
    assert.equal(
      formatPassageLocator(r.results[0].locator),
      'Location in judgment not available for this passage.'
    );
  });

  it('offset/text mismatch on sole match is integrity error, not empty', () => {
    const text = 'Synthetic passage about bail.';
    const corpus = synthetic({
      canonicalTextInternalOnly: `prefix ${text}`,
      // char_end one too far: slice !== chunk text.
      chunks: [{ text, authenticationLevel: 'B', locator: v2Locator(7, 8 + text.length) }],
    });
    const r = groupedJudgmentSearch({ q: 'bail' }, corpus);
    assert.equal(r.ok, false);
    assert.equal(r.state, 'error');
    assert.ok(!('results' in r));
  });

  it('tampered chunk excluded when a valid chunk also matches; non-matching tamper stays empty', () => {
    const good = 'Synthetic passage about bail.';
    const bad = 'Another bail passage with wrong offsets.';
    const corpus = synthetic({
      canonicalTextInternalOnly: good,
      chunks: [
        { text: bad, authenticationLevel: 'B', locator: v2Locator(0, bad.length) },
        { text: good, authenticationLevel: 'B', locator: v2Locator(0, good.length) },
      ],
    });
    const r = groupedJudgmentSearch({ q: 'bail' }, corpus);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.results[0].bestPassage, good);

    const noMatch = groupedJudgmentSearch({ q: 'zxqvbnm' }, corpus);
    assert.equal(noMatch.ok, true);
    if (noMatch.ok) assert.equal(noMatch.state, 'empty');
  });

  it('chunk-level Level D inside a Level B judgment is quarantined', () => {
    const corpus = synthetic({
      canonicalTextInternalOnly: 'Synthetic secret bail passage.',
      chunks: [{
        text: 'Synthetic secret bail passage.',
        authenticationLevel: 'D',
        locator: v2Locator(0, 30),
      }],
    });
    const r = groupedJudgmentSearch({ q: 'bail secret' }, corpus);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.state, 'empty');
      assert.ok(!JSON.stringify(r).includes('secret'));
    }
  });

  it('partial/corrupt v2 metadata is rejected, not repaired', () => {
    const text = 'Synthetic passage about bail.';
    const corpus = synthetic({
      canonicalTextInternalOnly: text,
      chunks: [{
        text,
        authenticationLevel: 'B',
        locator: { ...v2Locator(0, text.length), page_start: 3, page_end: null },
      }],
    });
    const r = groupedJudgmentSearch({ q: 'bail' }, corpus);
    assert.equal(r.ok, false);
    assert.equal(r.state, 'error');
  });
});

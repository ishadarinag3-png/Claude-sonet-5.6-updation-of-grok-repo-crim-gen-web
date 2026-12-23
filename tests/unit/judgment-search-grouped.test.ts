import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupedJudgmentSearch, LEVEL_A_COUNT } from '../../lib/judgment-search-grouped';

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
  });
});

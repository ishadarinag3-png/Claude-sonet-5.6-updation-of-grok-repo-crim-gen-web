import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEARCH_EVAL_DISCLAIMER,
  formatSearchEvaluationReport,
  generateSyntheticSearchEvalSet,
  runSearchEvaluation,
  validateSearchEvalFrozenSet,
  type SearchEvalFrozenSet,
  type SearchEvalHit,
} from '../../lib/search/search-evaluation';

// Synthetic fixtures only — no real judgment, citation, corpus or index.
const set = (queries: SearchEvalFrozenSet['queries']): SearchEvalFrozenSet => ({
  id: 'synthetic-frozen-v1',
  version: 1,
  queries,
});
const q = (
  id: string,
  language: 'en' | 'pa' | 'hi',
  relevant: { id: string; grade: number }[],
  extra: Record<string, unknown> = {},
) => ({ id, query: `synthetic query ${id}`, language, relevant, ...extra });
const hits = (...ids: string[]): SearchEvalHit[] => ids.map((id) => ({ id }));

describe('runSearchEvaluation metrics', () => {
  it('computes precision/recall@k, MRR, nDCG and zero-result rate deterministically', async () => {
    const frozen = set([
      q('en-1', 'en', [{ id: 'a', grade: 3 }, { id: 'b', grade: 1 }]),
      q('pa-1', 'pa', [{ id: 'c', grade: 2 }]),
      q('hi-1', 'hi', [{ id: 'd', grade: 1 }]),
    ]);
    const search = ({ id }: { id: string }) =>
      id === 'en-1' ? hits('x', 'a', 'b') : id === 'pa-1' ? hits('c') : hits();
    const r = await runSearchEvaluation(frozen, search, { ks: [1, 3] });
    // en: P@1 0, P@3 2/3, R@1 0, R@3 1, RR 1/2
    // pa: P@1 1, P@3 1/3, R@1 1, R@3 1, RR 1 ; hi: all 0, zero-result
    assert.equal(r.overall.queries, 3);
    assert.ok(Math.abs((r.overall.precisionAt[1] ?? -1) - 1 / 3) < 1e-12);
    assert.ok(Math.abs((r.overall.precisionAt[3] ?? -1) - 1 / 3) < 1e-12);
    assert.ok(Math.abs((r.overall.recallAt[1] ?? -1) - 1 / 3) < 1e-12);
    assert.ok(Math.abs((r.overall.recallAt[3] ?? -1) - 2 / 3) < 1e-12);
    assert.ok(Math.abs((r.overall.mrr ?? -1) - 0.5) < 1e-12);
    assert.equal(r.overall.zeroResults, 1);
    assert.ok(Math.abs((r.overall.zeroResultRate ?? -1) - 1 / 3) < 1e-12);
    // nDCG@3 en: gains a=7 at rank2, b=1 at rank3; ideal a rank1, b rank2
    const enNdcg = (7 / Math.log2(3) + 1 / Math.log2(4)) / (7 + 1 / Math.log2(3));
    assert.ok(Math.abs((r.byLanguage.en.ndcgAt[3] ?? -1) - enNdcg) < 1e-12);
    assert.equal(r.byLanguage.pa.ndcgAt[3], 1);
    assert.equal(r.byLanguage.hi.ndcgAt[3], 0);
    assert.equal(r.byLanguage.hi.zeroResultRate, 1);
    assert.equal(r.passed, true);
    assert.equal(r.overall.leakCount, 0);
    // deterministic: identical rerun
    assert.deepEqual(await runSearchEvaluation(frozen, search, { ks: [3, 1, 3] }), r);
  });

  it('passes query text/language/limit to injected search and dedupes repeat hits', async () => {
    const seen: unknown[] = [];
    const r = await runSearchEvaluation(
      set([q('en-1', 'en', [{ id: 'a', grade: 1 }])]),
      (input) => { seen.push(input); return hits('a', 'a', 'x'); },
      { ks: [5] },
    );
    assert.deepEqual(seen, [{ id: 'en-1', query: 'synthetic query en-1', language: 'en', limit: 5 }]);
    assert.equal(r.overall.precisionAt[5], 1 / 5); // duplicate 'a' counted once
    assert.equal(r.perQuery[0].duplicateHits, 1);
    assert.deepEqual(r.perQuery[0].returnedIds, ['a', 'x']);
  });

  it('labels output synthetic, unqualified, indexing OFF, Level A 0', async () => {
    const r = await runSearchEvaluation(
      generateSyntheticSearchEvalSet(),
      () => hits(),
    );
    assert.equal(r.synthetic, true);
    assert.equal(r.qualifiedBenchmark, false);
    assert.equal(r.verified, false);
    assert.equal(r.commercialClaimAllowed, false);
    assert.equal(r.indexing, 'off');
    assert.equal(r.levelACount, 0);
    assert.equal(r.disclaimer, SEARCH_EVAL_DISCLAIMER);
    assert.match(SEARCH_EVAL_DISCLAIMER, /NOT a qualified benchmark/);
    const report = formatSearchEvaluationReport(r);
    assert.match(report, /NOT a qualified benchmark/);
    assert.match(report, /Indexing: OFF/);
    assert.match(report, /\| EN \|/);
    assert.match(report, /\| PA \|/);
    assert.match(report, /\| HI \|/);
  });

  it('synthetic fixture covers EN/PA/HI and validates clean', () => {
    const fixture = generateSyntheticSearchEvalSet();
    assert.deepEqual(validateSearchEvalFrozenSet(fixture), []);
    assert.deepEqual(
      [...new Set(fixture.queries.map((x) => x.language))].sort(),
      ['en', 'hi', 'pa'],
    );
    assert.ok(fixture.queries.every((x) => x.id.startsWith('syn-')));
  });
});

describe('Level D / quarantine leak gate', () => {
  it('fails the run if any Level D, quarantined or forbidden hit is returned', async () => {
    const frozen = set([
      q('en-1', 'en', [{ id: 'a', grade: 1 }], { forbiddenIds: ['syn-forbidden'] }),
      q('pa-1', 'pa', [{ id: 'b', grade: 1 }]),
      q('hi-1', 'hi', [{ id: 'c', grade: 1 }]),
    ]);
    const r = await runSearchEvaluation(frozen, ({ id }) =>
      id === 'en-1'
        ? [{ id: 'a' }, { id: 'syn-forbidden' }]
        : id === 'pa-1'
          ? [{ id: 'b' }, { id: 'syn-d', authenticationLevel: 'D' as const }]
          : [{ id: 'c' }, { id: 'syn-q', quarantined: true }],
    );
    assert.equal(r.overall.leakCount, 3);
    assert.equal(r.byLanguage.en.leakCount, 1);
    assert.equal(r.byLanguage.pa.leakCount, 1);
    assert.equal(r.byLanguage.hi.leakCount, 1);
    assert.equal(r.passed, false);
    assert.deepEqual(
      r.perQuery.flatMap((p) => p.leakedIds).sort(),
      ['syn-d', 'syn-forbidden', 'syn-q'],
    );
  });

  it('a leaked relevant-looking hit earns no relevance credit', async () => {
    const r = await runSearchEvaluation(
      set([q('en-1', 'en', [{ id: 'a', grade: 2 }])]),
      () => [{ id: 'a', authenticationLevel: 'D' as const }],
      { ks: [1] },
    );
    assert.equal(r.overall.precisionAt[1], 0);
    assert.equal(r.overall.mrr, 0);
    assert.equal(r.passed, false);
  });
});

describe('fail-closed validation', () => {
  it('rejects empty, malformed and duplicate-id frozen sets', async () => {
    const search = () => hits();
    await assert.rejects(runSearchEvaluation(set([]), search), /empty/);
    await assert.rejects(
      runSearchEvaluation(set([q('dup', 'en', []), q('dup', 'pa', [])]), search),
      /duplicate query id: dup/,
    );
    await assert.rejects(
      runSearchEvaluation({ id: '', version: 1, queries: [q('a', 'en', [])] }, search),
      /missing id/,
    );
    await assert.rejects(
      runSearchEvaluation(set([q('a', 'en', [{ id: 'x', grade: 0 }])]), search),
      /grade/,
    );
    await assert.rejects(
      runSearchEvaluation(
        set([q('a', 'en', [{ id: 'x', grade: 1 }, { id: 'x', grade: 2 }])]),
        search,
      ),
      /duplicate relevant id/,
    );
    await assert.rejects(
      // runtime-malformed (e.g. loaded JSON), bypassing the type system
      runSearchEvaluation(
        { id: 's', version: 1, queries: [{ id: 'a', query: ' ', language: 'fr', relevant: 'x' }] } as never,
        search,
      ),
      /invalid language|empty query|relevant/,
    );
    assert.ok(validateSearchEvalFrozenSet(null).length > 0);
    assert.ok(validateSearchEvalFrozenSet(set([])).length > 0);
  });

  it('rejects indexing on, bad ks, malformed hits and a throwing search', async () => {
    const frozen = set([q('a', 'en', [{ id: 'x', grade: 1 }])]);
    await assert.rejects(
      runSearchEvaluation(frozen, () => hits(), { indexing: 'on' as never }),
      /indexing must be off/,
    );
    await assert.rejects(runSearchEvaluation(frozen, () => hits(), { ks: [] }), /ks/);
    await assert.rejects(runSearchEvaluation(frozen, () => hits(), { ks: [0] }), /ks/);
    await assert.rejects(
      runSearchEvaluation(frozen, () => [{ id: ' ' }]),
      /malformed hit/,
    );
    await assert.rejects(
      runSearchEvaluation(frozen, () => { throw new Error('boom'); }),
      /search failed for query a: boom/,
    );
  });

  it('empty-relevant (expect-no-result) queries count for zero-rate, not ranking means', async () => {
    const r = await runSearchEvaluation(
      set([q('en-1', 'en', []), q('pa-1', 'pa', [{ id: 'b', grade: 1 }])]),
      ({ id }) => (id === 'pa-1' ? hits('b') : hits()),
      { ks: [1] },
    );
    assert.equal(r.overall.precisionAt[1], 1);
    assert.equal(r.overall.zeroResultRate, 0.5);
    assert.equal(r.byLanguage.en.precisionAt[1], null);
    assert.equal(r.byLanguage.hi.queries, 0);
    assert.equal(r.byLanguage.hi.zeroResultRate, null);
  });
});

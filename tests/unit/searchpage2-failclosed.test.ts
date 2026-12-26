import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  aggregateSearchFacets,
  assertSearchFacetNames,
  compareSearchPosition,
  decodeSearchCursor,
  encodeSearchCursor,
  isAfterCursorPosition,
  searchCursorFingerprint,
  SearchCursorError,
} from '../../lib/search/search-pagination.server';
import {
  groupedJudgmentSearch,
  FIXTURE_JUDGMENTS,
  type FixtureJudgment,
} from '../../lib/judgment-search-grouped';
import { formatPassageLocator } from '../../lib/judgment-search-contract';
import { evaluateSearchEvaluationGate } from '../../lib/search/search-evaluation-gate';
import { runSearchEvaluation } from '../../lib/search/search-evaluation';
import { validateOwnerEvalThresholdConfig } from '../../lib/eval-thresholds.server';

const SECRET = 's'.repeat(40);
const NOW = 1_800_000_000_000;
const POS = { score: 3, decisionDate: '2025-01-15', id: 'doc-1' };
const OPTS = { secret: SECRET, fingerprint: 'fp-1', nowMs: NOW };
const any = (v: unknown) => v as never;

/** Getter that returns `first` once, then `rest` forever. */
function flipping<T>(first: T, rest: T) {
  let n = 0;
  return { get: () => (++n === 1 ? first : rest) };
}

describe('search-pagination fail-closed residuals', () => {
  it('encode refuses malformed position/options instead of minting junk cursors', () => {
    for (const pos of [
      null, undefined, 'x', { ...POS, score: NaN }, { ...POS, score: Infinity },
      { ...POS, score: '3' }, { ...POS, decisionDate: '2025-99-99' },
      { ...POS, decisionDate: '2025-02-30' }, { ...POS, decisionDate: 20250115 },
      { ...POS, id: '' }, { ...POS, id: 7 }, { ...POS, id: 'x'.repeat(129) },
    ]) {
      assert.throws(() => encodeSearchCursor(any(pos), OPTS), SearchCursorError, JSON.stringify(pos));
    }
    for (const opts of [
      null, undefined, { ...OPTS, fingerprint: '' }, { ...OPTS, fingerprint: 7 },
      { ...OPTS, fingerprint: undefined }, { ...OPTS, nowMs: NaN },
      { ...OPTS, nowMs: 'now' }, { ...OPTS, nowMs: Infinity },
      { ...OPTS, ttlMs: '60000' }, { ...OPTS, ttlMs: NaN }, { ...OPTS, ttlMs: true },
      { ...OPTS, secret: 7 },
    ]) {
      assert.throws(() => encodeSearchCursor(POS, any(opts)), SearchCursorError, JSON.stringify(opts));
    }
    // Well-formed still round-trips.
    assert.deepEqual(decodeSearchCursor(encodeSearchCursor(POS, OPTS), OPTS), POS);
  });

  it('decode refuses NaN/string clock (expired cursor must not revive)', () => {
    const cursor = encodeSearchCursor(POS, OPTS);
    const later = NOW + 16 * 60_000;
    assert.throws(() => decodeSearchCursor(cursor, { ...OPTS, nowMs: later }), /expired/);
    for (const nowMs of [NaN, 'later', Infinity, undefined, null]) {
      assert.throws(
        () => decodeSearchCursor(cursor, any({ ...OPTS, nowMs })),
        SearchCursorError, String(nowMs));
    }
    assert.throws(() => decodeSearchCursor(cursor, any(null)), SearchCursorError);
    assert.throws(() => decodeSearchCursor(cursor, any({ ...OPTS, fingerprint: 7 })), SearchCursorError);
  });

  it('decode refuses signed-but-bogus payloads: extra keys, impossible date, far-future expiry', () => {
    const sign = (payload: Record<string, unknown>) => {
      const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
    };
    const base = { v: 1, fp: 'fp-1', s: 3, d: '2025-01-15', id: 'doc-1', exp: NOW + 60_000 };
    assert.deepEqual(decodeSearchCursor(sign(base), OPTS), POS);
    for (const payload of [
      { ...base, level: 'D' }, { ...base, offset: 500 }, { ...base, d: '2025-02-30' },
      { ...base, exp: NOW + 365 * 24 * 3600_000 }, { ...base, s: '3' },
      { ...base, id: '' }, { ...base, v: '1' },
    ]) {
      assert.throws(() => decodeSearchCursor(sign(payload), OPTS), SearchCursorError, JSON.stringify(payload));
    }
    const { exp: _exp, ...noExp } = base;
    assert.throws(() => decodeSearchCursor(sign(noExp), OPTS), SearchCursorError);
  });

  it('fingerprint refuses non-plain/colliding contexts', () => {
    // Distinct contexts must not collide through JSON coercion.
    assert.notEqual(searchCursorFingerprint({ a: null }), searchCursorFingerprint({ a: 'null' }));
    for (const ctx of [
      undefined, () => 1, Symbol('x'), BigInt(10), NaN, Infinity,
      { a: undefined }, { a: NaN }, { a: () => 1 }, { d: new Date(0) },
      { m: new Map() }, { s: new Set() }, [undefined], { a: BigInt(10) },
    ]) {
      assert.throws(() => searchCursorFingerprint(ctx), SearchCursorError, String(ctx));
    }
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    assert.throws(() => searchCursorFingerprint(circular), SearchCursorError);
    const evil = {};
    Object.defineProperty(evil, 'a', { enumerable: true, get() { throw new Error('boom'); } });
    assert.throws(() => searchCursorFingerprint(evil), SearchCursorError);
    // Plain nested context still works and is order-insensitive.
    assert.equal(
      searchCursorFingerprint({ b: [1, 'x'], a: { c: true } }),
      searchCursorFingerprint({ a: { c: true }, b: [1, 'x'] }));
  });

  it('compare/isAfter refuse NaN/string positions instead of treating them as equal', () => {
    for (const bad of [
      { ...POS, score: NaN }, { ...POS, score: '3' }, { ...POS, decisionDate: 'junk' },
      { ...POS, id: 1 }, null, undefined,
    ]) {
      assert.throws(() => compareSearchPosition(any(bad), POS), SearchCursorError);
      assert.throws(() => isAfterCursorPosition(POS, any(bad)), SearchCursorError);
    }
    assert.ok(compareSearchPosition(POS, { ...POS, score: 2 }) < 0);
  });

  it('facet names are snapshotted; bogus/flipping declarations refuse', () => {
    const names = ['court'];
    const out = assertSearchFacetNames(names);
    names.push('level');
    assert.deepEqual(out, ['court']); // caller mutation cannot widen later use
    assert.throws(() => assertSearchFacetNames(any('court')), SearchCursorError);
    assert.throws(() => assertSearchFacetNames(any([42])), SearchCursorError);
    const evil: string[] = [];
    Object.defineProperty(evil, '0', { enumerable: true, ...flipping('court', 'bogus') });
    evil.length = 1;
    // Whatever single value is read, the returned list must be allowlisted.
    const got = assertSearchFacetNames(evil);
    assert.ok(got.every((f) => ['court', 'year', 'level'].includes(f)));
  });

  it('facet aggregation never counts D/bogus/lowercase levels or flipping items', () => {
    const items = [
      { court: 'phhc', decisionDate: '2025-01-01', authenticationLevel: 'B' },
      { court: 'phhc', decisionDate: '2025-01-01', authenticationLevel: 'D' },
      { court: 'phhc', decisionDate: '2025-01-01', authenticationLevel: 'd' },
      { court: 'phhc', decisionDate: '2025-01-01', authenticationLevel: 'X' },
      { court: 'phhc', decisionDate: '2025-01-01', authenticationLevel: '' },
      { court: 42, decisionDate: '2025-01-01', authenticationLevel: 'B' },
      { court: 'phhc', decisionDate: 'not-a-date', authenticationLevel: 'B' },
      null, undefined, 'junk',
    ];
    const facets = aggregateSearchFacets(any(items), ['court', 'year', 'level']);
    assert.deepEqual(facets.level, [{ value: 'B', count: 1 }]);
    assert.deepEqual(facets.court, [{ value: 'phhc', count: 1 }]);
    assert.deepEqual(facets.year, [{ value: '2025', count: 1 }]);

    const flip = { court: 'phhc', decisionDate: '2025-01-01' } as Record<string, unknown>;
    Object.defineProperty(flip, 'authenticationLevel', flipping('B', 'D'));
    const f2 = aggregateSearchFacets(any([flip]), ['level']);
    assert.ok(!(f2.level ?? []).some((b) => b.value === 'D'), 'flipping level leaked D bucket');

    assert.throws(() => aggregateSearchFacets(any(null), ['court']), SearchCursorError);
    assert.throws(() => aggregateSearchFacets(any('x'), ['court']), SearchCursorError);
  });
});

describe('grouped judgment search fail-closed residuals', () => {
  it('refuses bogus sort/filter/mode declarations instead of silently widening', () => {
    for (const req of [
      null, undefined, 'bail', { q: 42 }, { q: null }, { q: ['bail'] },
      { q: 'bail', court: 'delhi' }, { q: 'bail', court: 42 }, { q: 'bail', court: 'D' },
      { q: 'bail', level: 'D' }, { q: 'bail', level: 'd' }, { q: 'bail', level: true },
      { q: 'bail', dateFrom: '2025-02-30' }, { q: 'bail', dateTo: '2025-99-01' },
      { q: 'bail', dateFrom: '2026-01-01', dateTo: '2025-01-01' },
      { q: 'bail', dateFrom: 20250101 },
      { q: 'bail', limit: NaN }, { q: 'bail', limit: '2' }, { q: 'bail', limit: 2.5 },
      { q: 'bail', limit: 0 }, { q: 'bail', limit: -1 }, { q: 'bail', limit: Infinity },
      { q: 'bail', limit: true },
      { q: 'bail', includeQuarantined: true }, { q: 'bail', mode: 'all' },
      { q: 'bail', sort: 'newest' },
    ]) {
      const r = groupedJudgmentSearch(any(req));
      assert.equal(r.ok, false, JSON.stringify(req));
    }
    const ok = groupedJudgmentSearch({ q: 'bail', court: 'all', level: 'all', limit: 25 });
    assert.equal(ok.ok, true);
  });

  it('flipping request getters cannot widen the filter after validation', () => {
    const req: Record<string, unknown> = { q: 'bail' };
    Object.defineProperty(req, 'level', flipping('B', 'D'));
    Object.defineProperty(req, 'court', flipping('supreme_court', 'phhc'));
    const r = groupedJudgmentSearch(any(req));
    if (r.ok) {
      assert.ok(r.results.every((x) => x.authenticationLevel !== ('D' as never)));
      assert.ok(r.results.every((x) => x.court === 'supreme_court'));
    }
  });

  it('bogus-level / flipping corpus records never leak quarantined text', () => {
    const clone = () => JSON.parse(JSON.stringify(FIXTURE_JUDGMENTS)) as FixtureJudgment[];
    // Lowercase/bogus level on the quarantined record must not make it visible.
    for (const level of ['d', 'X', '', null, 4]) {
      const corpus = clone();
      (corpus[2] as unknown as Record<string, unknown>).authenticationLevel = level;
      const r = groupedJudgmentSearch({ q: 'bail quashing secret' }, corpus);
      assert.ok(!JSON.stringify(r).includes('secret quarantined'), `level=${String(level)}`);
    }
    // Judgment whose level flips B -> D after the quarantine filter.
    const corpus = clone();
    const j = corpus[0] as unknown as Record<string, unknown>;
    const realLevel = j.authenticationLevel;
    Object.defineProperty(j, 'authenticationLevel', flipping(realLevel, 'D'));
    const r = groupedJudgmentSearch({ q: 'bail' }, corpus);
    if (r.ok) {
      assert.ok(r.results.every((x) => x.authenticationLevel !== ('D' as never)));
      assert.ok(!JSON.stringify(r).includes('Level D —'));
    }
    // Chunk text flipping after offset verification must not emit unverified text.
    const corpus2 = clone();
    const chunk = corpus2[0].chunks[0] as unknown as Record<string, unknown>;
    const realText = chunk.text as string;
    Object.defineProperty(chunk, 'text', flipping(realText, 'UNVERIFIED LEAKED TEXT bail'));
    const r2 = groupedJudgmentSearch({ q: 'bail' }, corpus2);
    assert.ok(!JSON.stringify(r2).includes('UNVERIFIED LEAKED TEXT'));
    // Locator fields flipping after verification must not emit bogus verified offsets.
    const corpus3 = clone();
    const loc = corpus3[0].chunks[0].locator as unknown as Record<string, unknown>;
    Object.defineProperty(loc, 'char_start', flipping(0, 9999));
    Object.defineProperty(loc, 'paragraph_no', flipping(2, 777));
    const r3 = groupedJudgmentSearch({ q: 'bail' }, corpus3);
    if (r3.ok) {
      for (const res of r3.results) {
        if (res.locator.kind === 'chunk_v2') {
          assert.notEqual(res.locator.char_start, 9999);
          assert.notEqual(res.locator.paragraph_no, 777);
        }
      }
    }
  });

  it('malformed corpus entries fail closed without throwing; empty-norm citation is not an exact match', () => {
    const corpus = [
      null, 'junk', 42,
      { judgmentId: 'X', title: 'Bail thing', court: 'phhc', decisionDate: '2025-01-01',
        citation: '---', cnr: null, authenticationLevel: 'B', sourceLabel: 's',
        chunks: [{ text: 'unrelated words here', authenticationLevel: 'B' }] },
      { judgmentId: 'Y', title: 'Bail thing', court: 'mars', decisionDate: 'junk',
        citation: null, cnr: 'bogus', authenticationLevel: 'B', sourceLabel: 's',
        chunks: [{ text: 'bail passage', authenticationLevel: 'B' }] },
    ];
    const r = groupedJudgmentSearch({ q: 'bail' }, any(corpus));
    if (r.ok) {
      assert.ok(r.results.every((x) => x.matchType !== 'exact_citation'));
      assert.ok(r.results.every((x) => x.judgmentId !== 'Y'));
    }
    assert.equal(groupedJudgmentSearch({ q: 'bail' }, any(null)).ok, false);
    assert.equal(groupedJudgmentSearch({ q: 'bail' }, any('x')).ok, false);
  });
});

describe('passage locator wording fail-closed residuals', () => {
  const good = {
    kind: 'chunk_v2', chunk_index: 0, paragraph_no: 2, paragraph_no_end: 3,
    page_start: 2, page_end: 3, char_start: 0, char_end: 10,
    heading: 'BAIL', starts_mid_paragraph: false,
    offset_basis: 'unicode_code_points', offset_verified: true,
  };
  it('only a fully valid verified locator is described; bogus declarations are unavailable', () => {
    assert.match(formatPassageLocator(any(good)), /Paras 2–3/);
    assert.equal(
      formatPassageLocator(any({ kind: 'legacy_unlocated' })),
      'Location in judgment not available for this passage.');
    for (const loc of [
      null, undefined, 'x', { ...good, kind: 'bogus' }, { ...good, kind: 'CHUNK_V2' },
      { ...good, offset_verified: false }, { ...good, offset_verified: 'true' },
      { ...good, offset_verified: 1 }, { ...good, offset_basis: 'utf16' },
      { ...good, paragraph_no: '2' }, { ...good, paragraph_no: NaN },
      { ...good, paragraph_no: -1 }, { ...good, paragraph_no_end: 1 },
      { ...good, page_start: 0 }, { ...good, char_start: 20, char_end: 10 },
      { ...good, char_start: '0' }, { ...good, heading: 42 },
      { ...good, starts_mid_paragraph: 'false' }, { ...good, chunk_index: -1 },
    ]) {
      assert.equal(
        formatPassageLocator(any(loc)),
        'Location in judgment not available for this passage.',
        JSON.stringify(loc));
    }
  });
});

const FROZEN = {
  id: 'synthetic-gate-frozen', version: 1,
  queries: [
    { id: 'en-1', language: 'en' as const, query: 'synthetic en one',
      relevant: [{ id: 'a', grade: 3 }, { id: 'b', grade: 1 }] },
    { id: 'pa-1', language: 'pa' as const, query: 'synthetic pa one',
      relevant: [{ id: 'c', grade: 2 }] },
    { id: 'hi-1', language: 'hi' as const, query: 'synthetic hi one',
      relevant: [{ id: 'd', grade: 1 }] },
  ],
};
const SEARCH = ({ id }: { id: string }) =>
  id === 'en-1' ? [{ id: 'a' }, { id: 'b' }] : id === 'pa-1' ? [{ id: 'c' }] : [{ id: 'd' }];
const THRESHOLDS = {
  minQueries: 3, minJudgedQueries: 3, k: 3, minPrecisionAtK: 0.4,
  minRecallAtK: 0.9, minNdcgAtK: 0.9, minMrr: 0.9, maxZeroResultRate: 0, maxLeakCount: 0,
};
async function freshReport() {
  return JSON.parse(JSON.stringify(await runSearchEvaluation(FROZEN, SEARCH, { ks: [1, 3] })));
}

describe('search evaluation gate fail-closed residuals', () => {
  it('truthy-string / bogus eligibility declarations are not eligible', async () => {
    for (const patch of [
      { liveCorpus: 'true' }, { liveCorpus: 1 }, { coverageClaimAllowed: 'yes' },
      { commercialCoverage: 'true' }, { launchGateClosed: 'false' },
      { gate0: 'OPEN' }, { gate0: 'closed' }, { gate0: true },
      { synthetic: 'true' }, { verified: 'false' }, { indexing: 'OFF' },
      { levelACount: '0' },
    ]) {
      const report = { ...(await freshReport()), ...patch };
      const g = evaluateSearchEvaluationGate(report, THRESHOLDS);
      assert.equal(g.passed, false, JSON.stringify(patch));
      assert.ok(g.failureCodes.includes('report-not-eligible'), JSON.stringify(patch));
    }
  });

  it('NaN/string/unknown thresholds never pass; flipping threshold getters are snapshotted', async () => {
    const report = await freshReport();
    for (const t of [
      { ...THRESHOLDS, minMrr: NaN }, { ...THRESHOLDS, minMrr: '0.9' },
      { ...THRESHOLDS, k: '3' }, { ...THRESHOLDS, k: NaN },
      { ...THRESHOLDS, minQueries: '3' }, { ...THRESHOLDS, maxLeakCount: '0' },
      { ...THRESHOLDS, minPrecisionAtK: Infinity },
      { ...THRESHOLDS, bogusStrictThreshold: 1 },
      'thresholds', 42, [],
    ]) {
      const g = evaluateSearchEvaluationGate(report, any(t));
      assert.equal(g.passed, false, JSON.stringify(t));
    }
    // Getter that is strict on first read, lax later (or vice versa):
    // the gate must judge one consistent snapshot, never a mix.
    const flipT: Record<string, unknown> = { ...THRESHOLDS };
    Object.defineProperty(flipT, 'minMrr', flipping(0.9, 0));
    Object.defineProperty(flipT, 'k', flipping(3, 1));
    const g = evaluateSearchEvaluationGate(report, any(flipT));
    // Snapshot (first reads: minMrr 0.9, k 3) passes honestly; a mixed
    // read must not produce a pass at k=1 with minMrr 0 recorded.
    if (g.passed) {
      const kCheck = g.checks.find((c) => c.metric === 'k');
      assert.equal(kCheck?.actual, 3);
      const mrrCheck = g.checks.find((c) => c.metric === 'mrr');
      assert.equal(mrrCheck?.threshold, 0.9);
    }
  });

  it('flipping report getters cannot hide a leak between consistency and hard-fail checks', async () => {
    const report = await freshReport();
    const overall = report.overall as Record<string, unknown>;
    Object.defineProperty(overall, 'leakCount', flipping(0, 5));
    const g = evaluateSearchEvaluationGate(report, THRESHOLDS);
    if (g.passed) {
      const leakCheck = g.checks.find((c) => c.metric === 'leakCount');
      assert.equal(leakCheck?.actual, 0);
    }
    // passed flag as truthy string is invalid, not a pass.
    const r2 = await freshReport();
    r2.passed = 'true';
    assert.equal(evaluateSearchEvaluationGate(r2, THRESHOLDS).passed, false);
  });

  it('internally inconsistent rates/per-query data are report-invalid', async () => {
    const patches: ((r: Record<string, any>) => void)[] = [
      (r) => { r.overall.zeroResultRate = 0; r.overall.zeroResults = 3;
               r.byLanguage.en.zeroResults = 1; r.byLanguage.pa.zeroResults = 1;
               r.byLanguage.hi.zeroResults = 1; },
      (r) => { r.overall.mrr = 0.1; }, // per-query RR mean is 1
      (r) => { r.perQuery[0].zeroResult = true; }, // but returnedIds non-empty
      (r) => { r.perQuery[0].returnedIds = ['a', 'a']; },
      (r) => { r.perQuery[0].returnedIds = [42]; },
      (r) => { r.perQuery[1].queryId = r.perQuery[0].queryId; },
      (r) => { r.perQuery[0].leakedIds = ['not-returned']; r.overall.leakCount = 1;
               r.byLanguage.en.leakCount = 1; r.passed = false; },
      (r) => { r.byLanguage.fr = r.byLanguage.en; },
      (r) => { r.overall.precisionAt[99] = 1; },
      (r) => { r.perQuery[0].reciprocalRank = null; }, // judged count then disagrees
    ];
    for (const patch of patches) {
      const report = await freshReport();
      patch(report);
      const g = evaluateSearchEvaluationGate(report, THRESHOLDS);
      assert.equal(g.passed, false);
      assert.ok(
        g.failureCodes.includes('report-invalid') ||
        g.failureCodes.includes('level-d-quarantine-leak'),
        JSON.stringify(g.failureCodes));
    }
    // Untouched report still passes.
    assert.equal(evaluateSearchEvaluationGate(await freshReport(), THRESHOLDS).passed, true);
  });
});

describe('eval thresholds config fail-closed residuals', () => {
  const validConfig = () => ({
    configId: 'cfg-1',
    ownerApproval: { referenceId: 'approval-1', approvedOn: '2026-12-26' },
    search: { ...THRESHOLDS },
    rag: {
      minCases: 10, minCitationPrecision: 0.9, minCitationRecall: 0.9,
      minAbstentionCorrectRate: 0.9, maxFabricatedCitations: 0,
      maxPresentedQuarantineLeaks: 0,
    },
  });

  it('NaN/string thresholds and bogus approval dates refuse', () => {
    assert.equal(validateOwnerEvalThresholdConfig(validConfig()).ok, true);
    for (const mutate of [
      (c: any) => { c.search.minMrr = NaN; },
      (c: any) => { c.search.minMrr = '0.9'; },
      (c: any) => { c.search.k = '3'; },
      (c: any) => { c.rag.maxFabricatedCitations = '0'; },
      (c: any) => { c.ownerApproval.approvedOn = '0000-01-01'; },
      (c: any) => { c.ownerApproval.approvedOn = '2026-02-30'; },
      (c: any) => { c.search.passed = true; },
      (c: any) => { c.usable = true; },
    ]) {
      const c = validConfig();
      mutate(c);
      assert.equal(validateOwnerEvalThresholdConfig(c).ok, false);
    }
  });

  it('non-enumerable and proxy-flipping declarations cannot smuggle values', () => {
    const c: any = validConfig();
    Object.defineProperty(c.search, 'minMrr', { value: 0.9, enumerable: false });
    assert.equal(validateOwnerEvalThresholdConfig(c).ok, false);

    const c2: any = validConfig();
    Object.defineProperty(c2, 'hiddenExtra', { value: true, enumerable: false });
    assert.equal(validateOwnerEvalThresholdConfig(c2).ok, false);

    // Proxy whose descriptors flip between validation reads: the
    // validated copy must be one consistent snapshot or refuse.
    const target: any = validConfig();
    let reads = 0;
    const proxy = new Proxy(target, {
      getOwnPropertyDescriptor(t, prop) {
        reads += 1;
        const d = Object.getOwnPropertyDescriptor(t, prop);
        if (prop === 'search' && d && reads > 2) {
          return { ...d, value: { ...THRESHOLDS, minMrr: 0 } };
        }
        return d;
      },
    });
    const r = validateOwnerEvalThresholdConfig(proxy);
    if (r.ok) assert.equal(r.config.search.minMrr, THRESHOLDS.minMrr);
  });
});

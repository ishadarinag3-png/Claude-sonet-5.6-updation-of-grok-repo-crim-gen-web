import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parsePracticeProgress } from '../../lib/advanced-practice/progress';
import { addBucket, studyBuckets, studyStats } from '../../lib/advanced-practice/study-time';
import { searchChapters } from '../../lib/advanced-practice/catalogue';
import { detectConfidentialOrPiiContent } from '../../lib/storage-privacy-guard';
import { INDEXED_JUDGMENT_RECORDS, searchJudgments } from '../../lib/judgment-search';
import {
  DEFAULT_JUDGMENT_FILTER,
  filterAndSortJudgments,
  formatDateToIso,
  parseJudgmentFilterFromSearchParams,
} from '../../lib/judgments-search';
import { formatRagEvaluationReport, generateSyntheticRagEvalCases, runRagEvaluation } from '../../lib/rag-evaluation';
import { createUsageAccount, summarizeUsage } from '../../lib/commercial/usage-ledger';
import { SEED_PLANS, validatePlanConfig, type PlanConfig } from '../../lib/commercial/plans';
import { evaluateOrgSeats } from '../../lib/commercial/subscription-lifecycle';
import { slugifyLegal, sanitizeFirestoreId } from '../../lib/governance';
import { evaluateJudgmentQuery, parseJudgmentQuery } from '../../lib/judgment-query';
import { findTermHighlightUtf16 } from '../../lib/chunk-offsets';

const as = <T,>(v: unknown) => v as T;

describe('libclient: storage JSON bounds and clock fail-closed', () => {
  it('progress: oversized raw/array from storage is refused, valid still parses', () => {
    assert.deepEqual(parsePracticeProgress('["ADV20.01"]'), ['ADV20.01']);
    assert.deepEqual(parsePracticeProgress(JSON.stringify(Array(20000).fill('ADV20.01'))), []);
    assert.deepEqual(parsePracticeProgress('["ADV20.01"' + ' '.repeat(100000) + ']'), []);
    assert.deepEqual(parsePracticeProgress(as(42)), []);
  });
  it('study-time: NaN/Infinity/negative now never writes null/negative buckets', () => {
    const now = Date.UTC(2026, 11, 27, 12);
    assert.equal(addBucket('[]', now), JSON.stringify([Math.floor(now / 15000)]));
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1]) {
      assert.equal(addBucket('[]', bad), '[]', String(bad));
      assert.deepEqual(studyBuckets('[1,2]', bad), []);
      assert.deepEqual(studyStats('[1,2]', bad), { todaySeconds: 0, weekSeconds: 0, streak: 0 });
    }
    assert.deepEqual(studyBuckets(JSON.stringify(Array(300000).fill(1)), now), []);
    assert.deepEqual(studyBuckets(as(null), now), []);
  });
  it('searchChapters: non-string/oversized/too many terms fail closed', () => {
    assert.ok(searchChapters('bail').length > 0);
    assert.deepEqual(searchChapters(as(null)), []);
    assert.deepEqual(searchChapters('bail '.repeat(1000)), []);
    assert.deepEqual(searchChapters(Array(100).fill('bail').join(' ')), []);
  });
});

describe('libclient: regex ReDoS / unbounded string helpers', () => {
  it('PII email scan is not quadratic on a long non-email', () => {
    const t0 = performance.now();
    const r = detectConfidentialOrPiiContent('a'.repeat(100000) + '!');
    assert.equal(r.hasConfidentialOrPii, false);
    assert.ok(performance.now() - t0 < 1000, `took ${performance.now() - t0}ms`);
    assert.equal(detectConfidentialOrPiiContent('mail me at a.b@example.in please').hasConfidentialOrPii, true);
  });
  it('slug/id helpers refuse oversized input instead of scanning it', () => {
    assert.equal(slugifyLegal('Hello World'), 'hello-world');
    assert.equal(slugifyLegal('a '.repeat(50000)), '');
    assert.match(sanitizeFirestoreId('x'.repeat(100000), 'rec'), /^rec-\d+$/);
  });
  it('highlight search is not quadratic on repeated-prefix passage', () => {
    const passage = 'a'.repeat(50000);
    const t0 = performance.now();
    assert.equal(findTermHighlightUtf16(passage, ['a'.repeat(200) + 'b']), null);
    assert.ok(performance.now() - t0 < 1000, `took ${performance.now() - t0}ms`);
    assert.deepEqual(findTermHighlightUtf16('xx bail yy', ['bail']), { start: 3, end: 7 });
  });
  it('proximity evaluation is not quadratic on repeated terms', () => {
    const text = Array(60000).fill('bail').join(' ');
    const t0 = performance.now();
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail NEAR/5 custody'), { text }), false);
    assert.ok(performance.now() - t0 < 2000, `took ${performance.now() - t0}ms`);
    assert.equal(evaluateJudgmentQuery(parseJudgmentQuery('bail NEAR/5 custody'), { text: 'bail x custody' }), true);
  });
});

describe('libclient: prototype-pollution keys in count maps', () => {
  it('judgment facets count __proto__/constructor mapping ids as own keys', () => {
    const rec = { ...INDEXED_JUDGMENT_RECORDS[0], linkedStatutoryMappingIds: ['__proto__', 'constructor', '__proto__'] };
    const r = searchJudgments({}, [rec]);
    assert.equal(r.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(r.facets.statuteMappings, '__proto__'), true);
    assert.equal(r.facets.statuteMappings['__proto__'], 2);
    assert.equal(r.facets.statuteMappings['constructor'], 1);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });
  it('rag report preserves __proto__ error count and caps entries', () => {
    const result = runRagEvaluation(generateSyntheticRagEvalCases());
    const tampered = structuredClone(result) as typeof result;
    tampered.overall.errorCounts = JSON.parse('{"__proto__":3,"constructor":2}');
    const report = formatRagEvaluationReport(tampered);
    assert.match(report, /__proto__=3/);
    assert.match(report, /constructor=2/);
    const huge = structuredClone(result) as typeof result;
    huge.overall.errorCounts = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`E${i}`, 1]));
    assert.throws(() => formatRagEvaluationReport(huge), /RAG/);
  });
  it('rag evaluation caps cases and id lists', () => {
    const one = generateSyntheticRagEvalCases()[0];
    assert.throws(() => runRagEvaluation(Array(10001).fill(one)), /RAG/);
    assert.throws(
      () => runRagEvaluation([{ ...one, goldChunkIds: Array.from({ length: 10001 }, (_, i) => `g${i}`) }]),
      /RAG/,
    );
  });
});

describe('libclient: URL params, dates, sort determinism', () => {
  it('duplicate URL params are ambiguous and ignored per-key', () => {
    const p = parseJudgmentFilterFromSearchParams(new URLSearchParams('q=bail&q=custody&sort=title-asc'));
    assert.equal(p.query, undefined);
    assert.equal(p.sortBy, 'title-asc');
  });
  it('formatDateToIso pads years and refuses out-of-range years', () => {
    assert.equal(formatDateToIso(new Date(Date.UTC(999, 0, 2))), '0999-01-02');
    assert.equal(formatDateToIso(new Date(Date.UTC(10000, 0, 2))), '');
    assert.equal(formatDateToIso(new Date(Number.NaN)), '');
  });
  it('title sort ties break deterministically by id regardless of input order', () => {
    const base = {
      slug: 's', caseTitle: 'Same Title', citation: 'c', courtName: 'PHHC', bench: 'Single',
      decisionDate: '2024-01-01', statutes: [], headnote: 'h', headnotePa: 'h', headnoteHi: 'h',
      fullSummary: 'f', officialSourceUrl: 'https://example.invalid', status: 'published', isSample: false,
    };
    const a = { ...base, id: 'a-id' };
    const b = { ...base, id: 'b-id' };
    const f = { ...DEFAULT_JUDGMENT_FILTER, sortBy: 'title-asc' as const };
    const ids1 = filterAndSortJudgments(as([b, a]), f).items.map((i) => i.judgment.id);
    const ids2 = filterAndSortJudgments(as([a, b]), f).items.map((i) => i.judgment.id);
    assert.deepEqual(ids1, ['a-id', 'b-id']);
    assert.deepEqual(ids2, ['a-id', 'b-id']);
  });
});

describe('libclient: money/quota arithmetic bounds', () => {
  it('usage allowance must be a safe bounded integer; sums cannot overflow silently', () => {
    assert.throws(() => createUsageAccount('u', '2026-12', Number.MAX_SAFE_INTEGER + 1));
    assert.throws(() => createUsageAccount('u', '2026-12', 2 ** 60));
    const acct = createUsageAccount('u', '2026-12', null);
    const mk = (k: string) => ({
      idempotencyKey: k, feature: 'ai.tutor' as const, cost: Number.MAX_SAFE_INTEGER,
      status: 'committed' as const, reservedAt: '2026-12-01T00:00:00Z',
      expiresAt: '2026-12-02T00:00:00Z', settledAt: '2026-12-01T01:00:00Z',
    });
    acct.reservations['k1'] = mk('k1');
    acct.reservations['k2'] = mk('k2');
    assert.throws(() => summarizeUsage(acct, new Date('2026-12-03T00:00:00Z')));
  });
  it('plan validation caps amounts, quotas, trial, seats and array sizes', () => {
    const clone = () => structuredClone(SEED_PLANS[1]) as PlanConfig;
    assert.deepEqual(validatePlanConfig(clone()), []);
    for (const mutate of [
      (p: PlanConfig) => { p.prices[0].amountPaise = Number.MAX_SAFE_INTEGER; },
      (p: PlanConfig) => { p.quotas.aiCreditsPerMonth = Number.MAX_SAFE_INTEGER; },
      (p: PlanConfig) => { p.trialDays = 100000; },
      (p: PlanConfig) => { p.seatsIncluded = Number.MAX_SAFE_INTEGER; },
      (p: PlanConfig) => { p.features = Array(10000).fill('ai.tutor') as PlanConfig['features']; },
      (p: PlanConfig) => { p.prices = Array(10000).fill(p.prices[0]); },
      (p: PlanConfig) => { p.name.en = 'x'.repeat(100000); },
    ]) {
      const p = clone(); mutate(p);
      assert.ok(validatePlanConfig(p).length > 0);
    }
  });
  it('org seats: unsafe/huge counts fail closed', () => {
    const chamber = SEED_PLANS.find((p) => p.id === 'chamber')!;
    const sub = as<Parameters<typeof evaluateOrgSeats>[1]>({ planId: 'chamber', seats: 6 });
    assert.equal(evaluateOrgSeats(chamber, sub, 6).allowed, true);
    assert.equal(evaluateOrgSeats(as({ ...chamber, seatsIncluded: Number.MAX_SAFE_INTEGER }), sub, 1).allowed, false);
    assert.equal(evaluateOrgSeats(chamber, as({ planId: 'chamber', seats: 2 ** 60 }), 1).allowed, false);
    assert.equal(evaluateOrgSeats(chamber, sub, 2 ** 60).allowed, false);
  });
});

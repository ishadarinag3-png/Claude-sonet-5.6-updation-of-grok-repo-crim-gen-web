import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyCorpusReconciliation,
  type CorpusManifestRecord,
  type CorpusReconciliationInput,
} from '../../lib/corpus-reconciliation.server';

// Synthetic fixtures only. No real corpus, no publication, Gate 0 open,
// real Level A remains 0 regardless of synthetic Level A fixtures.
const H = (ch: string) => ch.repeat(64);
const base: CorpusManifestRecord[] = [
  { id: 'syn-1', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('a'), textLength: 100, chunks: [{ id: 'c1', start: 0, end: 40 }, { id: 'c2', start: 40, end: 100 }] },
  { id: 'syn-2', caseId: 'CASE-2', disposition: 'extracted', level: 'C', canonicalTextHash: H('b'), textLength: 10, chunks: [{ start: 0, end: 10 }] },
  { id: 'syn-3', caseId: 'CASE-3', disposition: 'rejected' },
  { id: 'syn-4', caseId: 'CASE-4', disposition: 'quarantined', level: 'D', canonicalTextHash: H('d') },
];
const input = (over: Partial<CorpusReconciliationInput> = {}): CorpusReconciliationInput => ({
  synthetic: true, fetchedCount: 4, records: base, publishableIds: ['syn-1', 'syn-2'], ...over,
});
const codes = (r: ReturnType<typeof verifyCorpusReconciliation>) => r.failures.map((f) => f.code);

describe('corpus reconciliation manifest verifier (synthetic, counts-only)', () => {
  it('passes balanced manifest with exact counts and no ids/text in report', () => {
    const r = verifyCorpusReconciliation(input());
    assert.equal(r.ok, true);
    assert.deepEqual(r.failures, []);
    assert.deepEqual(r.counts, {
      fetched: 4, records: 4, extracted: 2, rejected: 1, quarantined: 1,
      uniqueJudgments: 2, duplicateOrTranslationRecords: 0, duplicateCanonicalRecords: 0,
      chunks: 3, publishable: 2,
      uniqueLevelCounts: { A: 0, B: 1, C: 1, D: 1 },
    });
    assert.equal(r.synthetic, true);
    assert.equal(r.gate0, 'open');
    assert.equal(r.commercialUse, false);
    assert.equal(r.officialVerifiedBadgeAllowed, false);
    assert.ok(!JSON.stringify(r).includes('syn-1'));
    assert.ok(!JSON.stringify(r).includes('CASE-1'));
  });

  it('fails when fetched != extracted + rejected + quarantined', () => {
    const r = verifyCorpusReconciliation(input({ fetchedCount: 5 }));
    assert.equal(r.ok, false);
    assert.ok(codes(r).includes('FETCHED_ARITHMETIC_MISMATCH'));
  });

  it('duplicates, translations and chunks never count as unique judgments', () => {
    const records: CorpusManifestRecord[] = [
      ...base,
      // same caseId+hash canonical duplicate
      { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('a') },
      // translation of CASE-1 with different hash
      { id: 'syn-6', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('e'), variant: 'translation' },
      { id: 'syn-7', caseId: 'CASE-9', disposition: 'extracted', level: 'B', canonicalTextHash: H('f'), variant: 'duplicate' },
    ];
    const r = verifyCorpusReconciliation(input({ fetchedCount: 7, records }));
    assert.equal(r.ok, true);
    assert.equal(r.counts.uniqueJudgments, 2);
    assert.equal(r.counts.duplicateCanonicalRecords, 1);
    assert.equal(r.counts.duplicateOrTranslationRecords, 2);
    assert.equal(r.counts.uniqueLevelCounts.B, 1);
  });

  it('same caseId with different canonical hash fails closed as a conflict, not distinct judgments', () => {
    const records = [...base, { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted' as const, level: 'B' as const, canonicalTextHash: H('9') }];
    const r = verifyCorpusReconciliation(input({ fetchedCount: 5, records }));
    assert.equal(r.ok, false);
    assert.deepEqual(r.failures, [{ code: 'CONFLICTING_CANONICAL_HASH_FOR_CASE', count: 1 }]);
    // Ambiguous case contributes no unique judgment and no level count;
    // CASE-2 remains the only unique judgment. Conflict is not a duplicate.
    assert.equal(r.counts.uniqueJudgments, 1);
    assert.equal(r.counts.duplicateCanonicalRecords, 0);
    assert.deepEqual(r.counts.uniqueLevelCounts, { A: 0, B: 0, C: 1, D: 1 });
    // Counts-only: no case id or hash leaks into the report.
    assert.ok(!JSON.stringify(r).includes('CASE-1'));
    assert.ok(!JSON.stringify(r).includes(H('9')));
  });

  it('conflict count is excess distinct hashes; same-pair duplicates stay duplicates', () => {
    const records: CorpusManifestRecord[] = [
      ...base,
      { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('9') },
      { id: 'syn-6', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('8') },
      // exact same caseId+hash as syn-1: duplicate, not a third conflict
      { id: 'syn-7', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('a') },
    ];
    const r = verifyCorpusReconciliation(input({ fetchedCount: 7, records }));
    assert.deepEqual(r.failures, [{ code: 'CONFLICTING_CANONICAL_HASH_FOR_CASE', count: 2 }]);
    assert.equal(r.counts.uniqueJudgments, 1);
    assert.equal(r.counts.duplicateCanonicalRecords, 1);
    // Deterministic under reordering.
    const reversed = verifyCorpusReconciliation(input({ fetchedCount: 7, records: [...records].reverse() }));
    assert.deepEqual(reversed, r);
  });

  it('translations/duplicates with same caseId but different hash do not false-positive', () => {
    const records: CorpusManifestRecord[] = [
      ...base,
      { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('9'), variant: 'translation' },
      { id: 'syn-6', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('8'), variant: 'duplicate' },
      // quarantined/rejected records are outside the extracted-canonical scope
      { id: 'syn-7', caseId: 'CASE-1', disposition: 'quarantined', level: 'D', canonicalTextHash: H('7') },
    ];
    const r = verifyCorpusReconciliation(input({ fetchedCount: 7, records }));
    assert.equal(r.ok, true);
    assert.equal(r.counts.uniqueJudgments, 2);
  });

  it('omitted variant is canonical for conflict detection; differing level does not mask it', () => {
    const records = [...base, { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted' as const, level: 'C' as const, canonicalTextHash: H('9') }];
    const r = verifyCorpusReconciliation(input({ fetchedCount: 5, records }));
    assert.deepEqual(r.failures, [{ code: 'CONFLICTING_CANONICAL_HASH_FOR_CASE', count: 1 }]);
  });

  it('Level A without official-match evidence fails and is not counted as A', () => {
    const records = base.map((x) => x.id === 'syn-1' ? { ...x, level: 'A' as const } : x);
    const r = verifyCorpusReconciliation(input({ records }));
    assert.equal(r.ok, false);
    assert.ok(codes(r).includes('LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE'));
    assert.equal(r.counts.uniqueLevelCounts.A, 0);
  });

  it('synthetic Level A with evidence counts only in synthetic manifest, badge still disallowed', () => {
    const records = base.map((x) => x.id === 'syn-1' ? { ...x, level: 'A' as const, officialMatchEvidence: 'synthetic-official-match-ref' } : x);
    const r = verifyCorpusReconciliation(input({ records }));
    assert.equal(r.ok, true);
    assert.equal(r.counts.uniqueLevelCounts.A, 1);
    assert.equal(r.officialVerifiedBadgeAllowed, false);
  });

  it('quarantine leak: quarantined id in publishable set or flagged publishable fails', () => {
    assert.ok(codes(verifyCorpusReconciliation(input({ publishableIds: ['syn-1', 'syn-4'] }))).includes('QUARANTINE_LEAK'));
    const records = base.map((x) => x.id === 'syn-4' ? { ...x, publishable: true } : x);
    assert.ok(codes(verifyCorpusReconciliation(input({ records }))).includes('QUARANTINE_LEAK'));
  });

  it('unknown or rejected id in publishable set fails closed', () => {
    assert.ok(codes(verifyCorpusReconciliation(input({ publishableIds: ['nope'] }))).includes('PUBLISHABLE_UNKNOWN_ID'));
    assert.ok(codes(verifyCorpusReconciliation(input({ publishableIds: ['syn-3'] }))).includes('PUBLISHABLE_NOT_EXTRACTED'));
  });

  it('chunk offset sanity: out-of-range, empty, non-integer, missing textLength fail', () => {
    const withChunks = (chunks: CorpusManifestRecord['chunks'], textLength?: number) =>
      input({ records: base.map((x) => x.id === 'syn-1' ? { ...x, chunks, textLength } : x) });
    assert.ok(codes(verifyCorpusReconciliation(withChunks([{ start: 0, end: 101 }], 100))).includes('CHUNK_OFFSET_INVALID'));
    assert.ok(codes(verifyCorpusReconciliation(withChunks([{ start: 5, end: 5 }], 100))).includes('CHUNK_OFFSET_INVALID'));
    assert.ok(codes(verifyCorpusReconciliation(withChunks([{ start: -1, end: 5 }], 100))).includes('CHUNK_OFFSET_INVALID'));
    assert.ok(codes(verifyCorpusReconciliation(withChunks([{ start: 0.5, end: 5 }], 100))).includes('CHUNK_OFFSET_INVALID'));
    assert.ok(codes(verifyCorpusReconciliation(withChunks([{ start: 0, end: 5 }], undefined))).includes('CHUNK_TEXT_LENGTH_MISSING'));
  });

  it('chunk overlap fails only when non-overlap required; adjacency is fine', () => {
    const records = base.map((x) => x.id === 'syn-1'
      ? { ...x, chunks: [{ start: 0, end: 60 }, { start: 50, end: 100 }] } : x);
    assert.equal(verifyCorpusReconciliation(input({ records })).ok, true);
    const r = verifyCorpusReconciliation(input({ records, requireNonOverlappingChunks: true }));
    assert.ok(codes(r).includes('CHUNK_OVERLAP'));
  });

  it('fail-closed on duplicate ids, malformed records, bad hash, extracted Level D', () => {
    assert.ok(codes(verifyCorpusReconciliation(input({ fetchedCount: 5, records: [...base, { ...base[0] }] }))).includes('DUPLICATE_RECORD_ID'));
    assert.ok(codes(verifyCorpusReconciliation(input({ records: [{ id: '', caseId: 'X', disposition: 'extracted' }] as never, fetchedCount: 1, publishableIds: [] }))).includes('MALFORMED_RECORD'));
    const badHash = base.map((x) => x.id === 'syn-1' ? { ...x, canonicalTextHash: 'xyz' } : x);
    assert.ok(codes(verifyCorpusReconciliation(input({ records: badHash }))).includes('MALFORMED_RECORD'));
    const levelD = base.map((x) => x.id === 'syn-1' ? { ...x, level: 'D' as const } : x);
    assert.ok(codes(verifyCorpusReconciliation(input({ records: levelD }))).includes('EXTRACTED_LEVEL_D'));
  });

  it('inconsistent level for same caseId+hash pair fails', () => {
    const records = [...base, { id: 'syn-5', caseId: 'CASE-1', disposition: 'extracted' as const, level: 'C' as const, canonicalTextHash: H('a') }];
    assert.ok(codes(verifyCorpusReconciliation(input({ fetchedCount: 5, records }))).includes('INCONSISTENT_LEVEL_FOR_JUDGMENT'));
  });

  it('non-synthetic input and malformed fetchedCount fail closed; deterministic under reordering', () => {
    assert.ok(codes(verifyCorpusReconciliation(input({ synthetic: false as never }))).includes('NOT_SYNTHETIC'));
    assert.ok(codes(verifyCorpusReconciliation(input({ fetchedCount: -1 }))).includes('MALFORMED_INPUT'));
    const a = verifyCorpusReconciliation(input());
    const b = verifyCorpusReconciliation(input({ records: [...base].reverse(), publishableIds: ['syn-2', 'syn-1'] }));
    assert.deepEqual(a, b);
  });
});

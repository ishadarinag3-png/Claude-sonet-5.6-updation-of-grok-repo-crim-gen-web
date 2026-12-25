import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorpusFreeze,
  checkQuarantineLeak,
  createReadOnlyCorpusView,
  hashCorpusText,
  reconcileCorpusFreeze,
  verifyCorpusFreeze,
  type CorpusRecordInput,
} from '../../lib/corpus-freeze.server';

const records: CorpusRecordInput[] = [
  { id: 'syn-b-2', level: 'B', text: 'Synthetic judgment B two.', chunkCount: 3 },
  { id: 'syn-a-1', level: 'A', text: 'Synthetic judgment A one.', chunkCount: 2 },
  { id: 'syn-d-1', level: 'D', text: 'Synthetic quarantined record.', chunkCount: 5, quarantineReason: 'privacy_holdout' },
  { id: 'syn-c-1', level: 'C', text: 'Synthetic judgment C one.', chunkCount: 1 },
];

function freeze() {
  return buildCorpusFreeze({
    corpusId: 'synthetic-freeze-v1',
    frozenAt: '2026-12-25T00:00:00.000Z',
    records,
  });
}

describe('corpus freeze manifest (synthetic infrastructure)', () => {
  it('deterministic sorted manifest with exact level/chunk counts, no commercial claim', () => {
    const a = freeze();
    const b = buildCorpusFreeze({
      corpusId: 'synthetic-freeze-v1',
      frozenAt: '2026-12-25T00:00:00.000Z',
      records: [...records].reverse(),
    });
    assert.equal(a.manifestHash, b.manifestHash);
    assert.match(a.manifestHash, /^[a-f0-9]{64}$/);
    assert.deepEqual(a.entries.map((e) => e.id), ['syn-a-1', 'syn-b-2', 'syn-c-1', 'syn-d-1']);
    assert.equal(a.entries[0].sha256, hashCorpusText('Synthetic judgment A one.'));
    assert.deepEqual(a.counts, {
      total: 4, levelA: 1, levelB: 1, levelC: 1, levelD: 1,
      quarantined: 1, searchable: 3, chunks: 11, searchableChunks: 6, quarantinedChunks: 5,
    });
    assert.equal(a.synthetic, true);
    assert.equal(a.commercialUse, false);
    assert.equal(a.gate0, 'open');
    assert.equal(a.officialVerifiedBadgeAllowed, false);
    assert.equal(verifyCorpusFreeze(a).ok, true);
  });

  it('fails closed on duplicate ids, hash mismatch, invalid level/chunks, missing content', () => {
    const base = { corpusId: 'x', frozenAt: '2026-12-25T00:00:00.000Z' };
    assert.throws(() => buildCorpusFreeze({ ...base, records: [records[0], records[0]] }), /duplicate/i);
    assert.throws(
      () => buildCorpusFreeze({ ...base, records: [{ id: 'a', level: 'B', text: 't', sha256: '0'.repeat(64) }] }),
      /hash mismatch/i,
    );
    assert.throws(
      // @ts-expect-error invalid level at runtime
      () => buildCorpusFreeze({ ...base, records: [{ id: 'a', level: 'Z', text: 't' }] }),
      /level/i,
    );
    assert.throws(
      () => buildCorpusFreeze({ ...base, records: [{ id: 'a', level: 'B', text: 't', chunkCount: -1 }] }),
      /chunk/i,
    );
    assert.throws(() => buildCorpusFreeze({ ...base, records: [{ id: 'a', level: 'B' }] }), /text or sha256/i);
    assert.throws(() => buildCorpusFreeze({ ...base, frozenAt: 'not-a-date', records }), /frozenAt/i);
  });

  it('tampered manifest fails verification', () => {
    const m = freeze();
    const tampered = { ...m, counts: { ...m.counts, levelA: 99 } };
    assert.equal(verifyCorpusFreeze(tampered).ok, false);
    const tamperedEntry = { ...m, entries: m.entries.map((e, i) => (i === 0 ? { ...e, level: 'B' as const } : e)) };
    assert.equal(verifyCorpusFreeze(tamperedEntry).ok, false);
  });

  it('reconciliation reports missing, extra, changed and level changes exactly', () => {
    const m = freeze();
    const actual: CorpusRecordInput[] = [
      { id: 'syn-a-1', level: 'B', text: 'Synthetic judgment A one.', chunkCount: 2 },
      { id: 'syn-b-2', level: 'B', text: 'Changed text.', chunkCount: 3 },
      { id: 'syn-d-1', level: 'D', text: 'Synthetic quarantined record.', chunkCount: 5 },
      { id: 'syn-extra', level: 'B', text: 'Extra.', chunkCount: 1 },
    ];
    const r = reconcileCorpusFreeze(m, actual);
    assert.equal(r.ok, false);
    assert.deepEqual(r.missingIds, ['syn-c-1']);
    assert.deepEqual(r.extraIds, ['syn-extra']);
    assert.deepEqual(r.changedIds, ['syn-a-1', 'syn-b-2']);
    assert.deepEqual(r.levelChanges, [{ id: 'syn-a-1', expected: 'A', actual: 'B' }]);
    assert.equal(reconcileCorpusFreeze(m, records).ok, true);
  });

  it('quarantine leak oracle: Level D in searchable set is a leak, otherwise zero', () => {
    const m = freeze();
    assert.deepEqual(checkQuarantineLeak(m, ['syn-a-1', 'syn-b-2']), {
      ok: true, leakIds: [], quarantinedIds: ['syn-d-1'],
    });
    assert.equal(checkQuarantineLeak(m, ['syn-a-1', 'syn-d-1']).ok, false);
    assert.deepEqual(checkQuarantineLeak(m, ['syn-d-1']).leakIds, ['syn-d-1']);
  });

  it('read-only view serves only searchable hash-matching records, frozen, no mutation API', () => {
    const m = freeze();
    const view = createReadOnlyCorpusView(m, records);
    assert.deepEqual(view.listSearchableIds(), ['syn-a-1', 'syn-b-2', 'syn-c-1']);
    assert.equal(view.getSearchable('syn-a-1')?.level, 'A');
    assert.equal(view.getSearchable('syn-d-1'), null);
    assert.equal(view.getSearchable('missing'), null);
    assert.equal(view.commercialUse, false);
    assert.equal(view.officialVerifiedBadgeAllowed, false);
    assert.equal(Object.isFrozen(view), true);
    assert.equal((view as unknown as Record<string, unknown>).add, undefined);
    assert.equal((view as unknown as Record<string, unknown>).delete, undefined);
    assert.throws(
      () => createReadOnlyCorpusView(m, records.map((r) => (r.id === 'syn-a-1' ? { ...r, text: 'tampered' } : r))),
      /hash mismatch|reconciliation/i,
    );
  });
});

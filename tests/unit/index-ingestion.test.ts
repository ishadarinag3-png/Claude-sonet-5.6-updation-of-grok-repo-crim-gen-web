import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIngestionIdempotencyKey,
  planIndexIngestion,
  IndexIngestionError,
  type IndexIngestionChunkRecord,
  type IndexManifestEntry,
} from '../../lib/search/index-ingestion.server';

// Synthetic fixtures only: no real judgment, person, citation or corpus.
// Gate 0 remains open, Level A remains 0, pilot remains unintegrated,
// and this planner is dry-run only — nothing here writes to an index.

function record(
  overrides: Partial<IndexIngestionChunkRecord> = {},
): IndexIngestionChunkRecord {
  return {
    judgmentId: 'SYN-J-1',
    chunkId: 'SYN-C-1',
    level: 'B',
    quarantine: false,
    privacyHoldout: false,
    textHash: 'syn-hash-1',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function manifestEntry(
  overrides: Partial<IndexManifestEntry> = {},
): IndexManifestEntry {
  const base = record();
  return {
    judgmentId: base.judgmentId,
    chunkId: base.chunkId,
    level: 'B',
    idempotencyKey: computeIngestionIdempotencyKey(base),
    updatedAt: base.updatedAt,
    ...overrides,
  };
}

describe('planIndexIngestion (dry-run)', () => {
  it('plans a new eligible chunk as an upsert with dryRun:true', () => {
    const plan = planIndexIngestion([record()], []);
    assert.equal(plan.dryRun, true);
    assert.equal(plan.upserts.length, 1);
    assert.equal(plan.tombstones.length, 0);
    assert.equal(plan.rejected.length, 0);
    assert.equal(plan.upserts[0]?.chunkId, 'SYN-C-1');
    assert.equal(plan.upserts[0]?.officialVerifiedBadge, false);
    assert.match(plan.upserts[0]?.idempotencyKey ?? '', /^[0-9a-f]{64}$/);
  });

  it('never upserts Level D, quarantined or privacy-holdout chunks', () => {
    const plan = planIndexIngestion(
      [
        record({ chunkId: 'SYN-C-D', level: 'D' }),
        record({ chunkId: 'SYN-C-Q', quarantine: true }),
        record({ chunkId: 'SYN-C-H', privacyHoldout: true }),
      ],
      [],
    );
    assert.equal(plan.upserts.length, 0);
    assert.equal(plan.tombstones.length, 0);
    assert.deepEqual(
      plan.rejected.map((r) => [r.chunkId, r.reason]),
      [
        ['SYN-C-D', 'level_d'],
        ['SYN-C-H', 'privacy_holdout'],
        ['SYN-C-Q', 'quarantined'],
      ],
    );
  });

  it('tombstones excluded chunks that are already in the manifest', () => {
    const manifest = [
      manifestEntry({ chunkId: 'SYN-C-D' }),
      manifestEntry({ chunkId: 'SYN-C-Q' }),
      manifestEntry({ chunkId: 'SYN-C-H' }),
    ];
    const plan = planIndexIngestion(
      [
        record({ chunkId: 'SYN-C-D', level: 'D' }),
        record({ chunkId: 'SYN-C-Q', quarantine: true }),
        record({ chunkId: 'SYN-C-H', privacyHoldout: true }),
      ],
      manifest,
    );
    assert.equal(plan.upserts.length, 0);
    assert.equal(plan.rejected.length, 0);
    assert.deepEqual(
      plan.tombstones.map((t) => [t.chunkId, t.reason]),
      [
        ['SYN-C-D', 'level_d'],
        ['SYN-C-H', 'privacy_holdout'],
        ['SYN-C-Q', 'quarantined'],
      ],
    );
  });

  it('exclusion wins over staleness: a stale quarantined chunk still tombstones', () => {
    const plan = planIndexIngestion(
      [record({ quarantine: true, updatedAt: '2026-12-20T10:00:00.000Z' })],
      [manifestEntry()],
    );
    assert.equal(plan.tombstones.length, 1);
    assert.equal(plan.rejected.length, 0);
  });

  it('officialVerifiedBadge is never true for B/C, and stays false for A while LEVEL_A_COUNT is 0', () => {
    const plan = planIndexIngestion(
      [
        record({ chunkId: 'SYN-C-A', level: 'A' }),
        record({ chunkId: 'SYN-C-B', level: 'B' }),
        record({ chunkId: 'SYN-C-C', level: 'C' }),
      ],
      [],
    );
    assert.equal(plan.upserts.length, 3);
    for (const upsert of plan.upserts) {
      assert.equal(upsert.officialVerifiedBadge, false, upsert.chunkId);
    }
  });

  it('idempotency key is a stable hash of judgmentId + chunkId + textHash', () => {
    const a = computeIngestionIdempotencyKey(record());
    assert.equal(a, computeIngestionIdempotencyKey(record()));
    assert.notEqual(a, computeIngestionIdempotencyKey(record({ textHash: 'syn-hash-2' })));
    assert.notEqual(a, computeIngestionIdempotencyKey(record({ chunkId: 'SYN-C-2' })));
    assert.notEqual(a, computeIngestionIdempotencyKey(record({ judgmentId: 'SYN-J-2' })));
    // Field-boundary ambiguity must not collide: ("ab","c") vs ("a","bc").
    assert.notEqual(
      computeIngestionIdempotencyKey(record({ judgmentId: 'ab', chunkId: 'c' })),
      computeIngestionIdempotencyKey(record({ judgmentId: 'a', chunkId: 'bc' })),
    );
  });

  it('unchanged chunk against the manifest is a no-op (minimal plan)', () => {
    const plan = planIndexIngestion([record()], [manifestEntry()]);
    assert.equal(plan.upserts.length, 0);
    assert.equal(plan.tombstones.length, 0);
    assert.equal(plan.rejected.length, 0);
    assert.deepEqual(plan.noops, ['SYN-C-1']);
  });

  it('changed textHash or level against the manifest plans an upsert', () => {
    const changedText = planIndexIngestion(
      [record({ textHash: 'syn-hash-2', updatedAt: '2026-12-25T11:00:00.000Z' })],
      [manifestEntry()],
    );
    assert.equal(changedText.upserts.length, 1);
    const changedLevel = planIndexIngestion(
      [record({ level: 'C', updatedAt: '2026-12-25T11:00:00.000Z' })],
      [manifestEntry()],
    );
    assert.equal(changedLevel.upserts.length, 1);
    assert.equal(changedLevel.upserts[0]?.level, 'C');
  });

  it('rejects a stale update older than the manifest entry', () => {
    const plan = planIndexIngestion(
      [record({ textHash: 'syn-hash-old', updatedAt: '2026-12-24T10:00:00.000Z' })],
      [manifestEntry()],
    );
    assert.equal(plan.upserts.length, 0);
    assert.deepEqual(
      plan.rejected.map((r) => [r.chunkId, r.reason]),
      [['SYN-C-1', 'stale_update']],
    );
  });

  it('duplicate chunkIds in one batch fail closed with no partial plan', () => {
    assert.throws(
      () =>
        planIndexIngestion(
          [record(), record({ level: 'C' }), record({ chunkId: 'SYN-C-9' })],
          [],
        ),
      (error: unknown) =>
        error instanceof IndexIngestionError && error.code === 'DUPLICATE_CHUNK_ID',
    );
  });

  it('duplicate chunkIds in the manifest fail closed', () => {
    assert.throws(
      () => planIndexIngestion([record()], [manifestEntry(), manifestEntry()]),
      (error: unknown) =>
        error instanceof IndexIngestionError && error.code === 'DUPLICATE_MANIFEST_CHUNK_ID',
    );
  });

  it('malformed records are rejected with a reason code only, no input echoed', () => {
    const plan = planIndexIngestion(
      [
        record({ chunkId: 'SYN-C-BADLEVEL', level: 'Z' as never }),
        record({ chunkId: 'SYN-C-BADDATE', updatedAt: 'not-a-date' }),
        record({ chunkId: 'SYN-C-NOHASH', textHash: '' }),
        record({ chunkId: '', judgmentId: 'SYN-J-SECRET' }),
      ],
      [],
    );
    assert.equal(plan.upserts.length, 0);
    assert.equal(plan.rejected.length, 4);
    for (const rejected of plan.rejected) {
      assert.equal(rejected.reason, 'invalid_record');
      assert.deepEqual(Object.keys(rejected).sort(), ['chunkId', 'reason']);
    }
    assert.ok(!JSON.stringify(plan).includes('SYN-J-SECRET'));
    assert.ok(!JSON.stringify(plan).includes('not-a-date'));
  });

  it('rejected/tombstone entries carry no text, hash or judgment text fields', () => {
    const plan = planIndexIngestion(
      [record({ level: 'D', textHash: 'syn-secret-hash' })],
      [manifestEntry()],
    );
    assert.equal(plan.tombstones.length, 1);
    assert.ok(!JSON.stringify(plan).includes('syn-secret-hash'));
    assert.deepEqual(Object.keys(plan.tombstones[0] ?? {}).sort(), [
      'chunkId',
      'idempotencyKey',
      'reason',
    ]);
  });

  it('is deterministic: input order does not change the plan', () => {
    const batch = [
      record({ chunkId: 'SYN-C-3', level: 'C' }),
      record({ chunkId: 'SYN-C-1' }),
      record({ chunkId: 'SYN-C-2', level: 'D' }),
      record({ chunkId: 'SYN-C-4', quarantine: true }),
    ];
    const manifest = [manifestEntry({ chunkId: 'SYN-C-4' })];
    const forward = planIndexIngestion(batch, manifest);
    const reversed = planIndexIngestion([...batch].reverse(), manifest);
    assert.deepEqual(forward, reversed);
    assert.deepEqual(
      forward.upserts.map((u) => u.chunkId),
      ['SYN-C-1', 'SYN-C-3'],
    );
  });

  it('manifest chunks absent from the batch are left alone (no implicit tombstone)', () => {
    const plan = planIndexIngestion([], [manifestEntry()]);
    assert.deepEqual(plan, {
      dryRun: true,
      upserts: [],
      tombstones: [],
      rejected: [],
      noops: [],
    });
  });

  it('does not mutate its inputs', () => {
    const batch = [record()];
    const manifest = [manifestEntry()];
    const snapshot = JSON.stringify({ batch, manifest });
    planIndexIngestion(batch, manifest);
    assert.equal(JSON.stringify({ batch, manifest }), snapshot);
  });
});

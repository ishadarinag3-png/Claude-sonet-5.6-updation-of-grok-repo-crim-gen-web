import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIngestionIdempotencyKey,
  planIndexIngestion,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
  type IndexManifestEntry,
} from '../../lib/search/index-ingestion.server';
import {
  applyIndexIngestionPlan,
  decodeIndexApplyCheckpoint,
  IndexApplyError,
  MAX_APPLY_BATCH_SIZE,
  MAX_PLAN_OPERATIONS,
  type IndexApplyLedger,
  type IndexBatchAck,
  type IndexIngestWriter,
  type IndexWriterBatch,
} from '../../lib/search/index-ingest-applier.server';

// Synthetic fixtures only: no real judgment, person, citation or corpus.
// Gate 0 remains open, Level A remains 0, pilot remains unintegrated.
// The applier only ever talks to an injected writer fake here — no live
// index, no network, no bulk ingestion.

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

/** Plan with `count` eligible upserts SYN-C-000.. in chunkId order. */
function upsertPlan(count: number): IndexIngestionPlan {
  const records = Array.from({ length: count }, (_, i) =>
    record({
      chunkId: `SYN-C-${String(i).padStart(3, '0')}`,
      textHash: `syn-hash-${i}`,
    }),
  );
  return planIndexIngestion(records, []);
}

class FakeWriter implements IndexIngestWriter {
  batches: IndexWriterBatch[] = [];
  /** Simulated index effect, deduplicated by operation idempotency key. */
  effects = new Map<string, string>();
  failOnBatchIndex: number | null = null;
  ackOverride: unknown = undefined;

  async applyBatch(batch: IndexWriterBatch): Promise<IndexBatchAck> {
    this.batches.push(batch);
    if (this.failOnBatchIndex === batch.batchIndex) {
      throw new Error('synthetic writer failure with SYN-C-999 in message');
    }
    let already = batch.operations.length > 0;
    for (const op of batch.operations) {
      if (!this.effects.has(op.idempotencyKey)) {
        this.effects.set(op.idempotencyKey, op.kind);
        already = false;
      }
    }
    if (this.ackOverride !== undefined) {
      return this.ackOverride as IndexBatchAck;
    }
    return { status: already ? 'already_applied' : 'applied' };
  }
}

class FakeLedger implements IndexApplyLedger {
  keys = new Set<string>();
  failRecord = false;

  async has(idempotencyKey: string): Promise<boolean> {
    return this.keys.has(idempotencyKey);
  }

  async record(idempotencyKeys: readonly string[]): Promise<void> {
    if (this.failRecord) throw new Error('synthetic ledger failure');
    for (const key of idempotencyKeys) this.keys.add(key);
  }
}

describe('applyIndexIngestionPlan', () => {
  it('applies tombstones before upserts in bounded batches and completes', async () => {
    const plan = planIndexIngestion(
      [
        record({ chunkId: 'SYN-C-A', textHash: 'h-a' }),
        record({ chunkId: 'SYN-C-B', textHash: 'h-b' }),
        record({ chunkId: 'SYN-C-Q', quarantine: true }),
      ],
      [manifestEntry({ chunkId: 'SYN-C-Q' })],
    );
    const writer = new FakeWriter();
    const result = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.checkpoint, null);
    assert.equal(result.totalOperations, 3);
    assert.equal(result.totalBatches, 2);
    assert.equal(result.batchesCommitted, 2);
    assert.equal(result.upsertsApplied, 2);
    assert.equal(result.tombstonesApplied, 1);
    assert.equal(writer.batches.length, 2);
    assert.ok(writer.batches.every((b) => b.operations.length <= 2));
    // Tombstone (eviction) is in the first batch, before any upsert.
    assert.equal(writer.batches[0]?.operations[0]?.kind, 'tombstone');
    assert.equal(writer.batches[0]?.operations[0]?.chunkId, 'SYN-C-Q');
    // Report carries counts only, never chunk ids.
    assert.ok(!JSON.stringify(result).includes('SYN-C'));
  });

  it('rejects batch sizes outside the hard cap with zero writes', async () => {
    const plan = upsertPlan(3);
    for (const batchSize of [0, -1, 1.5, Number.NaN, MAX_APPLY_BATCH_SIZE + 1]) {
      const writer = new FakeWriter();
      await assert.rejects(
        applyIndexIngestionPlan(plan, writer, { batchSize }),
        (error: unknown) =>
          error instanceof IndexApplyError &&
          error.code === 'INVALID_BATCH_SIZE',
      );
      assert.equal(writer.batches.length, 0);
    }
  });

  it('dry-run validates and counts but performs zero writes', async () => {
    const writer = new FakeWriter();
    const result = await applyIndexIngestionPlan(upsertPlan(5), writer, {
      batchSize: 2,
      dryRun: true,
    });
    assert.equal(result.status, 'dry_run');
    assert.equal(result.dryRun, true);
    assert.equal(result.totalOperations, 5);
    assert.equal(result.totalBatches, 3);
    assert.equal(result.batchesCommitted, 0);
    assert.equal(result.upsertsApplied, 0);
    assert.equal(writer.batches.length, 0);
    assert.equal(writer.effects.size, 0);
  });

  it('re-apply with a ledger skips every operation: no duplicate effect', async () => {
    const plan = upsertPlan(4);
    const writer = new FakeWriter();
    const ledger = new FakeLedger();
    const first = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
      ledger,
    });
    assert.equal(first.status, 'completed');
    assert.equal(writer.effects.size, 4);
    const callsAfterFirst = writer.batches.length;

    const second = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
      ledger,
    });
    assert.equal(second.status, 'completed');
    assert.equal(second.operationsSkippedIdempotent, 4);
    assert.equal(second.upsertsApplied, 0);
    assert.equal(writer.batches.length, callsAfterFirst);
    assert.equal(writer.effects.size, 4);
  });

  it('re-apply without a ledger passes identical keys so a deduping writer has no duplicate effect', async () => {
    const plan = upsertPlan(3);
    const writer = new FakeWriter();
    await applyIndexIngestionPlan(plan, writer, { batchSize: 2 });
    const firstKeys = writer.batches.flatMap((b) =>
      b.operations.map((op) => op.idempotencyKey),
    );
    const second = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
    });
    const secondKeys = writer.batches
      .slice(2)
      .flatMap((b) => b.operations.map((op) => op.idempotencyKey));
    assert.deepEqual(secondKeys, firstKeys);
    assert.equal(writer.effects.size, 3);
    assert.equal(second.operationsSkippedIdempotent, 3);
    assert.equal(second.upsertsApplied, 0);
  });

  it('partial batch failure checkpoints at the last committed batch and resume does not re-apply it', async () => {
    const plan = upsertPlan(6);
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 1;
    const failed = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
    });
    assert.equal(failed.status, 'partial_failure');
    assert.equal(failed.batchesCommitted, 1);
    assert.equal(failed.upsertsApplied, 2);
    assert.equal(failed.failure?.batchIndex, 1);
    assert.equal(failed.failure?.reason, 'writer_failed');
    // Writer error text (which may contain ids) is never echoed.
    assert.ok(!JSON.stringify(failed).includes('SYN-C-999'));
    assert.ok(failed.checkpoint);
    const decoded = decodeIndexApplyCheckpoint(failed.checkpoint as string);
    assert.equal(decoded.nextBatchIndex, 1);
    assert.equal(decoded.batchSize, 2);
    assert.equal(decoded.planFingerprint, failed.planFingerprint);

    writer.failOnBatchIndex = null;
    const batchesBeforeResume = writer.batches.length;
    const resumed = await applyIndexIngestionPlan(plan, writer, {
      checkpoint: failed.checkpoint as string,
    });
    assert.equal(resumed.status, 'completed');
    assert.equal(resumed.checkpoint, null);
    assert.equal(resumed.batchesCommitted, 2);
    assert.equal(resumed.upsertsApplied, 4);
    const resumedIndexes = writer.batches
      .slice(batchesBeforeResume)
      .map((b) => b.batchIndex);
    assert.deepEqual(resumedIndexes, [1, 2]);
    assert.equal(writer.effects.size, 6);
  });

  it('maxBatches bounds one invocation and the checkpoint resumes the rest', async () => {
    const plan = upsertPlan(6);
    const writer = new FakeWriter();
    const first = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
      maxBatches: 1,
    });
    assert.equal(first.status, 'incomplete');
    assert.equal(first.batchesCommitted, 1);
    assert.ok(first.checkpoint);

    const rest = await applyIndexIngestionPlan(plan, writer, {
      checkpoint: first.checkpoint as string,
    });
    assert.equal(rest.status, 'completed');
    assert.equal(rest.batchesCommitted, 2);
    assert.equal(writer.effects.size, 6);
  });

  it('rejects tampered, foreign-plan and batch-size-mismatched checkpoints with zero writes', async () => {
    const plan = upsertPlan(4);
    const writer = new FakeWriter();
    const first = await applyIndexIngestionPlan(plan, writer, {
      batchSize: 2,
      maxBatches: 1,
    });
    const token = first.checkpoint as string;
    const calls = writer.batches.length;

    const tampered = `${token.slice(0, -2)}xx`;
    await assert.rejects(
      applyIndexIngestionPlan(plan, writer, { checkpoint: tampered }),
      (error: unknown) =>
        error instanceof IndexApplyError &&
        error.code === 'INVALID_CHECKPOINT',
    );
    await assert.rejects(
      applyIndexIngestionPlan(upsertPlan(5), writer, { checkpoint: token }),
      (error: unknown) =>
        error instanceof IndexApplyError &&
        error.code === 'CHECKPOINT_PLAN_MISMATCH',
    );
    await assert.rejects(
      applyIndexIngestionPlan(plan, writer, {
        checkpoint: token,
        batchSize: 3,
      }),
      (error: unknown) =>
        error instanceof IndexApplyError &&
        error.code === 'CHECKPOINT_BATCH_SIZE_MISMATCH',
    );
    await assert.rejects(
      applyIndexIngestionPlan(plan, writer, { checkpoint: 'not-a-token' }),
      (error: unknown) =>
        error instanceof IndexApplyError &&
        error.code === 'INVALID_CHECKPOINT',
    );
    assert.equal(writer.batches.length, calls);
  });

  it('fails closed on a Level D upsert anywhere in the plan, before any write', async () => {
    const plan = upsertPlan(2);
    const poisoned = {
      ...plan,
      upserts: [
        ...plan.upserts,
        {
          chunkId: 'SYN-C-D',
          judgmentId: 'SYN-J-1',
          level: 'D',
          officialVerifiedBadge: false,
          idempotencyKey: computeIngestionIdempotencyKey({
            judgmentId: 'SYN-J-1',
            chunkId: 'SYN-C-D',
            textHash: 'h-d',
          }),
          textHash: 'h-d',
          updatedAt: '2026-12-25T10:00:00.000Z',
        },
      ],
    } as unknown as IndexIngestionPlan;
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlan(poisoned, writer, { batchSize: 1 }),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );
    assert.equal(writer.batches.length, 0);
  });

  it('fails closed on any officialVerified badge claim while Level A is 0', async () => {
    const plan = upsertPlan(1);
    const claimed = {
      ...plan,
      upserts: plan.upserts.map((u) => ({
        ...u,
        level: 'A' as const,
        officialVerifiedBadge: true,
      })),
    };
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlan(claimed, writer, {}),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );
    assert.equal(writer.batches.length, 0);
  });

  it('fails closed on a mismatched idempotency key and on duplicate chunkIds', async () => {
    const plan = upsertPlan(2);
    const writer = new FakeWriter();
    const badKey = {
      ...plan,
      upserts: plan.upserts.map((u, i) =>
        i === 0 ? { ...u, idempotencyKey: 'f'.repeat(64) } : u,
      ),
    };
    await assert.rejects(
      applyIndexIngestionPlan(badKey, writer, {}),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );

    const duplicate = {
      ...plan,
      tombstones: [
        {
          chunkId: plan.upserts[0]?.chunkId as string,
          reason: 'quarantined' as const,
          idempotencyKey: 'e'.repeat(64),
        },
      ],
    };
    await assert.rejects(
      applyIndexIngestionPlan(duplicate, writer, {}),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );
    assert.equal(writer.batches.length, 0);
  });

  it('honours tombstones and never writes rejected or noop entries', async () => {
    const plan = planIndexIngestion(
      [
        record(), // SYN-C-1, unchanged vs manifest => noop
        record({ chunkId: 'SYN-C-D', level: 'D' }),
        record({ chunkId: 'SYN-C-HOLD', privacyHoldout: true }),
      ],
      [manifestEntry(), manifestEntry({ chunkId: 'SYN-C-HOLD' })],
    );
    assert.equal(plan.noops.length, 1);
    assert.equal(plan.rejected.length, 1);
    assert.equal(plan.tombstones.length, 1);
    const writer = new FakeWriter();
    const result = await applyIndexIngestionPlan(plan, writer, {});
    assert.equal(result.status, 'completed');
    assert.equal(result.totalOperations, 1);
    assert.equal(result.tombstonesApplied, 1);
    const ops = writer.batches.flatMap((b) => b.operations);
    assert.equal(ops.length, 1);
    assert.equal(ops[0]?.kind, 'tombstone');
    if (ops[0]?.kind === 'tombstone') {
      assert.equal(ops[0].reason, 'privacy_holdout');
    }
  });

  it('an invalid writer acknowledgement does not advance the checkpoint', async () => {
    const writer = new FakeWriter();
    writer.ackOverride = { status: 'maybe' };
    const result = await applyIndexIngestionPlan(upsertPlan(2), writer, {
      batchSize: 2,
    });
    assert.equal(result.status, 'partial_failure');
    assert.equal(result.failure?.reason, 'writer_ack_invalid');
    assert.equal(result.batchesCommitted, 0);
    assert.equal(
      decodeIndexApplyCheckpoint(result.checkpoint as string).nextBatchIndex,
      0,
    );
  });

  it('a ledger record failure leaves the checkpoint at the unconfirmed batch', async () => {
    const writer = new FakeWriter();
    const ledger = new FakeLedger();
    ledger.failRecord = true;
    const result = await applyIndexIngestionPlan(upsertPlan(2), writer, {
      batchSize: 2,
      ledger,
    });
    assert.equal(result.status, 'partial_failure');
    assert.equal(result.failure?.reason, 'ledger_failed');
    assert.equal(result.batchesCommitted, 0);
    assert.equal(
      decodeIndexApplyCheckpoint(result.checkpoint as string).nextBatchIndex,
      0,
    );
  });

  it('empty plan completes with zero writes; oversized plan is rejected before validation cost', async () => {
    const writer = new FakeWriter();
    const empty = await applyIndexIngestionPlan(planIndexIngestion([], []), writer, {});
    assert.equal(empty.status, 'completed');
    assert.equal(empty.totalBatches, 0);
    assert.equal(writer.batches.length, 0);

    const oversized = {
      dryRun: true,
      upserts: Array.from({ length: MAX_PLAN_OPERATIONS + 1 }, () => ({})),
      tombstones: [],
      rejected: [],
      noops: [],
    } as unknown as IndexIngestionPlan;
    await assert.rejects(
      applyIndexIngestionPlan(oversized, writer, {}),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'PLAN_TOO_LARGE',
    );
    assert.equal(writer.batches.length, 0);
  });

  it('does not mutate the plan', async () => {
    const plan = upsertPlan(3);
    const snapshot = JSON.stringify(plan);
    await applyIndexIngestionPlan(plan, new FakeWriter(), { batchSize: 2 });
    assert.equal(JSON.stringify(plan), snapshot);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  planIndexIngestion,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
} from '../../lib/search/index-ingestion.server';
import {
  decodeIndexApplyCheckpoint,
  type IndexBatchAck,
  type IndexWriterBatch,
} from '../../lib/search/index-ingest-applier.server';
import {
  InMemoryIndexApplyLedgerStore,
  createDurableIndexApplyLedger,
  type IndexApplyLedgerRecord,
  type IndexApplyLedgerStore,
} from '../../lib/search/index-apply-ledger.server';
import { createIndexApplyAlertTracker } from '../../lib/search/index-apply-alerting.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
  type AlertDispatchResult,
  type AlertInput,
} from '../../lib/ops-alerting.server';
import {
  runIndexApplyOrchestration,
  type IndexApplyOrchestrationDeps,
  type IndexApplyOrchestrationInput,
  type SimulatedIndexApplyWriter,
} from '../../lib/search/index-apply-orchestration.server';

// Synthetic fixtures only. Gate 0 open, Level A 0, pilot unintegrated,
// payments/external AI OFF, indexing OFF. The orchestrator is dry-run /
// simulated only: writer ack, then ONE atomic ledger recordBatch
// (keys + checkpoint in a single CAS) per batch, via the alerting
// wrapper. Live mode is refused before anything is touched.

const SECRET_CHUNK = 'SYN-C-SECRET-999';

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

function upsertPlan(count: number): IndexIngestionPlan {
  return planIndexIngestion(
    Array.from({ length: count }, (_, i) =>
      record({
        chunkId: `SYN-C-${String(i).padStart(3, '0')}`,
        textHash: `syn-hash-${i}`,
      }),
    ),
    [],
  );
}

class FakeSimulatedWriter implements SimulatedIndexApplyWriter {
  readonly kind = 'simulated' as const;
  readonly live = false as const;
  batches: IndexWriterBatch[] = [];
  effects = new Set<string>();
  failOnBatchIndex: number | null = null;
  badAckOnBatchIndex: number | null = null;

  async applyBatch(batch: IndexWriterBatch): Promise<IndexBatchAck> {
    this.batches.push(batch);
    if (this.failOnBatchIndex === batch.batchIndex) {
      throw new Error(`synthetic writer failure for ${SECRET_CHUNK}`);
    }
    if (this.badAckOnBatchIndex === batch.batchIndex) {
      return { status: 'maybe' } as never;
    }
    let already = batch.operations.length > 0;
    for (const op of batch.operations) {
      if (!this.effects.has(op.idempotencyKey)) {
        this.effects.add(op.idempotencyKey);
        already = false;
      }
    }
    return { status: already ? 'already_applied' : 'applied' };
  }
}

/** Delegating store that counts reads/writes and can fail CAS on demand. */
class CountingStore implements IndexApplyLedgerStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  reads = 0;
  casAttempts = 0;
  casRecords: IndexApplyLedgerRecord[] = [];
  failCasWhen: ((next: IndexApplyLedgerRecord) => boolean) | null = null;

  constructor(
    readonly inner: InMemoryIndexApplyLedgerStore =
      new InMemoryIndexApplyLedgerStore(),
  ) {}

  async read(key: string): Promise<unknown | null> {
    this.reads += 1;
    return this.inner.read(key);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: IndexApplyLedgerRecord,
  ): Promise<boolean> {
    this.casAttempts += 1;
    if (this.failCasWhen?.(next)) {
      throw new Error(`synthetic ledger failure for ${SECRET_CHUNK}`);
    }
    const swapped = await this.inner.compareAndSwap(
      key,
      expectedVersion,
      next,
    );
    if (swapped) this.casRecords.push(structuredClone(next));
    return swapped;
  }
}

function harness() {
  const sink = createInMemoryAlertSink();
  const real = createAlertDispatcher({ sink, cooldownMs: 60_000 });
  const alertDispatcher: AlertDispatcher = {
    dispatch: (input: AlertInput): Promise<AlertDispatchResult> =>
      real.dispatch(input),
  };
  return {
    sink,
    deps: (
      over: Partial<IndexApplyOrchestrationDeps> = {},
    ): IndexApplyOrchestrationDeps => ({
      ledgerStore: new CountingStore(),
      alertDispatcher,
      alertTracker: createIndexApplyAlertTracker({ cooldownMs: 60_000 }),
      now: () => new Date('2026-12-26T00:00:00.000Z'),
      ...over,
    }),
  };
}

function input(
  over: Partial<IndexApplyOrchestrationInput> = {},
): IndexApplyOrchestrationInput {
  return { mode: 'simulate', plan: upsertPlan(5), batchSize: 2, ...over };
}

describe('runIndexApplyOrchestration refusals (fail closed, zero writes)', () => {
  it('refuses live mode and any unknown mode before touching writer/store', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    for (const mode of ['live', 'apply', '', undefined] as const) {
      const result = await runIndexApplyOrchestration(
        input({ mode: mode as never }),
        h.deps({ writer, ledgerStore: store }),
      );
      assert.equal(result.status, 'refused');
      assert.ok(result.reasons.includes('live_mode_refused'));
      assert.equal(result.indexingEnabled, false);
      assert.equal(result.provider, 'off');
      assert.equal(result.liveIndexTouched, false);
    }
    assert.equal(writer.batches.length, 0);
    assert.equal(store.reads, 0);
    assert.equal(store.casAttempts, 0);
  });

  it('refuses missing store, missing/non-simulated writer, durable store in simulate', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();

    const noStore = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: undefined }),
    );
    assert.equal(noStore.status, 'refused');
    assert.ok(noStore.reasons.includes('missing_ledger_store'));

    const noWriter = await runIndexApplyOrchestration(input(), h.deps({}));
    assert.equal(noWriter.status, 'refused');
    assert.ok(noWriter.reasons.includes('missing_simulated_writer'));

    const liveWriter = {
      kind: 'opensearch',
      live: true,
      applyBatch: writer.applyBatch.bind(writer),
    };
    const notSimulated = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer: liveWriter as never }),
    );
    assert.equal(notSimulated.status, 'refused');
    assert.ok(notSimulated.reasons.includes('writer_not_simulated'));

    const durableStore: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      read: async () => null,
      compareAndSwap: async () => true,
    };
    const durable = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: durableStore }),
    );
    assert.equal(durable.status, 'refused');
    assert.ok(durable.reasons.includes('ledger_store_not_simulation_safe'));
    assert.equal(writer.batches.length, 0);
  });

  it('dry-run performs zero writer calls and zero ledger writes', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const result = await runIndexApplyOrchestration(
      input({ mode: 'dry_run' }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'dry_run');
    assert.equal(result.counts.totalOperations, 5);
    assert.equal(result.counts.totalBatches, 3);
    assert.equal(result.counts.batchesCommitted, 0);
    assert.equal(result.counts.ledgerAppliedCount, 0);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, null);
    assert.equal(writer.batches.length, 0);
    assert.equal(store.casAttempts, 0);
    assert.equal(h.sink.records.length, 0);
  });

  it('refuses an invalid plan with zero writes and one counts-only alert', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const plan = upsertPlan(2);
    plan.upserts[0] = {
      ...plan.upserts[0],
      chunkId: SECRET_CHUNK,
      idempotencyKey: 'f'.repeat(64), // tampered: does not recompute
    };
    const result = await runIndexApplyOrchestration(
      input({ plan }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('plan_validation_failed'));
    assert.equal(result.applyErrorCode, 'INVALID_PLAN');
    assert.equal(writer.batches.length, 0);
    assert.equal(store.casAttempts, 0);
    assert.equal(h.sink.records.length, 1);
    assert.ok(!JSON.stringify(h.sink.records[0]).includes(SECRET_CHUNK));
  });

  it('refuses a checkpoint token not backed by the ledger record', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const storeA = new CountingStore();
    const first = await runIndexApplyOrchestration(
      input({ maxBatches: 1 }),
      h.deps({ writer, ledgerStore: storeA }),
    );
    assert.equal(first.status, 'simulated_incomplete');
    assert.ok(first.checkpointToken);

    const writerB = new FakeSimulatedWriter();
    const resumed = await runIndexApplyOrchestration(
      input({ checkpointToken: first.checkpointToken }),
      h.deps({ writer: writerB, ledgerStore: new CountingStore() }),
    );
    assert.equal(resumed.status, 'refused');
    assert.ok(resumed.reasons.includes('checkpoint_not_backed_by_ledger'));
    assert.equal(writerB.batches.length, 0);
  });

  it('refuses restarting behind the ledger checkpoint (no regression)', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const done = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(done.status, 'simulated_completed');

    const again = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(again.status, 'refused');
    assert.ok(again.reasons.includes('checkpoint_behind_ledger'));
    assert.equal(writer.batches.length, 3);
  });
});

describe('runIndexApplyOrchestration simulated apply (atomic per batch)', () => {
  it('commits keys+checkpoint in one CAS per batch after writer ack', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const result = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.batchesCommitted, 3);
    assert.equal(result.counts.upsertsApplied, 5);
    assert.equal(result.counts.nextBatchIndex, 3);
    assert.equal(result.counts.ledgerAppliedCount, 5);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, 3);
    assert.equal(result.checkpointToken, null);
    assert.deepEqual(
      writer.batches.map((b) => b.batchIndex),
      [0, 1, 2],
    );
    // Exactly one CAS per batch, each carrying that batch's keys AND
    // the advanced checkpoint together (never keys-then-checkpoint).
    assert.equal(store.casRecords.length, 3);
    assert.deepEqual(
      store.casRecords.map((r) => [
        r.appliedCount,
        r.checkpoint?.nextBatchIndex,
      ]),
      [
        [2, 1],
        [4, 2],
        [5, 3],
      ],
    );
    assert.equal(h.sink.records.length, 0);
  });

  it('maxBatches bounds the run and the token resumes exactly there', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const first = await runIndexApplyOrchestration(
      input({ maxBatches: 1 }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(first.status, 'simulated_incomplete');
    assert.equal(first.counts.ledgerCheckpointNextBatchIndex, 1);
    assert.ok(first.checkpointToken);
    assert.equal(
      decodeIndexApplyCheckpoint(first.checkpointToken).nextBatchIndex,
      1,
    );

    const resumed = await runIndexApplyOrchestration(
      input({ checkpointToken: first.checkpointToken }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.deepEqual(
      writer.batches.map((b) => b.batchIndex),
      [0, 1, 2],
    );
    assert.equal(resumed.counts.ledgerAppliedCount, 5);
  });

  it('writer failure: checkpoint does not advance, one counts-only alert', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    writer.failOnBatchIndex = 1;
    const store = new CountingStore();
    const result = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'partial_failure');
    assert.deepEqual(result.failure, {
      batchIndex: 1,
      reason: 'writer_failed',
    });
    assert.equal(result.counts.batchesCommitted, 1);
    assert.equal(result.counts.ledgerAppliedCount, 2);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, 1);
    assert.ok(result.checkpointToken);
    assert.equal(
      decodeIndexApplyCheckpoint(result.checkpointToken).nextBatchIndex,
      1,
    );
    assert.equal(h.sink.records.length, 1);
    const alertJson = JSON.stringify(h.sink.records[0]);
    assert.ok(!alertJson.includes(SECRET_CHUNK));
    assert.ok(!alertJson.includes(result.planFingerprint ?? 'none'));

    // Resume after fixing the writer: only batches 1..2 are attempted.
    writer.failOnBatchIndex = null;
    const resumed = await runIndexApplyOrchestration(
      input({ checkpointToken: result.checkpointToken }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.deepEqual(
      writer.batches.map((b) => b.batchIndex),
      [0, 1, 1, 2],
    );
  });

  it('ledger failure after ack: keys and checkpoint both stay unrecorded (atomic)', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    // Fail the CAS that would advance the checkpoint past batch 1.
    store.failCasWhen = (next) => next.checkpoint?.nextBatchIndex === 2;
    const result = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'partial_failure');
    assert.deepEqual(result.failure, {
      batchIndex: 1,
      reason: 'ledger_failed',
    });
    // Atomicity: batch 1 keys were NOT recorded without the checkpoint.
    assert.equal(result.counts.ledgerAppliedCount, 2);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, 1);
    const ledger = createDurableIndexApplyLedger(store.inner);
    const summary = await ledger.summary(result.planFingerprint as string);
    assert.equal(summary.appliedCount, 2);
    assert.equal(summary.checkpoint?.nextBatchIndex, 1);
    assert.equal(h.sink.records.length, 1);
    assert.ok(!JSON.stringify(h.sink.records[0]).includes(SECRET_CHUNK));

    // Replay is safe via writer key deduplication and then commits.
    store.failCasWhen = null;
    const resumed = await runIndexApplyOrchestration(
      input({ checkpointToken: result.checkpointToken }),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.equal(resumed.counts.ledgerAppliedCount, 5);
    assert.equal(writer.effects.size, 5);
  });

  it('malformed writer ack: nothing recorded, checkpoint stays at batch 0', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    writer.badAckOnBatchIndex = 0;
    const store = new CountingStore();
    const result = await runIndexApplyOrchestration(
      input(),
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'partial_failure');
    assert.deepEqual(result.failure, {
      batchIndex: 0,
      reason: 'writer_ack_invalid',
    });
    assert.equal(result.counts.ledgerAppliedCount, 0);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, null);
    assert.equal(store.casRecords.length, 0);
    assert.equal(h.sink.records.length, 1);
  });

  it('all-skipped batch advances the checkpoint without a writer call', async () => {
    const h = harness();
    const plan = upsertPlan(4);
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    // Pre-record batch 0 keys with checkpoint still at 0 (e.g. recorded
    // by the older keys-only adapter path).
    const dry = await runIndexApplyOrchestration(
      { mode: 'dry_run', plan, batchSize: 2 },
      h.deps({ writer, ledgerStore: store }),
    );
    const ledger = createDurableIndexApplyLedger(store.inner);
    await ledger.recordBatch({
      planFingerprint: dry.planFingerprint as string,
      idempotencyKeys: plan.upserts.slice(0, 2).map((u) => u.idempotencyKey),
      checkpoint: { batchSize: 2, nextBatchIndex: 0, totalBatches: 2 },
    });

    const result = await runIndexApplyOrchestration(
      { mode: 'simulate', plan, batchSize: 2 },
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.operationsSkippedIdempotent, 2);
    assert.deepEqual(
      writer.batches.map((b) => b.batchIndex),
      [1],
    );
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, 2);
    assert.equal(result.counts.ledgerAppliedCount, 4);
  });

  it('checkpoint-advance failure on an all-skipped batch fails closed + alerts', async () => {
    const h = harness();
    const plan = upsertPlan(4);
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const dry = await runIndexApplyOrchestration(
      { mode: 'dry_run', plan, batchSize: 2 },
      h.deps({ writer, ledgerStore: store }),
    );
    const ledger = createDurableIndexApplyLedger(store.inner);
    await ledger.recordBatch({
      planFingerprint: dry.planFingerprint as string,
      idempotencyKeys: plan.upserts.slice(0, 2).map((u) => u.idempotencyKey),
      checkpoint: { batchSize: 2, nextBatchIndex: 0, totalBatches: 2 },
    });
    store.failCasWhen = (next) => next.checkpoint?.nextBatchIndex === 1;

    const result = await runIndexApplyOrchestration(
      { mode: 'simulate', plan, batchSize: 2 },
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'partial_failure');
    assert.deepEqual(result.failure, {
      batchIndex: 0,
      reason: 'ledger_failed',
    });
    assert.equal(result.counts.nextBatchIndex, 0);
    assert.equal(result.counts.ledgerCheckpointNextBatchIndex, 0);
    assert.equal(writer.batches.length, 0);
    assert.equal(h.sink.records.length, 1);
    assert.ok(!JSON.stringify(h.sink.records[0]).includes(SECRET_CHUNK));
  });

  it('empty plan simulates to completion with zero writes', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    const store = new CountingStore();
    const result = await runIndexApplyOrchestration(
      { mode: 'simulate', plan: upsertPlan(0), batchSize: 2 },
      h.deps({ writer, ledgerStore: store }),
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.totalBatches, 0);
    assert.equal(writer.batches.length, 0);
    assert.equal(store.casAttempts, 0);
  });
});

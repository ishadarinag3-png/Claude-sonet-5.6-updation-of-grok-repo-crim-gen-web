import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIngestionIdempotencyKey,
  planIndexIngestion,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
} from '../../lib/search/index-ingestion.server';
import type {
  IndexBatchAck,
  IndexWriterBatch,
} from '../../lib/search/index-ingest-applier.server';
import {
  InMemoryIndexApplyLedgerStore,
  createDurableIndexApplyLedger,
  type IndexApplyLedgerRecord,
  type IndexApplyLedgerStore,
} from '../../lib/search/index-apply-ledger.server';
import {
  buildIndexSnapshotManifest,
  type IndexSnapshotManifest,
} from '../../lib/search/index-snapshot.server';
import { createIndexApplyAlertTracker } from '../../lib/search/index-apply-alerting.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
  type AlertDispatchResult,
  type AlertInput,
} from '../../lib/ops-alerting.server';
import {
  decideIndexPipelineResume,
  runIndexPipelineDryRun,
  type IndexPipelineDeps,
  type IndexPipelineInput,
  type SimulatedIndexWriter,
} from '../../lib/search/index-pipeline.server';

// Synthetic fixtures only. Gate 0 open, Level A 0, pilot unintegrated,
// payments/external AI OFF. The coordinator is dry-run only: no live
// index, no provider, indexing OFF. Simulation runs only against an
// explicitly simulated writer and an in-memory ledger store.

const SECRET_CHUNK = 'SYN-C-SECRET-999';
const SECRET_JUDGMENT = 'SYN-J-SECRET-999';
const H = (c: string) => c.repeat(64);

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

/** Plan with `count` Level B upserts SYN-C-000.. */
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

/** Source snapshot accounting for `bChunks` Level B chunks. */
function snapshot(
  overrides: Partial<Parameters<typeof buildIndexSnapshotManifest>[0]> = {},
  bChunks = 10,
): IndexSnapshotManifest {
  return buildIndexSnapshotManifest({
    corpusVersion: 'synthetic-corpus-v2',
    createdAt: '2026-12-20T10:00:00.000Z',
    entries: [
      { level: 'B', chunkCount: bChunks, contentHash: H('a'), indexed: true },
      { level: 'D', chunkCount: 2, contentHash: H('c'), indexed: false },
    ],
    ...overrides,
  });
}

class FakeSimulatedWriter implements SimulatedIndexWriter {
  readonly kind = 'simulated' as const;
  readonly live = false as const;
  batches: IndexWriterBatch[] = [];
  effects = new Set<string>();
  failOnBatchIndex: number | null = null;

  async applyBatch(batch: IndexWriterBatch): Promise<IndexBatchAck> {
    this.batches.push(batch);
    if (this.failOnBatchIndex === batch.batchIndex) {
      throw new Error(`synthetic writer failure for ${SECRET_CHUNK}`);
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

/** Delegating store that records every CAS and can fail one on demand. */
class CountingStore implements IndexApplyLedgerStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  casAttempts = 0;
  casRecords: IndexApplyLedgerRecord[] = [];
  failCasWhen: ((next: IndexApplyLedgerRecord) => boolean) | null = null;

  constructor(
    readonly inner: InMemoryIndexApplyLedgerStore =
      new InMemoryIndexApplyLedgerStore(),
  ) {}

  async read(key: string): Promise<unknown | null> {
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
    deps: (over: Partial<IndexPipelineDeps> = {}): IndexPipelineDeps => ({
      ledgerStore: new InMemoryIndexApplyLedgerStore(),
      alertDispatcher,
      alertTracker: createIndexApplyAlertTracker({ cooldownMs: 60_000 }),
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      ...over,
    }),
  };
}

function input(over: Partial<IndexPipelineInput> = {}): IndexPipelineInput {
  return {
    mode: 'dry_run',
    plan: upsertPlan(3),
    sourceSnapshotManifest: snapshot(),
    expectedCorpusVersion: 'synthetic-corpus-v2',
    batchSize: 2,
    ...over,
  };
}

describe('runIndexPipelineDryRun refusals (fail closed, zero writes)', () => {
  it('refuses live mode and any non-dry-run mode', async () => {
    const h = harness();
    const writer = new FakeSimulatedWriter();
    for (const mode of ['live', 'apply', '', undefined] as const) {
      const result = await runIndexPipelineDryRun(
        input({ mode: mode as never, simulateApply: true }),
        h.deps({ writer }),
      );
      assert.equal(result.status, 'refused');
      assert.ok(result.reasons.includes('live_mode_refused'));
      assert.equal(result.indexingEnabled, false);
      assert.equal(result.provider, 'off');
      assert.equal(result.liveIndexTouched, false);
    }
    assert.equal(writer.batches.length, 0);
  });

  it('refuses missing injected ledger store', async () => {
    const h = harness();
    const result = await runIndexPipelineDryRun(
      input(),
      h.deps({ ledgerStore: undefined }),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('missing_ledger_store'));
  });

  it('refuses simulation without a simulated non-live writer', async () => {
    const h = harness();
    const missing = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps(),
    );
    assert.equal(missing.status, 'refused');
    assert.ok(missing.reasons.includes('missing_simulated_writer'));

    const liveWriter = {
      kind: 'live',
      live: true,
      applyBatch: async () => ({ status: 'applied' as const }),
    };
    const refused = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ writer: liveWriter as never }),
    );
    assert.equal(refused.status, 'refused');
    assert.ok(refused.reasons.includes('writer_not_simulated'));
  });

  it('refuses simulation against a durable ledger store (no key poisoning)', async () => {
    const h = harness();
    const durableStore: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      read: async () => null,
      compareAndSwap: async () => true,
    };
    const result = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ writer: new FakeSimulatedWriter(), ledgerStore: durableStore }),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('ledger_store_not_simulation_safe'));
  });

  it('refuses Level D leakage in the snapshot manifest', async () => {
    const h = harness();
    const leaking = snapshot({
      entries: [
        { level: 'B', chunkCount: 10, contentHash: H('a'), indexed: true },
        { level: 'D', chunkCount: 2, contentHash: H('c'), indexed: true },
      ],
    });
    const result = await runIndexPipelineDryRun(
      input({ sourceSnapshotManifest: leaking }),
      h.deps(),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('level_d_leakage'));
  });

  it('refuses a Level D upsert in the plan without echoing ids', async () => {
    const h = harness();
    const plan = upsertPlan(1);
    const poisoned = {
      ...plan,
      upserts: [
        ...plan.upserts,
        {
          chunkId: SECRET_CHUNK,
          judgmentId: SECRET_JUDGMENT,
          level: 'D',
          officialVerifiedBadge: false,
          idempotencyKey: computeIngestionIdempotencyKey({
            judgmentId: SECRET_JUDGMENT,
            chunkId: SECRET_CHUNK,
            textHash: 'syn-secret-hash',
          }),
          textHash: 'syn-secret-hash',
          updatedAt: '2026-12-25T10:00:00.000Z',
        },
      ],
    } as unknown as IndexIngestionPlan;
    const result = await runIndexPipelineDryRun(
      input({ plan: poisoned }),
      h.deps(),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('level_d_leakage'));
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes(SECRET_CHUNK));
    assert.ok(!serialized.includes(SECRET_JUDGMENT));
  });

  it('refuses snapshot mismatch: foreign corpus, tampered hash, schema', async () => {
    const h = harness();
    const foreign = await runIndexPipelineDryRun(
      input({ expectedCorpusVersion: 'other-corpus-v9' }),
      h.deps(),
    );
    assert.equal(foreign.status, 'refused');
    assert.ok(foreign.reasons.includes('snapshot_mismatch'));

    const tampered = { ...snapshot(), totalChunks: 999 };
    const tamperedResult = await runIndexPipelineDryRun(
      input({ sourceSnapshotManifest: tampered }),
      h.deps(),
    );
    assert.equal(tamperedResult.status, 'refused');
    assert.ok(tamperedResult.reasons.includes('snapshot_invalid'));
    assert.ok(tamperedResult.snapshotReasons.length > 0);

    const futureSchema = snapshot({ schemaVersion: 2 });
    const schemaResult = await runIndexPipelineDryRun(
      input({ sourceSnapshotManifest: futureSchema }),
      h.deps(),
    );
    assert.equal(schemaResult.status, 'refused');
    assert.ok(schemaResult.reasons.includes('snapshot_mismatch'));
  });

  it('refuses plan/snapshot inconsistency (upserts exceed snapshot chunks)', async () => {
    const h = harness();
    const result = await runIndexPipelineDryRun(
      input({ plan: upsertPlan(5), sourceSnapshotManifest: snapshot({}, 3) }),
      h.deps(),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('plan_snapshot_mismatch'));
    assert.equal(result.counts.upserts, 5);
  });

  it('refuses a plan the applier rejects (tampered idempotency key)', async () => {
    const h = harness();
    const plan = upsertPlan(2);
    const tampered = {
      ...plan,
      upserts: plan.upserts.map((u, i) =>
        i === 0 ? { ...u, idempotencyKey: H('f') } : u,
      ),
    };
    const result = await runIndexPipelineDryRun(
      input({ plan: tampered }),
      h.deps(),
    );
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.includes('plan_validation_failed'));
    assert.equal(result.applyErrorCode, 'INVALID_PLAN');
  });
});

describe('runIndexPipelineDryRun dry-run and simulation', () => {
  it('pure dry-run validates, counts, and writes nothing anywhere', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    const result = await runIndexPipelineDryRun(
      input(),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(result.status, 'dry_run');
    assert.equal(result.dryRun, true);
    assert.equal(result.indexingEnabled, false);
    assert.equal(result.provider, 'off');
    assert.equal(result.liveIndexTouched, false);
    assert.deepEqual(result.reasons, []);
    assert.equal(result.counts.upserts, 3);
    assert.equal(result.counts.totalOperations, 3);
    assert.equal(result.counts.totalBatches, 2);
    assert.equal(result.counts.batchesCommitted, 0);
    assert.equal(result.resumeDecision.decision, 'fresh');
    assert.equal(result.checkpointToken, null);
    assert.equal(writer.batches.length, 0);
    assert.equal(h.sink.records.length, 0);
    // Ledger untouched: no record was created by the dry run.
    const ledger = createDurableIndexApplyLedger(store);
    const summary = await ledger.summary(result.planFingerprint as string);
    assert.equal(summary.exists, false);
  });

  it('simulated apply completes, records keys+checkpoint in the ledger', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    const result = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.batchesCommitted, 2);
    assert.equal(result.counts.upsertsApplied, 3);
    assert.equal(writer.batches.length, 2);
    assert.equal(h.sink.records.length, 0);
    const ledger = createDurableIndexApplyLedger(store);
    const summary = await ledger.summary(result.planFingerprint as string);
    assert.equal(summary.appliedCount, 3);
    assert.equal(summary.checkpoint?.nextBatchIndex, 2);
    assert.equal(summary.checkpoint?.totalBatches, 2);

    // Re-run: already complete, writer not called again.
    const again = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(again.status, 'simulated_completed');
    assert.equal(again.resumeDecision.decision, 'already_complete');
    assert.equal(again.counts.batchesCommitted, 0);
    assert.equal(writer.batches.length, 2);
  });

  it('partial failure alerts counts-only once and resumes from checkpoint', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    writer.failOnBatchIndex = 1;
    const deps = h.deps({ ledgerStore: store, writer });
    const failed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(failed.status, 'partial_failure');
    assert.equal(failed.counts.batchesCommitted, 1);
    assert.equal(failed.counts.nextBatchIndex, 1);
    assert.ok(failed.checkpointToken);
    assert.equal(h.sink.records.length, 1);
    const alertJson = JSON.stringify(h.sink.records[0]);
    assert.ok(!alertJson.includes(SECRET_CHUNK));
    assert.ok(!alertJson.includes('SYN-C-'));
    assert.ok(!alertJson.includes(failed.planFingerprint as string));
    assert.ok(!alertJson.includes(failed.checkpointToken as string));

    // Ledger checkpoint matches the token; resume finishes the plan.
    writer.failOnBatchIndex = null;
    const resumed = await runIndexPipelineDryRun(
      input({
        simulateApply: true,
        checkpointToken: failed.checkpointToken as string,
      }),
      deps,
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.equal(resumed.resumeDecision.decision, 'resume');
    assert.equal(resumed.resumeDecision.nextBatchIndex, 1);
    assert.equal(resumed.counts.batchesCommitted, 1);
    assert.equal(writer.effects.size, 3);
  });

  it('bounded simulation is incomplete, alerts none, and resumes', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    const deps = h.deps({ ledgerStore: store, writer });
    const bounded = await runIndexPipelineDryRun(
      input({ simulateApply: true, maxBatches: 1 }),
      deps,
    );
    assert.equal(bounded.status, 'simulated_incomplete');
    assert.equal(bounded.counts.batchesCommitted, 1);
    assert.ok(bounded.checkpointToken);
    assert.equal(h.sink.records.length, 0);

    const resumed = await runIndexPipelineDryRun(
      input({
        simulateApply: true,
        checkpointToken: bounded.checkpointToken as string,
      }),
      deps,
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.equal(writer.effects.size, 3);

    const invalidBound = await runIndexPipelineDryRun(
      input({ simulateApply: true, maxBatches: 0 }),
      h.deps({ writer: new FakeSimulatedWriter() }),
    );
    assert.equal(invalidBound.status, 'refused');
    assert.equal(invalidBound.applyErrorCode, 'INVALID_MAX_BATCHES');
  });

  it('simulated apply commits keys+checkpoint atomically per batch (one CAS each, no post-hoc persist)', async () => {
    const h = harness();
    const store = new CountingStore();
    const writer = new FakeSimulatedWriter();
    const result = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.batchesCommitted, 2);
    // Exactly one CAS per batch, each carrying that batch's keys AND
    // the checkpoint after it together. The old keys-only-then-
    // checkpoint sequence needed a third, post-hoc CAS and could
    // leave keys recorded against a stale checkpoint.
    assert.deepEqual(
      store.casRecords.map((r) => [
        r.appliedCount,
        r.checkpoint?.nextBatchIndex,
      ]),
      [
        [2, 1],
        [3, 2],
      ],
    );
    assert.equal(store.casAttempts, 2);
  });

  it('ledger failure mid-apply records neither keys nor checkpoint for that batch, then resumes', async () => {
    const h = harness();
    const store = new CountingStore();
    const writer = new FakeSimulatedWriter();
    // Fail the CAS that would commit batch 1 (checkpoint -> 2).
    store.failCasWhen = (next) => next.checkpoint?.nextBatchIndex === 2;
    const deps = h.deps({ ledgerStore: store, writer });
    const failed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(failed.status, 'partial_failure');
    assert.equal(failed.counts.batchesCommitted, 1);
    assert.equal(failed.counts.nextBatchIndex, 1);
    assert.ok(failed.checkpointToken);
    assert.equal(h.sink.records.length, 1);
    assert.ok(!JSON.stringify(h.sink.records[0]).includes(SECRET_CHUNK));
    // Atomicity: batch 1 was acked by the writer but its keys were
    // NOT recorded without the checkpoint (the old sequence recorded
    // the keys first and only failed on the post-hoc persist).
    const ledger = createDurableIndexApplyLedger(store.inner);
    const summary = await ledger.summary(failed.planFingerprint as string);
    assert.equal(summary.appliedCount, 2);
    assert.equal(summary.checkpoint?.nextBatchIndex, 1);

    // Resume replays batch 1 (writer dedupes by idempotency key).
    store.failCasWhen = null;
    const resumed = await runIndexPipelineDryRun(
      input({
        simulateApply: true,
        checkpointToken: failed.checkpointToken as string,
      }),
      deps,
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.equal(writer.effects.size, 3);
    const after = await ledger.summary(failed.planFingerprint as string);
    assert.equal(after.appliedCount, 3);
    assert.equal(after.checkpoint?.nextBatchIndex, 2);
  });

  it('writer failure on the first batch hands out no token and a fresh re-run resumes', async () => {
    const h = harness();
    const store = new CountingStore();
    const writer = new FakeSimulatedWriter();
    writer.failOnBatchIndex = 0;
    const deps = h.deps({ ledgerStore: store, writer });
    const failed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(failed.status, 'partial_failure');
    assert.equal(failed.counts.batchesCommitted, 0);
    assert.equal(failed.counts.nextBatchIndex, 0);
    // Nothing committed, so no ledger checkpoint exists to back a
    // resume token; the old post-hoc persist manufactured one at
    // batch 0. A tokenless fresh re-run is the resume point instead.
    assert.equal(failed.checkpointToken, null);
    assert.equal(store.casAttempts, 0);
    assert.equal(h.sink.records.length, 1);

    writer.failOnBatchIndex = null;
    const resumed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(resumed.status, 'simulated_completed');
    assert.equal(resumed.resumeDecision.decision, 'fresh');
    assert.equal(writer.effects.size, 3);
  });

  it('empty plan simulates to completion with zero ledger writes', async () => {
    const h = harness();
    const store = new CountingStore();
    const writer = new FakeSimulatedWriter();
    const deps = h.deps({ ledgerStore: store, writer });
    const result = await runIndexPipelineDryRun(
      input({ plan: upsertPlan(0), simulateApply: true }),
      deps,
    );
    assert.equal(result.status, 'simulated_completed');
    assert.equal(result.counts.totalBatches, 0);
    assert.equal(writer.batches.length, 0);
    // No batch commits, so no CAS: the old post-hoc persist wrote a
    // checkpoint record even for an empty plan.
    assert.equal(store.casAttempts, 0);
    const again = await runIndexPipelineDryRun(
      input({ plan: upsertPlan(0), simulateApply: true }),
      deps,
    );
    assert.equal(again.status, 'simulated_completed');
    assert.equal(again.resumeDecision.decision, 'fresh');
    assert.equal(store.casAttempts, 0);
  });

  it('pure dry-run and live mode make zero ledger CAS attempts', async () => {
    const h = harness();
    const store = new CountingStore();
    const writer = new FakeSimulatedWriter();
    const dry = await runIndexPipelineDryRun(
      input(),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(dry.status, 'dry_run');
    const live = await runIndexPipelineDryRun(
      input({ mode: 'live' as never, simulateApply: true }),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.equal(live.status, 'refused');
    assert.ok(live.reasons.includes('live_mode_refused'));
    assert.equal(store.casAttempts, 0);
    assert.equal(writer.batches.length, 0);
  });

  it('refuses resume when ledger has a checkpoint but no token is supplied', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    writer.failOnBatchIndex = 1;
    const deps = h.deps({ ledgerStore: store, writer });
    const failed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(failed.status, 'partial_failure');
    const batchesBefore = writer.batches.length;
    const refused = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      deps,
    );
    assert.equal(refused.status, 'refused');
    assert.ok(refused.reasons.includes('resume_token_required'));
    assert.equal(writer.batches.length, batchesBefore);
  });

  it('refuses a checkpoint token with no matching ledger record', async () => {
    const h = harness();
    const store = new InMemoryIndexApplyLedgerStore();
    const writer = new FakeSimulatedWriter();
    writer.failOnBatchIndex = 1;
    const failed = await runIndexPipelineDryRun(
      input({ simulateApply: true }),
      h.deps({ ledgerStore: store, writer }),
    );
    assert.ok(failed.checkpointToken);
    // Fresh ledger store: token is not backed by a durable record.
    const refused = await runIndexPipelineDryRun(
      input({
        simulateApply: true,
        checkpointToken: failed.checkpointToken as string,
      }),
      h.deps({ writer: new FakeSimulatedWriter() }),
    );
    assert.equal(refused.status, 'refused');
    assert.ok(refused.reasons.includes('checkpoint_not_in_ledger'));
  });
});

describe('decideIndexPipelineResume', () => {
  const base = {
    planFingerprint: H('a'),
    totalOperations: 3,
    totalBatches: 2,
    batchSize: 2,
  };

  it('fresh when no ledger record and no token', () => {
    const decision = decideIndexPipelineResume({
      ...base,
      ledgerSummary: {
        exists: false,
        appliedCount: 0,
        maxAppliedKeysPerPlan: 10_000,
        checkpoint: null,
      },
      checkpointToken: null,
    });
    assert.equal(decision.decision, 'fresh');
    assert.equal(decision.nextBatchIndex, 0);
  });

  it('refuses corrupt token and ledger appliedCount beyond the plan', () => {
    const corrupt = decideIndexPipelineResume({
      ...base,
      ledgerSummary: {
        exists: false,
        appliedCount: 0,
        maxAppliedKeysPerPlan: 10_000,
        checkpoint: null,
      },
      checkpointToken: 'not-a-token',
    });
    assert.equal(corrupt.decision, 'refuse');
    assert.ok(corrupt.reasons.includes('checkpoint_invalid'));

    const over = decideIndexPipelineResume({
      ...base,
      ledgerSummary: {
        exists: true,
        appliedCount: 99,
        maxAppliedKeysPerPlan: 10_000,
        checkpoint: null,
      },
      checkpointToken: null,
    });
    assert.equal(over.decision, 'refuse');
    assert.ok(over.reasons.includes('ledger_inconsistent'));
  });
});

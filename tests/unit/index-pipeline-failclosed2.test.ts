import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createQuarantinedDisposition } from '../../lib/privacy-disposition.server';
import {
  computeIngestionIdempotencyKey,
  planIndexIngestion,
  IndexIngestionError,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
} from '../../lib/search/index-ingestion.server';
import { planIndexIngestionWithPrivacyDisposition } from '../../lib/search/index-privacy-ingestion.server';
import {
  buildIndexSnapshotManifest,
  decideIndexSnapshotRollback,
  verifyIndexSnapshotManifest,
  IndexSnapshotError,
  type IndexSnapshotEntryInput,
} from '../../lib/search/index-snapshot.server';
import { planIndexSnapshotRestoreDryRun } from '../../lib/search/index-snapshot-restore.server';
import {
  applyIndexIngestionPlan,
  decodeIndexApplyCheckpoint,
  IndexApplyError,
  type IndexIngestWriter,
  type IndexWriterBatch,
} from '../../lib/search/index-ingest-applier.server';
import { InMemoryIndexApplyLedgerStore } from '../../lib/search/index-apply-ledger.server';
import { runIndexApplyOrchestration } from '../../lib/search/index-apply-orchestration.server';
import {
  decideIndexPipelineResume,
  runIndexPipelineDryRun,
} from '../../lib/search/index-pipeline.server';

// Synthetic fixtures only. Gate 0 open, Level A 0, indexing OFF,
// simulate/dry-run only: no real index, writer or ledger writes.

const H = (c: string) => c.repeat(64);
const AT = '2026-12-25T10:00:00.000Z';

function record(over: Partial<IndexIngestionChunkRecord> = {}): IndexIngestionChunkRecord {
  return {
    judgmentId: 'SYN-J-1', chunkId: 'SYN-C-1', level: 'B',
    quarantine: false, privacyHoldout: false,
    textHash: 'syn-hash-1', updatedAt: AT, ...over,
  };
}
function upsertPlan(count = 2): IndexIngestionPlan {
  return planIndexIngestion(
    Array.from({ length: count }, (_, i) =>
      record({ chunkId: `SYN-C-${i}`, textHash: `syn-hash-${i}` })),
    [],
  );
}
function snapshotManifest(bChunks = 10) {
  return buildIndexSnapshotManifest({
    corpusVersion: 'synthetic-corpus-v2',
    createdAt: '2026-12-20T10:00:00.000Z',
    entries: [
      { level: 'B', chunkCount: bChunks, contentHash: H('a'), indexed: true },
      { level: 'D', chunkCount: 2, contentHash: H('c'), indexed: false },
    ],
  });
}
class Writer implements IndexIngestWriter {
  batches: IndexWriterBatch[] = [];
  ack: unknown = { status: 'applied' };
  async applyBatch(batch: IndexWriterBatch) {
    this.batches.push(batch);
    return this.ack as never;
  }
}
class SimWriter extends Writer {
  readonly kind = 'simulated' as const;
  readonly live = false as const;
}
/** Getter that returns `first` for the first `n` reads, then `rest`. */
function flip<T>(first: T, rest: T, n = 1) {
  let reads = 0;
  return () => (++reads <= n ? first : rest);
}

describe('index-ingestion fail-closed residuals', () => {
  it('flipping quarantine/level/chunkId getters are snapshotted once', () => {
    const q = { ...record() } as Record<string, unknown>;
    Object.defineProperty(q, 'quarantine', { enumerable: true, get: flip(false, true, 2) });
    const plan = planIndexIngestion([q as never], []);
    // Snapshot value (first read) governs consistently: planned or
    // rejected, never an upsert that later reads call quarantined
    // under a different identity.
    assert.equal(plan.upserts.length + plan.rejected.length, 1);

    const dup = { ...record({ chunkId: 'SYN-C-2' }) } as Record<string, unknown>;
    Object.defineProperty(dup, 'chunkId', { enumerable: true, get: flip('SYN-C-2', 'SYN-C-1', 1) });
    const dupPlan = planIndexIngestion([record(), dup as never], []);
    const ids = dupPlan.upserts.map((u) => u.chunkId);
    assert.equal(new Set(ids).size, ids.length, 'no duplicate chunkId planned');
    assert.deepEqual(ids.sort(), ['SYN-C-1', 'SYN-C-2']);
  });

  it('non-array records/manifest and bogus key inputs fail typed, not TypeError/coerced', () => {
    for (const bad of [null, 'x', 3, {}]) {
      assert.throws(() => planIndexIngestion(bad as never, []),
        (e: unknown) => e instanceof IndexIngestionError);
      assert.throws(() => planIndexIngestion([], bad as never),
        (e: unknown) => e instanceof IndexIngestionError);
    }
    for (const bad of [
      { judgmentId: '', chunkId: 'C', textHash: 'h' },
      { judgmentId: 'J', chunkId: 3, textHash: 'h' },
      { judgmentId: 'J', chunkId: 'C', textHash: '' },
      null,
    ]) {
      assert.throws(() => computeIngestionIdempotencyKey(bad as never),
        (e: unknown) => e instanceof IndexIngestionError);
    }
  });

  it('manifest with non-hex/unbounded idempotency key or Level D fails closed', () => {
    const base = record();
    for (const key of ['not-hex', 'f'.repeat(500), '']) {
      assert.throws(
        () => planIndexIngestion([record({ quarantine: true })], [{
          judgmentId: base.judgmentId, chunkId: base.chunkId, level: 'B',
          idempotencyKey: key, updatedAt: AT,
        }]),
        (e: unknown) => e instanceof IndexIngestionError && e.code === 'INVALID_MANIFEST',
      );
    }
  });

  it('truthy-string quarantine/holdout and bogus level never upsert', () => {
    const plan = planIndexIngestion([
      record({ chunkId: 'SYN-C-A', quarantine: 'false' as never }),
      record({ chunkId: 'SYN-C-B', privacyHoldout: 'no' as never }),
      record({ chunkId: 'SYN-C-C', level: 'X' as never }),
      record({ chunkId: 'SYN-C-D', level: 'D' }),
    ], []);
    assert.equal(plan.upserts.length, 0);
    assert.equal(plan.rejected.length, 4);
  });
});

describe('index-privacy-ingestion fail-closed residuals', () => {
  it('flipping privacyItemId cannot bypass disposition check', async () => {
    const rec = { ...record({ level: 'A' }) } as Record<string, unknown>;
    // First read (strip) sees the id, later reads claim none.
    Object.defineProperty(rec, 'privacyItemId', {
      enumerable: true, get: flip('holdout-a', undefined, 1),
    });
    const quarantined = createQuarantinedDisposition({
      itemId: 'holdout-a', reviewerId: 'rev-intake',
      reviewerRole: 'privacy-reviewer', reasonCode: 'privacy-holdout-flagged',
      at: '2026-12-26T00:00:00.000Z',
    });
    let calls = 0;
    const result = await planIndexIngestionWithPrivacyDisposition(
      [rec as never], [],
      { lookup: async () => { calls += 1; return quarantined; } },
    );
    assert.equal(calls, 1);
    assert.equal(result.plan.upserts.length, 0);
    assert.equal(result.privacy.checked, 1);
    assert.equal(result.privacy.withoutPrivacyId, 0);
  });

  it('non-array records fail typed before any lookup', async () => {
    let calls = 0;
    await assert.rejects(
      planIndexIngestionWithPrivacyDisposition(null as never, [], {
        lookup: async () => { calls += 1; return null; },
      }),
      (e: unknown) => e instanceof IndexIngestionError,
    );
    assert.equal(calls, 0);
  });
});

describe('index-snapshot fail-closed residuals', () => {
  it('flipping indexed/level getters cannot hide Level D leakage in a built manifest', () => {
    const entry = {
      level: 'D', chunkCount: 1, contentHash: H('d'),
    } as Record<string, unknown>;
    Object.defineProperty(entry, 'indexed', { enumerable: true, get: flip(true, false, 1) });
    const manifest = buildIndexSnapshotManifest({
      corpusVersion: 'synthetic-corpus-v2', createdAt: AT,
      entries: [entry as never,
        { level: 'B', chunkCount: 1, contentHash: H('a'), indexed: true }],
    });
    assert.equal(manifest.levelDInSearchableIndex, 1);
    assert.equal(manifest.quarantinedInSearchableIndex, 1);
  });

  it('truthy-string indexed/quarantine/verified and string counts refuse at build', () => {
    const good: IndexSnapshotEntryInput = { level: 'B', chunkCount: 1, contentHash: H('a'), indexed: true };
    for (const entries of [
      [{ ...good, indexed: 'true' as never }],
      [{ ...good, quarantine: 'false' as never }],
      [{ ...good, chunkCount: '3' as never }],
      [{ ...good, chunkCount: Number.NaN }],
      [{ ...good, level: 'X' as never }],
    ]) {
      assert.throws(
        () => buildIndexSnapshotManifest({ corpusVersion: 'synthetic-corpus-v2', createdAt: AT, entries }),
        (e: unknown) => e instanceof IndexSnapshotError,
      );
    }
    assert.throws(
      () => buildIndexSnapshotManifest({
        corpusVersion: 'synthetic-corpus-v2', createdAt: AT, entries: [good],
        officialVerifiedClaim: 'false' as never,
      }),
      (e: unknown) => e instanceof IndexSnapshotError,
    );
  });

  it('verify/rollback snapshot flipping leakage and claim getters', () => {
    const leaking = buildIndexSnapshotManifest({
      corpusVersion: 'synthetic-corpus-v2', createdAt: '2026-12-20T10:00:00.000Z',
      entries: [
        { level: 'B', chunkCount: 2, contentHash: H('a'), indexed: true },
        { level: 'D', chunkCount: 1, contentHash: H('d'), indexed: true },
      ],
    });
    const flipManifest = { ...leaking } as Record<string, unknown>;
    Object.defineProperty(flipManifest, 'levelDInSearchableIndex', {
      enumerable: true, get: flip(1, 0, 3),
    });
    Object.defineProperty(flipManifest, 'quarantinedInSearchableIndex', {
      enumerable: true, get: flip(1, 0, 3),
    });
    const decision = decideIndexSnapshotRollback({
      target: flipManifest as never,
      expectedCorpusVersion: 'synthetic-corpus-v2',
      now: AT, maxAgeMs: 30 * 24 * 3600 * 1000,
    });
    assert.equal(decision.allowed, false);
    assert.ok(decision.reasons.includes('level_d_leakage'));
    assert.equal(decision.rollbackPerformed, false);
  });

  it('string/NaN counts and truthy verified claim fail verification', () => {
    const good = snapshotManifest();
    for (const bad of [
      { ...good, totalChunks: '12' },
      { ...good, totalChunks: Number.NaN },
      { ...good, officialVerifiedClaim: 'false' },
      { ...good, schemaVersion: '1' },
      { ...good, levelDInSearchableIndex: '0' },
    ]) {
      assert.equal(verifyIndexSnapshotManifest(bad as never).ok, false);
    }
  });

  it('rollback refuses string/NaN maxAge and bogus schema context', () => {
    for (const over of [
      { maxAgeMs: '1000' }, { maxAgeMs: Number.NaN },
      { currentSchemaVersion: '1' }, { now: 123 },
    ]) {
      const d = decideIndexSnapshotRollback({
        target: snapshotManifest(),
        expectedCorpusVersion: 'synthetic-corpus-v2',
        now: AT, maxAgeMs: 30 * 24 * 3600 * 1000, ...over,
      } as never);
      assert.equal(d.allowed, false);
      assert.ok(d.reasons.includes('invalid_decision_context'));
    }
  });
});

describe('index-snapshot-restore fail-closed residuals', () => {
  function side(entries: IndexSnapshotEntryInput[], createdAt: string) {
    return {
      entries,
      manifest: buildIndexSnapshotManifest({
        corpusVersion: 'synthetic-corpus-v2', createdAt, entries,
      }),
    };
  }
  const entry = (over: Partial<IndexSnapshotEntryInput> = {}): IndexSnapshotEntryInput =>
    ({ level: 'B', chunkCount: 2, contentHash: H('a'), indexed: true, ...over });
  function restore(over: Record<string, unknown> = {}) {
    return planIndexSnapshotRestoreDryRun({
      mode: 'dry_run',
      current: side([entry()], '2026-12-24T10:00:00.000Z'),
      target: side([entry(), entry({ contentHash: H('b') })], '2026-12-20T10:00:00.000Z'),
      expectedCorpusVersion: 'synthetic-corpus-v2', currentSchemaVersion: 1,
      now: AT, maxAgeMs: 30 * 24 * 3600 * 1000, batchSize: 2, maxBatches: 10,
      ...over,
    });
  }

  it('flipping target entry level cannot smuggle Level D/quarantined into plan', () => {
    const dEntry = { chunkCount: 1, contentHash: H('d'), indexed: false } as Record<string, unknown>;
    // Reads as B while manifests are reproduced, D afterwards.
    Object.defineProperty(dEntry, 'level', { enumerable: true, get: flip('B', 'D', 6) });
    const targetEntries = [entry(), dEntry as never];
    const target = {
      entries: targetEntries,
      manifest: buildIndexSnapshotManifest({
        corpusVersion: 'synthetic-corpus-v2',
        createdAt: '2026-12-20T10:00:00.000Z',
        entries: [entry(), entry({ chunkCount: 1, contentHash: H('d'), indexed: false })],
      }),
    };
    const r = restore({ target });
    // Either consistently B (planned) or refused; never planned with
    // a D counted in addByLevel / operations.
    if (r.allowed) assert.equal(r.counts?.addByLevel.D, 0);
    else assert.equal(r.counts, null);
    assert.equal(r.restorePerformed, false);
  });

  it('bogus mode, string/NaN policy counts and malformed snapshot refuse, never planned', () => {
    for (const over of [
      { mode: 'live' }, { mode: true }, { batchSize: '2' },
      { batchSize: Number.NaN }, { maxBatches: 1.5 }, { maxAgeMs: 'x' },
      { currentSchemaVersion: '1' },
      { target: { manifest: { bogus: true }, entries: [entry()] } },
      { target: null }, { current: { manifest: snapshotManifest(), entries: 'x' } },
    ]) {
      const r = restore(over);
      assert.equal(r.allowed, false, JSON.stringify(over));
      assert.equal(r.status, 'refused');
      assert.equal(r.counts, null);
      assert.equal(r.restorePerformed, false);
    }
  });

  it('target Level D / quarantined entries refuse', () => {
    for (const bad of [
      entry({ level: 'D', contentHash: H('d'), indexed: false }),
      entry({ quarantine: true, contentHash: H('d'), indexed: false }),
      entry({ privacyHoldout: true, contentHash: H('d'), indexed: false }),
    ]) {
      const r = restore({
        target: side([entry(), bad], '2026-12-20T10:00:00.000Z'),
      });
      assert.equal(r.allowed, false);
      assert.equal(r.counts, null);
    }
  });
});

describe('index-ingest-applier fail-closed residuals', () => {
  it('truthy-string dryRun never applies for real; bogus options refuse before writes', async () => {
    for (const options of [
      { dryRun: 'false' }, { dryRun: 'true' }, { dryRun: 1 },
      { batchSize: '2' }, { batchSize: Number.NaN },
      { maxBatches: '1' }, { maxBatches: Number.NaN },
      { checkpoint: '' }, { checkpoint: 42 },
    ]) {
      const writer = new Writer();
      await assert.rejects(
        applyIndexIngestionPlan(upsertPlan(), writer, options as never),
        (e: unknown) => e instanceof IndexApplyError,
      );
      assert.equal(writer.batches.length, 0);
    }
  });

  it('plan declaring dryRun:false / missing lists / bogus rejected-noops refuses whole plan', async () => {
    const plan = upsertPlan();
    for (const bad of [
      { ...plan, dryRun: false },
      { ...plan, dryRun: 'true' },
      { ...plan, rejected: undefined },
      { ...plan, noops: 'SYN-C-9' },
      { ...plan, rejected: [{ chunkId: 'SYN-C-9', reason: 'bogus' }] },
      { ...plan, noops: [42] },
      { ...plan, noops: [plan.upserts[0]?.chunkId] },
    ]) {
      const writer = new Writer();
      await assert.rejects(
        applyIndexIngestionPlan(bad as never, writer, {}),
        (e: unknown) => e instanceof IndexApplyError && e.code === 'INVALID_PLAN',
      );
      assert.equal(writer.batches.length, 0);
    }
  });

  it('flipping upsert level/badge getters cannot send Level D or verified badge', async () => {
    const plan = upsertPlan(1);
    const upsert = { ...plan.upserts[0] } as Record<string, unknown>;
    Object.defineProperty(upsert, 'level', { enumerable: true, get: flip('B', 'D', 2) });
    const writer = new Writer();
    const result = await applyIndexIngestionPlan(
      { ...plan, upserts: [upsert] } as never, writer, {},
    ).catch((e: unknown) => e);
    if (!(result instanceof IndexApplyError)) {
      const ops = writer.batches.flatMap((b) => b.operations);
      assert.ok(ops.every((op) => op.kind !== 'upsert' || op.level !== ('D' as never)));
    }
  });

  it('partial apply: malformed later batch entry refuses before any write', async () => {
    const plan = upsertPlan(3);
    const bad = {
      ...plan,
      upserts: [...plan.upserts, { ...plan.upserts[0], chunkId: 'SYN-C-X', level: 'D' }],
    };
    const writer = new Writer();
    await assert.rejects(
      applyIndexIngestionPlan(bad as never, writer, { batchSize: 1 }),
      (e: unknown) => e instanceof IndexApplyError,
    );
    assert.equal(writer.batches.length, 0);
  });

  it('ledger has() truthy-string and flipping ack status fail closed', async () => {
    const writer = new Writer();
    const result = await applyIndexIngestionPlan(upsertPlan(1), writer, {
      ledger: { has: async () => 'false' as never, record: async () => {} },
    });
    assert.equal(result.status, 'partial_failure');
    assert.equal(writer.batches.length, 0);

    const writer2 = new Writer();
    const ack = {} as Record<string, unknown>;
    Object.defineProperty(ack, 'status', { enumerable: true, get: flip('applied', 'already_applied', 1) });
    writer2.ack = ack;
    const result2 = await applyIndexIngestionPlan(upsertPlan(1), writer2, {});
    assert.equal(result2.upsertsApplied, 1);
    assert.equal(result2.operationsSkippedIdempotent, 0);
  });

  it('checkpoint with extra fields / absurd totals refuses', () => {
    const payload = Buffer.from(JSON.stringify({
      v: 1, planFingerprint: H('a'), batchSize: 2,
      nextBatchIndex: 1, totalBatches: 2, live: true,
    }), 'utf8').toString('base64url');
    // Recompute the public checksum the way the module does.
    const { createHash } = require('node:crypto') as typeof import('node:crypto');
    const token = `${payload}.${createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 32)}`;
    assert.throws(() => decodeIndexApplyCheckpoint(token),
      (e: unknown) => e instanceof IndexApplyError && e.code === 'INVALID_CHECKPOINT');
  });
});

describe('index-apply-orchestration + pipeline fail-closed residuals', () => {
  const orchInput = (over: Record<string, unknown> = {}) => ({
    mode: 'simulate', plan: upsertPlan(3), batchSize: 1, ...over,
  });

  it('bogus mode / string counts / empty checkpoint refuse with zero writes', async () => {
    for (const over of [
      { mode: 'live' }, { mode: true }, { batchSize: '1' },
      { maxBatches: Number.NaN }, { checkpointToken: '' },
      { checkpointToken: 7 },
    ]) {
      const writer = new SimWriter();
      const store = new InMemoryIndexApplyLedgerStore();
      const r = await runIndexApplyOrchestration(orchInput(over) as never,
        { writer, ledgerStore: store });
      assert.equal(r.status, 'refused', JSON.stringify(over));
      assert.equal(writer.batches.length, 0);
      assert.equal(r.liveIndexTouched, false);
    }
  });

  it('flipping writer kind/live and store durable declarations are snapshotted', async () => {
    const writer = new SimWriter() as unknown as Record<string, unknown>;
    Object.defineProperty(writer, 'live', { enumerable: true, get: flip(false, true, 1) });
    const store = new InMemoryIndexApplyLedgerStore() as unknown as Record<string, unknown>;
    Object.defineProperty(store, 'durable', { enumerable: true, get: flip(false, true, 1) });
    const r = await runIndexApplyOrchestration(orchInput() as never,
      { writer: writer as never, ledgerStore: store as never });
    // Snapshot declarations govern: simulated completion or refusal,
    // never a live/durable claim in the result.
    assert.equal(r.liveIndexTouched, false);
    assert.equal(r.indexingEnabled, false);
    if (r.status === 'simulated_completed') assert.equal(r.counts.upsertsApplied, 3);
  });

  it('flipping plan between batches cannot partial-apply a different plan', async () => {
    const planA = upsertPlan(3);
    const planB = planIndexIngestion(
      [record({ chunkId: 'SYN-C-Z', textHash: 'syn-hash-z' })], []);
    let reads = 0;
    const input = {
      mode: 'simulate', batchSize: 1,
      get plan() { reads += 1; return reads <= 2 ? planA : planB; },
    };
    const writer = new SimWriter();
    const r = await runIndexApplyOrchestration(input as never,
      { writer, ledgerStore: new InMemoryIndexApplyLedgerStore() });
    assert.equal(r.status, 'simulated_completed');
    assert.equal(r.counts.upsertsApplied, 3);
    const sent = writer.batches.flatMap((b) => b.operations.map((op) => op.chunkId));
    assert.deepEqual(sent.sort(), ['SYN-C-0', 'SYN-C-1', 'SYN-C-2']);
  });

  it('pipeline: truthy-string simulateApply and bogus mode refuse, zero writes', async () => {
    for (const over of [
      { simulateApply: 'true' }, { simulateApply: 1 },
      { mode: 'live' }, { mode: true }, { batchSize: '1' },
      { maxBatches: Number.NaN }, { checkpointToken: '' },
    ]) {
      const writer = new SimWriter();
      const r = await runIndexPipelineDryRun({
        mode: 'dry_run', plan: upsertPlan(2),
        sourceSnapshotManifest: snapshotManifest(),
        expectedCorpusVersion: 'synthetic-corpus-v2',
        simulateApply: true, ...over,
      } as never, { writer, ledgerStore: new InMemoryIndexApplyLedgerStore() });
      assert.equal(r.status, 'refused', JSON.stringify(over));
      assert.equal(writer.batches.length, 0);
      assert.equal(r.dryRun, true);
      assert.equal(r.indexingEnabled, false);
      assert.equal(r.liveIndexTouched, false);
    }
  });

  it('pipeline: flipping manifest leakage / plan level cannot enter simulation', async () => {
    const leaking = buildIndexSnapshotManifest({
      corpusVersion: 'synthetic-corpus-v2', createdAt: '2026-12-20T10:00:00.000Z',
      entries: [
        { level: 'B', chunkCount: 10, contentHash: H('a'), indexed: true },
        { level: 'D', chunkCount: 1, contentHash: H('d'), indexed: true },
      ],
    });
    const manifest = { ...leaking } as Record<string, unknown>;
    Object.defineProperty(manifest, 'levelDInSearchableIndex', {
      enumerable: true, get: flip(1, 0, 4),
    });
    Object.defineProperty(manifest, 'quarantinedInSearchableIndex', {
      enumerable: true, get: flip(1, 0, 4),
    });
    const writer = new SimWriter();
    const r = await runIndexPipelineDryRun({
      mode: 'dry_run', plan: upsertPlan(2),
      sourceSnapshotManifest: manifest as never,
      expectedCorpusVersion: 'synthetic-corpus-v2', simulateApply: true,
    }, { writer, ledgerStore: new InMemoryIndexApplyLedgerStore() });
    assert.equal(r.status, 'refused');
    assert.equal(writer.batches.length, 0);
  });

  it('decideIndexPipelineResume refuses NaN/string counts and bogus summary', () => {
    for (const over of [
      { totalOperations: Number.NaN }, { totalOperations: '3' },
      { totalBatches: 1.5 }, { batchSize: '1' }, { batchSize: 0 },
      { planFingerprint: 'bogus' },
      { ledgerSummary: { appliedCount: '2', checkpoint: null } },
      { ledgerSummary: { appliedCount: -1, checkpoint: null } },
      { ledgerSummary: null },
    ]) {
      const d = decideIndexPipelineResume({
        ledgerSummary: { appliedCount: 0, checkpoint: null },
        checkpointToken: null, planFingerprint: H('a'),
        totalOperations: 3, totalBatches: 3, batchSize: 1, ...over,
      } as never);
      assert.equal(d.decision, 'refuse', JSON.stringify(over));
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDurableIndexApplyLedger,
  InMemoryIndexApplyLedgerStore,
  indexApplyLedgerKey,
  IndexApplyLedgerError,
  MAX_APPLIED_KEYS_PER_PLAN,
  resolveDurableIndexApplyLedger,
  type IndexApplyLedgerRecord,
  type IndexApplyLedgerStore,
} from '../../lib/search/index-apply-ledger.server';

// Synthetic fixtures only: keys/fingerprints are fabricated hex strings.
// Gate 0 remains open, Level A remains 0, pilot remains unintegrated.
// No live index, no network, no judgment/chunk content anywhere here.

const FP = 'a'.repeat(64);
const FP2 = 'b'.repeat(64);
const key = (n: number) => n.toString(16).padStart(64, '0');

function ledger(options = {}) {
  const store = new InMemoryIndexApplyLedgerStore();
  return { store, api: createDurableIndexApplyLedger(store, options) };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof IndexApplyLedgerError);
    assert.equal(error.code, code);
    return true;
  });
}

describe('durable index apply ledger', () => {
  it('records keys and checkpoint atomically in one CAS write', async () => {
    const { store, api } = ledger();
    let casCalls = 0;
    const original = store.compareAndSwap.bind(store);
    store.compareAndSwap = async (...args) => {
      casCalls += 1;
      return original(...args);
    };
    const result = await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(2), key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 3 },
    });
    assert.equal(casCalls, 1);
    assert.equal(result.appliedCount, 2);
    assert.equal(result.newlyRecorded, 2);
    assert.equal(result.alreadyRecorded, 0);
    assert.equal(await api.hasApplied(FP, key(1)), true);
    assert.equal(await api.hasApplied(FP, key(9)), false);
    assert.equal(await api.hasApplied(FP2, key(1)), false);
    assert.deepEqual(await api.resumeCheckpoint(FP), {
      planFingerprint: FP,
      batchSize: 50,
      nextBatchIndex: 1,
      totalBatches: 3,
    });
    assert.equal(await api.resumeCheckpoint(FP2), null);
  });

  it('stores keys/hashes/counts only — no content fields', async () => {
    const { store, api } = ledger();
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
    });
    const raw = (await store.read(indexApplyLedgerKey(FP))) as IndexApplyLedgerRecord;
    assert.deepEqual(Object.keys(raw).sort(), [
      'appliedCount',
      'appliedKeys',
      'checkpoint',
      'key',
      'planFingerprint',
      'version',
    ]);
    assert.deepEqual(raw.appliedKeys, [key(1)]);
    assert.equal(raw.appliedCount, 1);
  });

  it('replay of same keys+checkpoint is idempotent with no extra write', async () => {
    const { store, api } = ledger();
    const input = {
      planFingerprint: FP,
      idempotencyKeys: [key(1), key(2)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
    };
    await api.recordBatch(input);
    const before = await store.read(indexApplyLedgerKey(FP));
    const replay = await api.recordBatch(input);
    assert.equal(replay.newlyRecorded, 0);
    assert.equal(replay.alreadyRecorded, 2);
    assert.deepEqual(await store.read(indexApplyLedgerKey(FP)), before);
  });

  it('advances checkpoint with zero new keys (all-skipped batch)', async () => {
    const { api } = ledger();
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
    });
    const result = await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 2, totalBatches: 2 },
    });
    assert.equal(result.newlyRecorded, 0);
    assert.equal((await api.resumeCheckpoint(FP))?.nextBatchIndex, 2);
  });

  it('rejects checkpoint regression and batch-shape mismatch, writing nothing', async () => {
    const { store, api } = ledger();
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 2, totalBatches: 3 },
    });
    const before = await store.read(indexApplyLedgerKey(FP));
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(2)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 3 },
      }),
      'CHECKPOINT_REGRESSION',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(2)],
        checkpoint: { batchSize: 25, nextBatchIndex: 3, totalBatches: 3 },
      }),
      'CHECKPOINT_MISMATCH',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(2)],
        checkpoint: { batchSize: 50, nextBatchIndex: 3, totalBatches: 4 },
      }),
      'CHECKPOINT_MISMATCH',
    );
    assert.deepEqual(await store.read(indexApplyLedgerKey(FP)), before);
    assert.equal(await api.hasApplied(FP, key(2)), false);
  });

  it('enforces the applied-key cap explicitly, never evicting', async () => {
    const { api } = ledger({ maxAppliedKeysPerPlan: 3 });
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1), key(2), key(3)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
    });
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(4)],
        checkpoint: { batchSize: 50, nextBatchIndex: 2, totalBatches: 2 },
      }),
      'LEDGER_CAPACITY_EXCEEDED',
    );
    // Nothing evicted, checkpoint did not advance past unrecorded keys.
    assert.equal(await api.hasApplied(FP, key(1)), true);
    assert.equal(await api.hasApplied(FP, key(4)), false);
    assert.equal((await api.resumeCheckpoint(FP))?.nextBatchIndex, 1);
    // Replay at cap still succeeds.
    const replay = await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
    });
    assert.equal(replay.appliedCount, 3);
    assert.equal(MAX_APPLIED_KEYS_PER_PLAN, 10_000);
  });

  it('fails closed on corrupt records and never resets them', async () => {
    const corruptFixtures: unknown[] = [
      'garbage',
      { version: 1 },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP,
        appliedKeys: [key(1), key(1)],
        appliedCount: 2,
        checkpoint: null,
      },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP,
        appliedKeys: [key(2), key(1)],
        appliedCount: 2,
        checkpoint: null,
      },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP,
        appliedKeys: [key(1)],
        appliedCount: 7,
        checkpoint: null,
      },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP2,
        appliedKeys: [],
        appliedCount: 0,
        checkpoint: null,
      },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP,
        appliedKeys: ['not-a-hash'],
        appliedCount: 1,
        checkpoint: null,
      },
      {
        version: 1,
        key: indexApplyLedgerKey(FP),
        planFingerprint: FP,
        appliedKeys: [],
        appliedCount: 0,
        checkpoint: { batchSize: 50, nextBatchIndex: 5, totalBatches: 3 },
      },
    ];
    for (const fixture of corruptFixtures) {
      const { store, api } = ledger();
      store.seedRawForTests(indexApplyLedgerKey(FP), fixture);
      await expectCode(api.hasApplied(FP, key(1)), 'STORE_CORRUPT');
      await expectCode(api.resumeCheckpoint(FP), 'STORE_CORRUPT');
      await expectCode(
        api.recordBatch({
          planFingerprint: FP,
          idempotencyKeys: [key(3)],
          checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
        }),
        'STORE_CORRUPT',
      );
      assert.deepEqual(await store.read(indexApplyLedgerKey(FP)), fixture);
    }
  });

  it('concurrent recorders over one store both commit via CAS retry', async () => {
    const store = new InMemoryIndexApplyLedgerStore();
    const a = createDurableIndexApplyLedger(store);
    const b = createDurableIndexApplyLedger(store);
    await Promise.all([
      a.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
      }),
      b.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(2)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 2 },
      }),
    ]);
    assert.equal(await a.hasApplied(FP, key(1)), true);
    assert.equal(await a.hasApplied(FP, key(2)), true);
    assert.equal((await a.summary(FP)).appliedCount, 2);
  });

  it('persistent CAS contention fails closed after bounded attempts', async () => {
    let casCalls = 0;
    const store: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      async read() {
        return null;
      },
      async compareAndSwap() {
        casCalls += 1;
        return false;
      },
    };
    const api = createDurableIndexApplyLedger(store, { maxAttempts: 5 });
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
      }),
      'LEDGER_CONTENTION',
    );
    assert.equal(casCalls, 5);
  });

  it('store read/write failures fail closed', async () => {
    const readFails: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      async read() {
        throw new Error('boom with secret-ish text');
      },
      async compareAndSwap() {
        return true;
      },
    };
    await expectCode(
      createDurableIndexApplyLedger(readFails).hasApplied(FP, key(1)),
      'STORE_UNAVAILABLE',
    );
    const writeFails: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      async read() {
        return null;
      },
      async compareAndSwap() {
        throw new Error('boom');
      },
    };
    await expectCode(
      createDurableIndexApplyLedger(writeFails).recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
      }),
      'STORE_UNAVAILABLE',
    );
  });

  it('production refuses in-memory and missing stores', () => {
    assert.throws(
      () =>
        createDurableIndexApplyLedger(new InMemoryIndexApplyLedgerStore(), {
          env: { NODE_ENV: 'production' },
        }),
      (error: unknown) =>
        error instanceof IndexApplyLedgerError && error.code === 'STORE_UNAVAILABLE',
    );
    assert.throws(
      () => resolveDurableIndexApplyLedger({ env: { NODE_ENV: 'production' } }),
      (error: unknown) =>
        error instanceof IndexApplyLedgerError && error.code === 'STORE_UNAVAILABLE',
    );
    assert.throws(
      () =>
        resolveDurableIndexApplyLedger({
          env: { NODE_ENV: 'production' },
          store: new InMemoryIndexApplyLedgerStore(),
        }),
      (error: unknown) =>
        error instanceof IndexApplyLedgerError && error.code === 'STORE_UNAVAILABLE',
    );
    // Dev/test resolution works; injected durable store works in production.
    assert.ok(resolveDurableIndexApplyLedger({ env: { NODE_ENV: 'test' } }));
    const durable: IndexApplyLedgerStore = {
      kind: 'durable',
      durable: true,
      async read() {
        return null;
      },
      async compareAndSwap() {
        return true;
      },
    };
    assert.ok(
      resolveDurableIndexApplyLedger({ env: { NODE_ENV: 'production' }, store: durable }),
    );
  });

  it('validates inputs: fingerprint, keys, batch bound, checkpoint shape', async () => {
    const { api } = ledger();
    const cp = { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 };
    await expectCode(api.hasApplied('nope', key(1)), 'INVALID_INPUT');
    await expectCode(api.hasApplied(FP, 'chunk-text-not-a-key'), 'INVALID_INPUT');
    await expectCode(
      api.recordBatch({ planFingerprint: FP, idempotencyKeys: ['x'], checkpoint: cp }),
      'INVALID_INPUT',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1), key(1)],
        checkpoint: cp,
      }),
      'INVALID_INPUT',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: Array.from({ length: 101 }, (_, i) => key(i + 1)),
        checkpoint: cp,
      }),
      'INVALID_INPUT',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1)],
        checkpoint: { batchSize: 0, nextBatchIndex: 1, totalBatches: 1 },
      }),
      'INVALID_INPUT',
    );
    await expectCode(
      api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(1)],
        checkpoint: { batchSize: 50, nextBatchIndex: 2, totalBatches: 1 },
      }),
      'INVALID_INPUT',
    );
  });

  it('forPlan adapter satisfies the applier ledger interface', async () => {
    const { api } = ledger();
    const planLedger = api.forPlan(FP);
    assert.equal(await planLedger.has(key(1)), false);
    await planLedger.record([key(1), key(2)]);
    assert.equal(await planLedger.has(key(1)), true);
    // Adapter recording preserves (does not invent) a checkpoint.
    assert.equal(await api.resumeCheckpoint(FP), null);
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(3)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
    });
    await planLedger.record([key(4)]);
    assert.equal((await api.resumeCheckpoint(FP))?.nextBatchIndex, 1);
    assert.equal((await api.summary(FP)).appliedCount, 4);
  });

  it('summary reports counts and capacity without keys', async () => {
    const { api } = ledger({ maxAppliedKeysPerPlan: 10 });
    assert.deepEqual(await api.summary(FP), {
      exists: false,
      appliedCount: 0,
      maxAppliedKeysPerPlan: 10,
      checkpoint: null,
    });
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
    });
    const summary = await api.summary(FP);
    assert.equal(summary.exists, true);
    assert.equal(summary.appliedCount, 1);
    assert.equal(summary.checkpoint?.nextBatchIndex, 1);
    assert.ok(!JSON.stringify(summary).includes(key(1)));
  });
});

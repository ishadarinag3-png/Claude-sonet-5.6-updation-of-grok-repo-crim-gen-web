import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DurableStoreUnavailableError,
  resolveEntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  FirestoreEntitlementQuotaStore,
  type FirestoreDocumentReferenceLike,
  type FirestoreTransactionClientLike,
  type FirestoreTransactionLike,
} from '../../lib/commercial/firestore-durable-store.server';
import type { SubscriptionRecord } from '../../lib/commercial/entitlements';
import { UsageLedgerError } from '../../lib/commercial/usage-ledger';

const NOW = new Date('2026-12-25T00:00:00.000Z');

type DocData = Record<string, unknown>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Firestore-like mock: transactions are serialised, writes are staged and
 * only applied when the callback succeeds (rollback on any throw), which is
 * the atomicity contract the adapter relies on from a real client.
 */
class MockFirestore implements FirestoreTransactionClientLike {
  readonly durable = true;
  docs = new Map<string, DocData>();
  failNextCommit = false;
  private queue: Promise<unknown> = Promise.resolve();

  doc(path: string): FirestoreDocumentReferenceLike {
    return { path };
  }

  async getDocument(ref: FirestoreDocumentReferenceLike) {
    const data = this.docs.get(ref.path);
    return {
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : clone(data)),
    };
  }

  runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const staged = new Map<string, DocData>();
      const tx: FirestoreTransactionLike = {
        get: async (ref) => {
          const data = staged.get(ref.path) ?? this.docs.get(ref.path);
          return {
            exists: data !== undefined,
            data: () => (data === undefined ? undefined : clone(data)),
          };
        },
        set: (ref, data) => {
          staged.set(ref.path, clone(data));
        },
      };
      const result = await fn(tx);
      if (this.failNextCommit) {
        this.failNextCommit = false;
        throw new Error('mock commit failure');
      }
      for (const [path, data] of staged) this.docs.set(path, data);
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function sub(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function reserveReq(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'user-1',
    period: '2026-12',
    allowance: 10,
    idempotencyKey: 'req-1',
    feature: 'ai.tutor' as const,
    cost: 4,
    now: NOW,
    ...overrides,
  };
}

describe('Firestore durable entitlement/quota adapter', () => {
  it('is durable and accepted in production only when injected', () => {
    const store = new FirestoreEntitlementQuotaStore({ client: new MockFirestore() });
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    assert.equal(
      resolveEntitlementQuotaStore({ env: { NODE_ENV: 'production' }, durableStore: store }),
      store
    );
    assert.throws(
      () => resolveEntitlementQuotaStore({ env: { NODE_ENV: 'production' } }),
      DurableStoreUnavailableError
    );
  });

  it('refuses construction without a transactional client', () => {
    assert.throws(
      () => new FirestoreEntitlementQuotaStore({ client: undefined as never }),
      DurableStoreUnavailableError
    );
    assert.throws(
      () =>
        new FirestoreEntitlementQuotaStore({
          client: { doc: (path: string) => ({ path }) } as never,
        }),
      DurableStoreUnavailableError
    );
  });

  it('reads server-written subscriptions and fails closed on malformed records', async () => {
    const client = new MockFirestore();
    const store = new FirestoreEntitlementQuotaStore({ client });
    assert.equal(await store.getSubscription('user-1'), null);
    client.docs.set('commercialSubscriptions/user-1', { ...sub() });
    assert.equal((await store.getSubscription('user-1'))?.planId, 'advocate');
    client.docs.set('commercialSubscriptions/user-1', { uid: 'someone-else', planId: 'advocate' });
    assert.equal(await store.getSubscription('user-1'), null);
  });

  it('reserve is idempotent and commit charges once', async () => {
    const store = new FirestoreEntitlementQuotaStore({ client: new MockFirestore() });
    const first = await store.reserveUsage(reserveReq());
    const replay = await store.reserveUsage(reserveReq());
    assert.equal(first.replayed, false);
    assert.equal(replay.replayed, true);
    assert.equal(replay.summary.reserved, 4);
    const committed = await store.commitUsage('user-1', '2026-12', 'req-1', NOW);
    assert.deepEqual(committed, { allowance: 10, committed: 4, reserved: 0, available: 6 });
    const again = await store.commitUsage('user-1', '2026-12', 'req-1', NOW);
    assert.equal(again.committed, 4);
  });

  it('concurrent reserves cannot multiply quota', async () => {
    const store = new FirestoreEntitlementQuotaStore({ client: new MockFirestore() });
    const results = await Promise.allSettled([
      store.reserveUsage(reserveReq({ idempotencyKey: 'a', cost: 6 })),
      store.reserveUsage(reserveReq({ idempotencyKey: 'b', cost: 6 })),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof UsageLedgerError);
    assert.equal(rejected.reason.code, 'INSUFFICIENT_CREDITS');
    const summary = await store.summarizeUsage('user-1', '2026-12', 10, NOW);
    assert.equal(summary.reserved, 6);
    assert.equal(summary.available, 4);
  });

  it('concurrent replay of one idempotency key charges once', async () => {
    const store = new FirestoreEntitlementQuotaStore({ client: new MockFirestore() });
    const [a, b] = await Promise.all([
      store.reserveUsage(reserveReq()),
      store.reserveUsage(reserveReq()),
    ]);
    assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
    assert.equal((await store.summarizeUsage('user-1', '2026-12', 10, NOW)).reserved, 4);
  });

  it('rolls back staged writes when the transaction commit fails', async () => {
    const client = new MockFirestore();
    const store = new FirestoreEntitlementQuotaStore({ client });
    client.failNextCommit = true;
    await assert.rejects(
      () => store.reserveUsage(reserveReq()),
      (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
    );
    assert.equal(client.docs.size, 0);
    const retry = await store.reserveUsage(reserveReq());
    assert.equal(retry.replayed, false);
    assert.equal(retry.summary.reserved, 4);
  });

  it('release frees credits and unknown accounts fail closed', async () => {
    const store = new FirestoreEntitlementQuotaStore({ client: new MockFirestore() });
    await store.reserveUsage(reserveReq());
    const released = await store.releaseUsage('user-1', '2026-12', 'req-1', NOW);
    assert.equal(released.available, 10);
    await assert.rejects(() => store.commitUsage('ghost', '2026-12', 'x', NOW));
  });

  it('corrupt stored usage fails closed instead of resetting quota', async () => {
    const client = new MockFirestore();
    const store = new FirestoreEntitlementQuotaStore({ client });
    await store.reserveUsage(reserveReq());
    const path = [...client.docs.keys()][0];
    client.docs.set(path, { uid: 'user-1', period: '2026-12', allowance: 'lots', reservations: [] });
    await assert.rejects(() => store.reserveUsage(reserveReq({ idempotencyKey: 'req-2' })), DurableStoreUnavailableError);
    await assert.rejects(() => store.summarizeUsage('user-1', '2026-12', 10, NOW), DurableStoreUnavailableError);
  });
});

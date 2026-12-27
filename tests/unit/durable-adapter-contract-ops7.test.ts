import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DurableStoreUnavailableError,
  EntitlementQuotaStoreError,
  InMemoryEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  FirestoreEntitlementQuotaStore,
  type FirestoreDocumentReferenceLike,
  type FirestoreTransactionClientLike,
  type FirestoreTransactionLike,
} from '../../lib/commercial/firestore-durable-store.server';
import type { SubscriptionRecord } from '../../lib/commercial/entitlements';

/**
 * Adapter contract parity (ops7): the in-memory reference adapter and the
 * Firestore-like durable adapter must enforce the SAME boundary validation
 * and fail-closed semantics, so dev/test behaviour cannot diverge from the
 * durable path that production will inject. No live Firebase/payments/AI.
 */

const NOW = new Date('2026-12-25T00:00:00.000Z');

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

class MockFirestore implements FirestoreTransactionClientLike {
  readonly durable = true;
  docs = new Map<string, Record<string, unknown>>();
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
  async runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    const staged = new Map<string, Record<string, unknown>>();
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
    for (const [path, data] of staged) this.docs.set(path, data);
    return result;
  }
}

function sub(overrides: Record<string, unknown> = {}): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    ...overrides,
  } as SubscriptionRecord;
}

function req(overrides: Record<string, unknown> = {}) {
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

function bothAdapters(): Array<[string, EntitlementQuotaStore, MockFirestore | null]> {
  const client = new MockFirestore();
  return [
    ['in-memory', new InMemoryEntitlementQuotaStore(), null],
    ['firestore-like', new FirestoreEntitlementQuotaStore({ client }), client],
  ];
}

describe('durable adapter contract parity (ops7)', () => {
  it('both adapters reject impossible period months on every operation', async () => {
    for (const [name, store] of bothAdapters()) {
      for (const period of ['2026-13', '2026-00', '2026-1', '26-12']) {
        await assert.rejects(
          () => store.summarizeUsage('user-1', period, 10, NOW),
          EntitlementQuotaStoreError,
          `${name} summarize ${period}`
        );
        await assert.rejects(
          () => store.reserveUsage(req({ period })),
          EntitlementQuotaStoreError,
          `${name} reserve ${period}`
        );
        await assert.rejects(
          () => store.commitUsage('user-1', period, 'req-1', NOW),
          EntitlementQuotaStoreError,
          `${name} commit ${period}`
        );
        await assert.rejects(
          () => store.releaseUsage('user-1', period, 'req-1', NOW),
          EntitlementQuotaStoreError,
          `${name} release ${period}`
        );
      }
    }
  });

  it('both adapters reject whitespace/padded uids instead of minting split accounts', async () => {
    for (const [name, store] of bothAdapters()) {
      for (const uid of ['  ', ' user-1', 'user-1 ', 'user 1\t']) {
        await assert.rejects(
          () => store.summarizeUsage(uid, '2026-12', 10, NOW),
          EntitlementQuotaStoreError,
          `${name} summarize uid ${JSON.stringify(uid)}`
        );
        await assert.rejects(
          () => store.reserveUsage(req({ uid })),
          EntitlementQuotaStoreError,
          `${name} reserve uid ${JSON.stringify(uid)}`
        );
        await assert.rejects(
          () => store.getSubscription(uid),
          EntitlementQuotaStoreError,
          `${name} getSubscription uid ${JSON.stringify(uid)}`
        );
      }
    }
  });

  it('both adapters reject malformed idempotency keys at the store boundary', async () => {
    for (const [name, store] of bothAdapters()) {
      for (const idempotencyKey of ['bad key!', '-leading', '.leading', 'key/with/slash', '']) {
        await assert.rejects(
          () => store.reserveUsage(req({ idempotencyKey })),
          EntitlementQuotaStoreError,
          `${name} reserve key ${JSON.stringify(idempotencyKey)}`
        );
        await assert.rejects(
          () => store.commitUsage('user-1', '2026-12', idempotencyKey, NOW),
          EntitlementQuotaStoreError,
          `${name} commit key ${JSON.stringify(idempotencyKey)}`
        );
      }
    }
  });

  it('caller mutation of a returned reservation cannot free quota (either adapter)', async () => {
    for (const [name, store] of bothAdapters()) {
      const first = await store.reserveUsage(req());
      (first.reservation as { cost: number }).cost = 0;
      (first.reservation as { status: string }).status = 'released';
      (first.reservation as { settledAt: string | null }).settledAt = NOW.toISOString();
      const summary = await store.summarizeUsage('user-1', '2026-12', 10, NOW);
      assert.deepEqual(
        summary,
        { allowance: 10, committed: 0, reserved: 4, available: 6 },
        `${name} summary after caller mutation`
      );
      // And the original reservation still commits exactly once at full cost.
      const committed = await store.commitUsage('user-1', '2026-12', 'req-1', NOW);
      assert.equal(committed.committed, 4, `${name} commit after caller mutation`);
    }
  });

  it('corrupt stored reservations fail closed 503, never as a ledger/replay error', async () => {
    const corrupt: Array<[string, Record<string, unknown>]> = [
      ['bad dates', { reservedAt: 'junk', expiresAt: 'junk' }],
      ['settled while reserved', { settledAt: NOW.toISOString() }],
      ['unsettled while committed', { status: 'committed', settledAt: null }],
      ['cost above allowance ceiling', { cost: 2_000_000_000, status: 'committed', settledAt: NOW.toISOString() }],
      ['malformed stored key', { idempotencyKey: 'bad key!' }],
      ['impossible calendar date', { reservedAt: '2026-02-30T00:00:00.000Z' }],
    ];
    for (const [label, patch] of corrupt) {
      const client = new MockFirestore();
      const store = new FirestoreEntitlementQuotaStore({ client });
      client.docs.set('commercialUsageAccounts/2026-12__user-1', {
        uid: 'user-1',
        period: '2026-12',
        allowance: 10,
        reservations: [
          {
            idempotencyKey: 'old-1',
            feature: 'ai.tutor',
            cost: 4,
            status: 'reserved',
            reservedAt: NOW.toISOString(),
            expiresAt: '2026-12-25T00:05:00.000Z',
            settledAt: null,
            ...patch,
          },
        ],
      });
      // ai-usage maps UsageLedgerError on reserve to a 409 replay with no
      // ops alert; corrupt durable state must surface as 503 instead.
      await assert.rejects(
        () => store.reserveUsage(req({ idempotencyKey: 'new-1' })),
        (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503,
        `reserve with ${label}`
      );
      await assert.rejects(
        () => store.summarizeUsage('user-1', '2026-12', 10, NOW),
        (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503,
        `summarize with ${label}`
      );
      await assert.rejects(
        () => store.commitUsage('user-1', '2026-12', 'old-1', NOW),
        (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503,
        `commit with ${label}`
      );
    }
  });

  it('malformed subscription records grant nothing on either adapter', async () => {
    const malformed: Array<[string, Record<string, unknown>]> = [
      ['empty planId', { planId: '' }],
      ['negative planVersion', { planVersion: -3 }],
      ['zero planVersion', { planVersion: 0 }],
      ['bogus status', { status: 'bogus' }],
      ['junk period start', { currentPeriodStart: 'junk' }],
      ['junk period end', { currentPeriodEnd: '2027-13-01T00:00:00.000Z' }],
      ['negative seats', { seats: -50 }],
      ['zero seats', { seats: 0 }],
      ['empty orgId', { orgId: '' }],
      ['junk graceEndsAt', { graceEndsAt: 'junk' }],
      ['non-boolean cancelAtPeriodEnd', { cancelAtPeriodEnd: 'yes' }],
    ];
    for (const [label, patch] of malformed) {
      const client = new MockFirestore();
      const durable = new FirestoreEntitlementQuotaStore({ client });
      client.docs.set('commercialSubscriptions/user-1', { ...sub(patch) });
      assert.equal(await durable.getSubscription('user-1'), null, `firestore-like ${label}`);

      const memory = new InMemoryEntitlementQuotaStore();
      assert.throws(
        () => memory.seedSubscription(sub(patch)),
        EntitlementQuotaStoreError,
        `in-memory seed ${label}`
      );
      assert.equal(await memory.getSubscription('user-1'), null, `in-memory ${label} not stored`);
    }
  });

  it('valid subscription records round-trip identically on both adapters', async () => {
    const record = sub({ cancelAtPeriodEnd: true, seats: 5, orgId: 'org-1' });
    const client = new MockFirestore();
    const durable = new FirestoreEntitlementQuotaStore({ client });
    client.docs.set('commercialSubscriptions/user-1', { ...record });
    const memory = new InMemoryEntitlementQuotaStore({ subscriptions: [record] });
    assert.deepEqual(await durable.getSubscription('user-1'), record);
    assert.deepEqual(await memory.getSubscription('user-1'), record);
    // Returned records are copies: mutating one cannot rewrite stored state.
    const got = await memory.getSubscription('user-1');
    (got as { status: string }).status = 'cancelled';
    assert.equal((await memory.getSubscription('user-1'))?.status, 'active');
  });
});

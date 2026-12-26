import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertStorePeriod,
  assertStoreUid,
  DurableStoreUnavailableError,
  EntitlementQuotaStoreError,
  InMemoryEntitlementQuotaStore,
  resetEntitlementQuotaStoreForTests,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import { FirestoreEntitlementQuotaStore } from '../../lib/commercial/firestore-durable-store.server';

/**
 * Production fail-closed residuals for the durable-store boundary,
 * following the 57c9b78/cb417d3/5a200f4 pattern: env:{} must never mask
 * a production process, malformed env/options and bogus kind/durable
 * declarations refuse 503, and no in-memory fallback is minted. The
 * Firestore adapter must not mint a "durable" store around a client
 * that does not declare durable === true (the webhook ledger already
 * requires this). Explicit non-production and genuine durable
 * declarations keep working.
 */

const NOW = new Date('2026-12-26T00:00:00.000Z');

function withProcessNodeEnv<T>(value: string | undefined, fn: () => T): T {
  const env = process.env as Record<string, string | undefined>;
  const prior = env.NODE_ENV;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
  try {
    return fn();
  } finally {
    if (prior === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prior;
  }
}

function unavailable(e: unknown): boolean {
  return e instanceof DurableStoreUnavailableError && e.status === 503;
}

function storeLike(overrides: Record<string, unknown> = {}): EntitlementQuotaStore {
  return {
    kind: 'durable',
    durable: true,
    getSubscription: async () => null,
    reserveUsage: async () => {
      throw new Error('not used');
    },
    commitUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
    releaseUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
    summarizeUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
    ...overrides,
  } as EntitlementQuotaStore;
}

function clientLike(overrides: Record<string, unknown> = {}) {
  return {
    durable: true,
    doc: (path: string) => ({ path }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: false, data: () => undefined }),
        set: () => undefined,
      }),
    ...overrides,
  };
}

describe('resolveEntitlementQuotaStore env:{} in a production process', () => {
  it('env:{} refuses 503 and mints no in-memory store', () => {
    resetEntitlementQuotaStoreForTests();
    withProcessNodeEnv('production', () => {
      assert.throws(() => resolveEntitlementQuotaStore({ env: {} }), unavailable);
      assert.throws(
        () => resolveEntitlementQuotaStore({ env: { CLPA_DURABLE_STORE: 'firestore' } }),
        unavailable
      );
      assert.throws(() => resolveEntitlementQuotaStore(), unavailable);
    });
    // Nothing was minted behind the refusal: explicit test env still
    // resolves fresh, and reset isolation still works.
    const store = resolveEntitlementQuotaStore({ env: { NODE_ENV: 'test' } });
    assert.equal(store.kind, 'in-memory');
    resetEntitlementQuotaStoreForTests();
  });

  it('env:{} with an injected in-memory store is refused in production', () => {
    const memory = new InMemoryEntitlementQuotaStore();
    withProcessNodeEnv('production', () => {
      assert.throws(
        () => resolveEntitlementQuotaStore({ env: {}, durableStore: memory }),
        unavailable
      );
    });
  });

  it('explicit non-production declaration still wins over process env', () => {
    withProcessNodeEnv('production', () => {
      const store = resolveEntitlementQuotaStore({ env: { NODE_ENV: 'test' } });
      assert.equal(store.kind, 'in-memory');
      assert.equal(store.durable, false);
    });
    resetEntitlementQuotaStoreForTests();
  });

  it('genuine durable store is accepted with env:{} in production', () => {
    const durable = storeLike();
    withProcessNodeEnv('production', () => {
      assert.equal(
        resolveEntitlementQuotaStore({ env: {}, durableStore: durable }),
        durable
      );
    });
  });
});

describe('resolveEntitlementQuotaStore malformed declarations', () => {
  it('malformed options refuse 503, not TypeError or silent defaults', () => {
    for (const options of [null, [], 'production', 42, true]) {
      assert.throws(
        () => resolveEntitlementQuotaStore(options as never),
        unavailable,
        `options=${String(options)}`
      );
    }
  });

  it('malformed env refuses 503 even outside production', () => {
    for (const env of [
      null,
      [],
      'test',
      { NODE_ENV: 42 },
      { NODE_ENV: null },
      { NODE_ENV: true },
      { NODE_ENV: 'test', CLPA_DURABLE_STORE: 42 },
      { CLPA_DURABLE_STORE: {} },
    ]) {
      assert.throws(
        () => resolveEntitlementQuotaStore({ env: env as never }),
        unavailable,
        `env=${JSON.stringify(env)}`
      );
    }
  });

  it('malformed env cannot mask a production process', () => {
    withProcessNodeEnv('production', () => {
      assert.throws(
        () => resolveEntitlementQuotaStore({ env: { NODE_ENV: 0 } as never }),
        unavailable
      );
    });
  });

  it('bogus kind/durable durableStore declarations refuse 503', () => {
    for (const durableStore of [
      null,
      'durable',
      storeLike({ durable: 'yes' }),
      storeLike({ durable: 1 }),
      storeLike({ durable: undefined }),
      storeLike({ kind: 'volatile' }),
      storeLike({ kind: 'in-memory', durable: true }),
      storeLike({ kind: 'durable', durable: false }),
      storeLike({ getSubscription: undefined }),
      storeLike({ reserveUsage: 'yes' }),
      storeLike({ summarizeUsage: null }),
    ]) {
      assert.throws(
        () =>
          resolveEntitlementQuotaStore({
            env: { NODE_ENV: 'production' },
            durableStore: durableStore as never,
          }),
        unavailable
      );
      // Also refused outside production: a bogus declaration is never
      // silently swapped for the in-memory fallback.
      assert.throws(
        () =>
          resolveEntitlementQuotaStore({
            env: { NODE_ENV: 'test' },
            durableStore: durableStore as never,
          }),
        unavailable
      );
    }
  });

  it('malformed alertDispatcher refuses 503 instead of masking failure', () => {
    for (const alertDispatcher of [null, 'yes', {}, { dispatch: 'yes' }]) {
      assert.throws(
        () =>
          resolveEntitlementQuotaStore({
            env: { NODE_ENV: 'production' },
            alertDispatcher: alertDispatcher as never,
          }),
        unavailable
      );
    }
  });
});

describe('InMemoryEntitlementQuotaStore malformed options', () => {
  it('malformed options/caps refuse instead of disabling caps', () => {
    for (const options of [
      null,
      [],
      'x',
      { maxAccounts: Number.NaN },
      { maxAccounts: -1 },
      { maxAccounts: 1.5 },
      { maxAccounts: '10' },
      { maxAccounts: Number.POSITIVE_INFINITY },
      { maxReservationsPerAccount: Number.NaN },
      { maxReservationsPerAccount: -1 },
      { subscriptions: 'user-1' },
      { subscriptions: 42 },
      { subscriptions: [null] },
      { subscriptions: [{ uid: 42 }] },
    ]) {
      assert.throws(
        () => new InMemoryEntitlementQuotaStore(options as never),
        (e: unknown) =>
          e instanceof DurableStoreUnavailableError ||
          e instanceof EntitlementQuotaStoreError,
        `options=${JSON.stringify(options)}`
      );
    }
  });

  it('valid caps still fail closed at capacity', async () => {
    const store = new InMemoryEntitlementQuotaStore({ maxAccounts: 0 });
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: '2026-12',
        allowance: 10,
        idempotencyKey: 'req-1',
        feature: 'ai.tutor',
        cost: 1,
        now: NOW,
      }),
      unavailable
    );
  });

  it('non-string uid/period/key and malformed requests refuse 400', async () => {
    assert.throws(() => assertStoreUid(42 as never), EntitlementQuotaStoreError);
    assert.throws(() => assertStoreUid(null as never), EntitlementQuotaStoreError);
    assert.throws(() => assertStorePeriod(202612 as never), EntitlementQuotaStoreError);
    const store = new InMemoryEntitlementQuotaStore();
    await assert.rejects(store.reserveUsage(null as never), EntitlementQuotaStoreError);
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: '2026-12',
        allowance: 10,
        idempotencyKey: 42 as never,
        feature: 'ai.tutor',
        cost: 1,
        now: NOW,
      }),
      EntitlementQuotaStoreError
    );
    await assert.rejects(
      store.commitUsage('user-1', '2026-12', 42 as never, NOW),
      EntitlementQuotaStoreError
    );
    await assert.rejects(
      store.summarizeUsage('user-1', '2026-12', 10, 'now' as never),
      EntitlementQuotaStoreError
    );
  });
});

describe('FirestoreEntitlementQuotaStore client declaration', () => {
  it('refuses clients that do not declare durable === true', () => {
    for (const client of [
      clientLike({ durable: undefined }),
      clientLike({ durable: false }),
      clientLike({ durable: 'yes' }),
      clientLike({ durable: 1 }),
      clientLike({ getDocument: 'yes' }),
      null,
      'firestore',
    ]) {
      assert.throws(
        () => new FirestoreEntitlementQuotaStore({ client: client as never }),
        unavailable
      );
    }
    for (const options of [null, [], 'x']) {
      assert.throws(
        () => new FirestoreEntitlementQuotaStore(options as never),
        unavailable
      );
    }
  });

  it('refuses non-string collection names', () => {
    assert.throws(
      () =>
        new FirestoreEntitlementQuotaStore({
          client: clientLike() as never,
          subscriptionsCollection: 42 as never,
        }),
      (e: unknown) =>
        e instanceof DurableStoreUnavailableError ||
        e instanceof EntitlementQuotaStoreError
    );
  });

  it('genuine durable client still constructs and resolves in production', () => {
    const store = new FirestoreEntitlementQuotaStore({ client: clientLike() as never });
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    withProcessNodeEnv('production', () => {
      assert.equal(resolveEntitlementQuotaStore({ env: {}, durableStore: store }), store);
    });
  });

  it('malformed snapshot refuses 503 on subscription lookup', async () => {
    for (const snapshot of [
      null,
      { exists: 'yes', data: () => ({}) },
      { exists: true, data: 'yes' },
      { exists: true },
    ]) {
      const store = new FirestoreEntitlementQuotaStore({
        client: clientLike({ getDocument: async () => snapshot }) as never,
      });
      await assert.rejects(store.getSubscription('user-1'), unavailable);
    }
  });

  it('malformed reserve request refuses 400 before transacting', async () => {
    const store = new FirestoreEntitlementQuotaStore({ client: clientLike() as never });
    await assert.rejects(store.reserveUsage(null as never), EntitlementQuotaStoreError);
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: '2026-12',
        allowance: 10,
        idempotencyKey: 42 as never,
        feature: 'ai.tutor',
        cost: 1,
        now: NOW,
      }),
      EntitlementQuotaStoreError
    );
  });
});

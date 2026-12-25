import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DurableStoreUnavailableError,
  InMemoryEntitlementQuotaStore,
  resetEntitlementQuotaStoreForTests,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  requireEntitlementForCaller,
  resolveEntitlementForCaller,
} from '../../lib/commercial/entitlements.server';
import { EntitlementError, type SubscriptionRecord } from '../../lib/commercial/entitlements';
import { UsageLedgerError } from '../../lib/commercial/usage-ledger';
import { ACADEMY_IDENTITY, validateRuntimeEnvironment } from '../../lib/env';
import { guardErrorToResponse } from '../../lib/ai-route-guard.server';

const NOW = new Date('2026-12-24T00:00:00.000Z');
const user = { uid: 'user-1', email: 'student@example.com', emailVerified: true };
const owner = {
  uid: 'owner-uid',
  email: ACADEMY_IDENTITY.soleOwnerEmail,
  emailVerified: true,
};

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

describe('durable entitlement/quota store — fail-closed resolution', () => {
  it('production without a durable adapter throws 503, whatever env names', () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', CLPA_DURABLE_STORE: 'memory' },
      { NODE_ENV: 'production', CLPA_DURABLE_STORE: 'firestore' },
      { NODE_ENV: 'production', CLPA_DURABLE_STORE: 'durable' },
    ]) {
      assert.throws(
        () => resolveEntitlementQuotaStore({ env }),
        (e: unknown) =>
          e instanceof DurableStoreUnavailableError &&
          e.status === 503 &&
          e.code === 'DURABLE_STORE_UNAVAILABLE'
      );
    }
  });

  it('development/test resolve to a shared in-memory store, resettable for tests', () => {
    resetEntitlementQuotaStoreForTests();
    const a = resolveEntitlementQuotaStore({ env: { NODE_ENV: 'test' } });
    const b = resolveEntitlementQuotaStore({ env: { NODE_ENV: 'development' } });
    assert.equal(a.kind, 'in-memory');
    assert.equal(a.durable, false);
    assert.equal(a, b);
    resetEntitlementQuotaStoreForTests();
    assert.notEqual(resolveEntitlementQuotaStore({ env: { NODE_ENV: 'test' } }), a);
    resetEntitlementQuotaStoreForTests();
  });

  it('an injected non-durable store is refused as a durable adapter', () => {
    const memory = new InMemoryEntitlementQuotaStore();
    assert.throws(
      () =>
        resolveEntitlementQuotaStore({
          env: { NODE_ENV: 'production' },
          durableStore: memory,
        }),
      DurableStoreUnavailableError
    );
  });

  it('an injected durable adapter is accepted in production', () => {
    const durable: EntitlementQuotaStore = {
      kind: 'durable',
      durable: true,
      getSubscription: async () => null,
      reserveUsage: async () => {
        throw new Error('not used');
      },
      commitUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
      releaseUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
      summarizeUsage: async () => ({ allowance: 0, committed: 0, reserved: 0, available: 0 }),
    };
    assert.equal(
      resolveEntitlementQuotaStore({ env: { NODE_ENV: 'production' }, durableStore: durable }),
      durable
    );
  });
});

describe('in-memory store — subscription + usage semantics (dev/test only)', () => {
  it('returns seeded subscriptions as copies and null for unknown uids', async () => {
    const store = new InMemoryEntitlementQuotaStore({ subscriptions: [sub()] });
    const got = await store.getSubscription('user-1');
    assert.equal(got?.planId, 'advocate');
    got!.planId = 'free';
    assert.equal((await store.getSubscription('user-1'))?.planId, 'advocate');
    assert.equal(await store.getSubscription('nobody'), null);
  });

  it('reserve is idempotent, commit charges once, release frees credits', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    const req = {
      uid: 'user-1',
      period: '2026-12',
      allowance: 10,
      idempotencyKey: 'req-1',
      feature: 'ai.tutor' as const,
      cost: 4,
      now: NOW,
    };
    const first = await store.reserveUsage(req);
    assert.equal(first.replayed, false);
    assert.equal(first.summary.available, 6);
    const replay = await store.reserveUsage(req);
    assert.equal(replay.replayed, true);
    assert.equal(replay.summary.available, 6);
    const committed = await store.commitUsage('user-1', '2026-12', 'req-1', NOW);
    assert.equal(committed.committed, 4);
    assert.equal(committed.available, 6);
    // Idempotent settle: committing again does not double-charge.
    assert.equal((await store.commitUsage('user-1', '2026-12', 'req-1', NOW)).committed, 4);

    await store.reserveUsage({ ...req, idempotencyKey: 'req-2', cost: 6 });
    assert.equal((await store.summarizeUsage('user-1', '2026-12', 10, NOW)).available, 0);
    const released = await store.releaseUsage('user-1', '2026-12', 'req-2', NOW);
    assert.equal(released.available, 6);
  });

  it('insufficient credits and idempotency conflicts are refused', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: '2026-12',
        allowance: 2,
        idempotencyKey: 'req-1',
        feature: 'ai.deep_research',
        cost: 10,
        now: NOW,
      }),
      (e: unknown) => e instanceof UsageLedgerError && e.code === 'INSUFFICIENT_CREDITS'
    );
    await store.reserveUsage({
      uid: 'user-1',
      period: '2026-12',
      allowance: 10,
      idempotencyKey: 'req-2',
      feature: 'ai.tutor',
      cost: 1,
      now: NOW,
    });
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: '2026-12',
        allowance: 10,
        idempotencyKey: 'req-2',
        feature: 'ai.diagram',
        cost: 3,
        now: NOW,
      }),
      (e: unknown) => e instanceof UsageLedgerError && e.code === 'IDEMPOTENCY_CONFLICT'
    );
  });

  it('capacity caps fail closed instead of evicting quota state', async () => {
    const store = new InMemoryEntitlementQuotaStore({
      maxAccounts: 1,
      maxReservationsPerAccount: 1,
    });
    const base = {
      period: '2026-12',
      allowance: 10,
      feature: 'ai.tutor' as const,
      cost: 1,
      now: NOW,
    };
    await store.reserveUsage({ ...base, uid: 'user-1', idempotencyKey: 'a' });
    await assert.rejects(
      store.reserveUsage({ ...base, uid: 'user-2', idempotencyKey: 'b' }),
      DurableStoreUnavailableError
    );
    await assert.rejects(
      store.reserveUsage({ ...base, uid: 'user-1', idempotencyKey: 'c' }),
      DurableStoreUnavailableError
    );
    // Replay of the existing reservation still works at capacity.
    const replay = await store.reserveUsage({ ...base, uid: 'user-1', idempotencyKey: 'a' });
    assert.equal(replay.replayed, true);
  });

  it('malformed uid/period are rejected before any state is created', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    await assert.rejects(store.getSubscription(''));
    await assert.rejects(
      store.reserveUsage({
        uid: 'user-1',
        period: 'Dec 2026',
        allowance: 10,
        idempotencyKey: 'a',
        feature: 'ai.tutor',
        cost: 1,
        now: NOW,
      })
    );
  });
});

describe('entitlement gating against the store boundary', () => {
  it('production paid/AI features fail closed 503 without a durable store', async () => {
    await assert.rejects(
      requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: { NODE_ENV: 'production' },
        now: NOW,
      }),
      (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
    );
    await assert.rejects(
      requireEntitlementForCaller(user, 'drafting.studio', 0, {
        env: { NODE_ENV: 'production' },
        now: NOW,
      }),
      DurableStoreUnavailableError
    );
  });

  it('production free features and owner bypass still resolve (preview)', async () => {
    const snap = await requireEntitlementForCaller(user, 'judgment.search.basic', 0, {
      env: { NODE_ENV: 'production' },
      now: NOW,
    });
    assert.equal(snap.planId, 'free');
    // Owner identity hardening: production email alone no longer bypasses;
    // a pinned owner UID is required evidence.
    await assert.rejects(
      requireEntitlementForCaller(owner, 'ai.deep_research', 10, {
        env: { NODE_ENV: 'production' },
        now: NOW,
      })
    );
    const ownerSnap = await requireEntitlementForCaller(owner, 'ai.deep_research', 10, {
      env: { NODE_ENV: 'production', CLPA_OWNER_UID: owner.uid },
      now: NOW,
    });
    assert.equal(ownerSnap.source, 'owner');
    const resolved = await resolveEntitlementForCaller(user, {
      env: { NODE_ENV: 'production' },
      now: NOW,
    });
    assert.equal(resolved.planId, 'free');
    assert.equal(resolved.quotas.aiCreditsPerMonth, 0);
  });

  it('dev/test in-memory subscription grants paid features; empty store denies', async () => {
    const store = new InMemoryEntitlementQuotaStore({ subscriptions: [sub()] });
    const snap = await requireEntitlementForCaller(user, 'ai.tutor', 1, {
      env: { NODE_ENV: 'test' },
      store,
      now: NOW,
    });
    assert.equal(snap.planId, 'advocate');
    assert.equal(snap.source, 'subscription');

    await assert.rejects(
      requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: { NODE_ENV: 'test' },
        store: new InMemoryEntitlementQuotaStore(),
        now: NOW,
      }),
      (e: unknown) => e instanceof EntitlementError && e.status === 403
    );
  });

  it('an in-memory store injected in production is refused, not used', async () => {
    const store = new InMemoryEntitlementQuotaStore({ subscriptions: [sub()] });
    await assert.rejects(
      requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: { NODE_ENV: 'production' },
        store,
        now: NOW,
      }),
      DurableStoreUnavailableError
    );
  });

  it('guard maps durable-store failure to a 503 JSON response with code', async () => {
    const response = guardErrorToResponse(
      new DurableStoreUnavailableError('Durable store is not configured.')
    );
    assert.equal(response?.status, 503);
    const body = (await response!.json()) as { code?: string };
    assert.equal(body.code, 'DURABLE_STORE_UNAVAILABLE');
  });
});

describe('startup env gate for the missing durable adapter', () => {
  const firebaseCfg = {
    projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
    firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
  };

  it('production external AI is refused until the durable adapter is wired', () => {
    const report = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      RESEARCH_TOKEN_SECRET: 'x'.repeat(32),
      GEMINI_API_KEY: 'x'.repeat(40),
      CLPA_DURABLE_STORE: 'firestore',
    });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.includes('Durable entitlement/quota store')));
  });

  it('production preview with AI/payments off still boots; dev AI is not blocked by this gate', () => {
    assert.equal(
      validateRuntimeEnvironment(firebaseCfg, {
        NODE_ENV: 'production',
        CLPA_EXTERNAL_AI_ENABLED: 'false',
      }).ok,
      true
    );
    const dev = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'development',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
    });
    assert.ok(!dev.errors.some((e) => e.includes('Durable entitlement/quota store')));
  });

  it('live-payment flags in production are refused until the adapter is wired', () => {
    const report = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
    });
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.includes('Durable entitlement/quota store')));
  });
});

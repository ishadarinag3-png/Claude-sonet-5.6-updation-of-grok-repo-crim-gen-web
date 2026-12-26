import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  requireEntitlement,
  resolveEntitlement,
  EntitlementError,
  type EntitlementSnapshot,
  type SubscriptionRecord,
} from '../../lib/commercial/entitlements';
import {
  requireEntitlementForCaller,
  resolveEntitlementForCaller,
} from '../../lib/commercial/entitlements.server';
import {
  DurableStoreUnavailableError,
  InMemoryEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
} from '../../lib/session-revocation.server';

/**
 * Production fail-closed residuals for entitlements, following the
 * 9509931/9d39f4b/57c9b78/cb417d3 pattern: an env object without
 * NODE_ENV must never resolve as non-production when process.env is
 * production (it previously yielded explicit production:false into
 * session-revocation and owner-identity, accepted an injected
 * in-memory quota store, and minted one via the resolver), malformed
 * env/options/caller declarations and bogus kind/durable store
 * declarations refuse with 503, and no in-memory fallback is minted.
 * Explicit non-production declarations, durable stores and the
 * documented production free-preview resolve keep working.
 */

const OWNER = 'babbushergill73@gmail.com';
const NOW = new Date('2026-12-24T00:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const user = {
  uid: 'user-1',
  email: 'student@example.com',
  emailVerified: true,
  authTimeSeconds: NOW_SECONDS - 60,
  issuedAtSeconds: NOW_SECONDS - 60,
};
const owner = { ...user, uid: 'owner-uid', email: OWNER };

function sub(): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
  };
}

function seededStore(): InMemoryEntitlementQuotaStore {
  return new InMemoryEntitlementQuotaStore({ subscriptions: [sub()] });
}

function durableStore(inner = seededStore()): EntitlementQuotaStore {
  return {
    kind: 'durable',
    durable: true,
    getSubscription: (uid) => inner.getSubscription(uid),
    reserveUsage: (request) => inner.reserveUsage(request),
    commitUsage: (uid, period, key, now) => inner.commitUsage(uid, period, key, now),
    releaseUsage: (uid, period, key, now) => inner.releaseUsage(uid, period, key, now),
    summarizeUsage: (uid, period, allowance, now) =>
      inner.summarizeUsage(uid, period, allowance, now),
  };
}

async function withProcessNodeEnv<T>(
  value: string | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const prior = env.NODE_ENV;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
  try {
    return await fn();
  } finally {
    if (prior === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prior;
  }
}

describe('entitlements env:{} in a production process', () => {
  it('paid feature without a durable store fails closed 503, no in-memory minted', async () => {
    await withProcessNodeEnv('production', async () => {
      await assert.rejects(
        requireEntitlementForCaller(user, 'ai.tutor', 1, { env: {}, now: NOW }),
        (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
      );
    });
  });

  it('injected in-memory store is refused, not used for paid access', async () => {
    await withProcessNodeEnv('production', async () => {
      await assert.rejects(
        requireEntitlementForCaller(user, 'ai.tutor', 1, {
          env: {},
          store: seededStore(),
          now: NOW,
        }),
        DurableStoreUnavailableError
      );
      // Documented preview resolve: free snapshot, never the seeded plan.
      const resolved = await resolveEntitlementForCaller(user, {
        env: {},
        store: seededStore(),
        now: NOW,
      });
      assert.equal(resolved.planId, 'free');
      assert.equal(resolved.quotas.aiCreditsPerMonth, 0);
    });
  });

  it('owner email alone does not bypass; pinned UID still does', async () => {
    await withProcessNodeEnv('production', async () => {
      await assert.rejects(
        requireEntitlementForCaller(owner, 'ai.deep_research', 10, { env: {}, now: NOW })
      );
      const snap = await requireEntitlementForCaller(owner, 'ai.deep_research', 10, {
        env: { CLPA_OWNER_UID: owner.uid },
        now: NOW,
      });
      assert.equal(snap.source, 'owner');
    });
  });

  it('in-memory session-revocation store fails closed, not production:false', async () => {
    await withProcessNodeEnv('production', async () => {
      await assert.rejects(
        requireEntitlementForCaller(user, 'judgment.search.basic', 0, {
          env: {},
          sessionRevocationStore: new InMemorySessionRevocationStore(),
          now: NOW,
        }),
        (e: unknown) =>
          e instanceof SessionRevocationUnavailableError && e.status === 503
      );
    });
  });

  it('durable store with env:{} still grants the subscription plan', async () => {
    await withProcessNodeEnv('production', async () => {
      const snap = await requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: {},
        store: durableStore(),
        now: NOW,
      });
      assert.equal(snap.planId, 'advocate');
    });
  });

  it('explicit non-production env and non-prod process keep in-memory behaviour', async () => {
    await withProcessNodeEnv('production', async () => {
      const snap = await requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: { NODE_ENV: 'test' },
        store: seededStore(),
        now: NOW,
      });
      assert.equal(snap.planId, 'advocate');
    });
    await withProcessNodeEnv('test', async () => {
      const snap = await requireEntitlementForCaller(user, 'ai.tutor', 1, {
        env: {},
        store: seededStore(),
        now: NOW,
      });
      assert.equal(snap.planId, 'advocate');
    });
  });
});

describe('entitlements malformed declarations fail closed', () => {
  const MALFORMED_ENVS = [
    'production',
    42,
    null,
    [],
    { NODE_ENV: 42 },
    { NODE_ENV: null },
    { NODE_ENV: true },
    { CLPA_OWNER_UID: 42 },
    { CLPA_REQUIRE_SESSION_REVOCATION: true },
    { CLPA_OWNER_REQUIRE_REVOCATION_CHECK: 1 },
  ] as unknown[];

  it('malformed env refuses 503 on resolve and require', async () => {
    for (const env of MALFORMED_ENVS) {
      await assert.rejects(
        resolveEntitlementForCaller(user, { env, now: NOW } as never),
        DurableStoreUnavailableError,
        JSON.stringify(env)
      );
      await assert.rejects(
        requireEntitlementForCaller(user, 'judgment.search.basic', 0, {
          env,
          now: NOW,
        } as never),
        DurableStoreUnavailableError,
        JSON.stringify(env)
      );
    }
  });

  it('bogus kind/durable quota-store declarations refuse anywhere', async () => {
    const base = durableStore();
    const bogus = [
      { ...base, kind: 'volatile' },
      { ...base, durable: 'yes' },
      { ...base, durable: 1 },
      { ...base, kind: 'in-memory' },
      { ...base, durable: false },
      { kind: 'durable', durable: true },
      { ...base, getSubscription: undefined },
      null,
      'durable',
    ] as unknown[];
    for (const store of bogus) {
      for (const env of [{ NODE_ENV: 'test' }, { NODE_ENV: 'production' }]) {
        await assert.rejects(
          requireEntitlementForCaller(user, 'ai.tutor', 1, {
            env,
            store,
            now: NOW,
          } as never),
          DurableStoreUnavailableError,
          JSON.stringify(store)
        );
        // Not swallowed into a free resolve either.
        await assert.rejects(
          resolveEntitlementForCaller(user, { env, store, now: NOW } as never),
          DurableStoreUnavailableError,
          JSON.stringify(store)
        );
      }
    }
  });

  it('bogus session store / role / lookup / options / now refuse 503', async () => {
    const cases = [
      { sessionRevocationStore: null },
      { sessionRevocationStore: { kind: 'volatile', durable: 'yes' } },
      {
        sessionRevocationStore: {
          kind: 'durable',
          durable: true,
          getRevokedBeforeSeconds: async () => null,
        },
      },
      { sessionRole: 'admin' },
      { sessionRole: true },
      { lookup: 'yes' },
      { lookup: null },
      { now: '2026-12-24' },
      { now: new Date('not-a-date') },
    ] as unknown[];
    for (const options of cases) {
      await assert.rejects(
        resolveEntitlementForCaller(
          user,
          { env: { NODE_ENV: 'test' }, now: NOW, ...(options as object) } as never
        ),
        (e: unknown) =>
          e instanceof DurableStoreUnavailableError ||
          e instanceof SessionRevocationUnavailableError,
        JSON.stringify(options)
      );
    }
    for (const options of [null, 'x', 42, []] as unknown[]) {
      await assert.rejects(
        resolveEntitlementForCaller(user, options as never),
        DurableStoreUnavailableError
      );
      await assert.rejects(
        requireEntitlementForCaller(user, 'ai.tutor', 1, options as never),
        DurableStoreUnavailableError
      );
    }
  });

  it('malformed caller refuses instead of crashing or bypassing', async () => {
    const callers = [
      null,
      'owner',
      { uid: 'xK9mQ2vLp8Rt4Zw7Nc3Hd6Fs1Bj5', email: OWNER, emailVerified: 'yes' },
      { uid: 42, email: OWNER, emailVerified: true },
      { uid: 'xK9mQ2vLp8Rt4Zw7Nc3Hd6Fs1Bj5', email: undefined, emailVerified: true },
    ] as unknown[];
    for (const caller of callers) {
      await assert.rejects(
        resolveEntitlementForCaller(caller as never, {
          env: { NODE_ENV: 'test' },
          now: NOW,
        }),
        DurableStoreUnavailableError,
        JSON.stringify(caller)
      );
    }
  });
});

describe('pure entitlements non-boolean flags fail closed', () => {
  it('non-boolean ownerIdentityVerified / emailVerified never grant owner', () => {
    for (const flag of ['false', 'yes', 0, 1, null] as unknown[]) {
      const snap = resolveEntitlement(owner, {
        ownerEmail: OWNER,
        now: NOW,
        ownerIdentityVerified: flag as never,
      });
      assert.notEqual(snap.source, 'owner', String(flag));
      assert.equal(snap.planId, 'free', String(flag));
    }
    const snap = resolveEntitlement(
      { ...owner, emailVerified: 'yes' as never },
      { ownerEmail: OWNER, now: NOW }
    );
    assert.equal(snap.planId, 'free');
    // Legacy undefined and explicit true keep working.
    assert.equal(
      resolveEntitlement(owner, { ownerEmail: OWNER, now: NOW }).source,
      'owner'
    );
    assert.equal(
      resolveEntitlement(owner, {
        ownerEmail: OWNER,
        now: NOW,
        ownerIdentityVerified: true,
      }).source,
      'owner'
    );
  });

  it('bogus snapshot quotas/features deny instead of granting or crashing', () => {
    const base = resolveEntitlement(user, {
      ownerEmail: OWNER,
      subscription: sub(),
      now: NOW,
    });
    for (const quotas of [{}, { aiCreditsPerMonth: 'lots' }, null] as unknown[]) {
      assert.throws(
        () =>
          requireEntitlement(
            { ...base, quotas } as EntitlementSnapshot,
            'ai.tutor',
            1
          ),
        (e: unknown) =>
          e instanceof EntitlementError && e.code === 'INSUFFICIENT_CREDITS'
      );
    }
    assert.throws(
      () =>
        requireEntitlement(
          { ...base, features: 'ai.tutor' } as unknown as EntitlementSnapshot,
          'ai.tutor',
          1
        ),
      (e: unknown) =>
        e instanceof EntitlementError && e.code === 'ENTITLEMENT_REQUIRED'
    );
  });
});

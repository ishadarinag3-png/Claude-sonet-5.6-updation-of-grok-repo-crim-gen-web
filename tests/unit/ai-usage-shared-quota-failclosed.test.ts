import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryEntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  reserveAiUsage,
  runWithAiUsageReservation,
} from '../../lib/commercial/ai-usage.server';
import {
  FileSharedQuotaStore,
  InMemorySharedQuotaStore,
  resolveSharedQuotaStore,
  resetSharedQuotaStoreForTests,
} from '../../lib/commercial/shared-quota-store.server';

// Production fail-closed residuals (pattern 9509931/57c9b78/cb417d3):
// env:{} must not mask a production process env, malformed env/options and
// bogus kind/durable/owner declarations must refuse rather than fall back
// to in-memory state or a credit bypass. External AI stays OFF throughout;
// `work` below is a local stub that must never run on a refusal.

const now = new Date('2026-12-25T10:00:00Z');
const caller = { uid: 'u1', email: 'a@example.com', emailVerified: true };

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'u1',
    isOwner: false,
    quotas: { aiCreditsPerMonth: 100 },
    ...overrides,
  } as never;
}

function aiOptions(overrides: Record<string, unknown> = {}) {
  return {
    caller,
    snapshot: snapshot(),
    feature: 'ai.tutor',
    store: new InMemoryEntitlementQuotaStore(),
    now,
    idempotencyKey: 'k-red',
    ...overrides,
  } as never;
}

async function withProcessNodeEnv<T>(
  value: string | undefined,
  run: () => Promise<T> | T
): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const previous = env.NODE_ENV;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previous;
    resetSharedQuotaStoreForTests();
  }
}

const is503 = (e: unknown) => (e as { status?: number }).status === 503;
const is400 = (e: unknown) => (e as { status?: number }).status === 400;

describe('ai-usage production fail-closed residuals', () => {
  it('env:{} does not mask production for an injected in-memory store', async () => {
    await withProcessNodeEnv('production', async () => {
      let ran = false;
      await assert.rejects(
        runWithAiUsageReservation(aiOptions({ env: {} }), async () => {
          ran = true;
        }),
        is503
      );
      assert.equal(ran, false);
    });
  });

  it('env:{} does not mask production when resolving the default store', async () => {
    await withProcessNodeEnv('production', async () => {
      await assert.rejects(
        reserveAiUsage(aiOptions({ env: {}, store: undefined })),
        is503
      );
    });
  });

  it('explicit non-production env declaration still resolves in-memory', async () => {
    await withProcessNodeEnv('production', async () => {
      const handle = await reserveAiUsage(
        aiOptions({ env: { NODE_ENV: 'test' } })
      );
      assert.equal(typeof handle.commit, 'function');
      assert.equal(typeof handle.release, 'function');
      await assert.doesNotReject(handle.release());
    });
  });

  it('malformed env declarations fail closed 503', async () => {
    await withProcessNodeEnv('test', async () => {
      for (const env of [
        'production',
        [],
        null,
        { NODE_ENV: 123 },
        { NODE_ENV: ['production'] },
        { NODE_ENV: null },
      ]) {
        await assert.rejects(reserveAiUsage(aiOptions({ env })), is503);
      }
    });
  });

  it('bogus store kind/durable declarations are refused, even outside production', async () => {
    await withProcessNodeEnv('test', async () => {
      const methods = {
        reserveUsage: async () => ({ replayed: false }),
        commitUsage: async () => ({}),
        releaseUsage: async () => ({}),
      };
      for (const store of [
        { ...methods, kind: 'in-memory', durable: 'yes' },
        { ...methods, kind: 'volatile', durable: true },
        { ...methods, kind: 'in-memory', durable: true },
        { ...methods, kind: 'durable', durable: false },
        { ...methods, kind: 'durable', durable: 1 },
        { kind: 'durable', durable: true },
        'durable-please',
        null,
      ]) {
        await assert.rejects(reserveAiUsage(aiOptions({ store })), is503);
      }
    });
  });

  it('non-boolean isOwner never bypasses credit reservation', async () => {
    await withProcessNodeEnv('test', async () => {
      for (const isOwner of ['yes', 1, 'true', {}]) {
        let ran = false;
        await assert.rejects(
          runWithAiUsageReservation(
            aiOptions({ snapshot: snapshot({ isOwner }) }),
            async () => {
              ran = true;
            }
          ),
          is503
        );
        assert.equal(ran, false);
      }
    });
  });

  it('unknown or malformed feature never resolves to a zero-cost bypass', async () => {
    await withProcessNodeEnv('test', async () => {
      for (const feature of ['ai.bogus', 'ai.tutor ', 42, null, undefined]) {
        await assert.rejects(reserveAiUsage(aiOptions({ feature })), is503);
      }
    });
  });

  it('malformed caller/snapshot/allowance fail closed', async () => {
    await withProcessNodeEnv('test', async () => {
      const cases = [
        aiOptions({ caller: null }),
        aiOptions({ caller: { uid: 42 } }),
        aiOptions({ caller: { uid: '' } }),
        aiOptions({ snapshot: null }),
        aiOptions({ snapshot: snapshot({ uid: 'someone-else' }) }),
        aiOptions({ snapshot: snapshot({ quotas: null }) }),
        // null allowance means unlimited and is owner-only; a non-owner
        // snapshot carrying it must not mint unlimited credits.
        aiOptions({ snapshot: snapshot({ quotas: { aiCreditsPerMonth: null } }) }),
        aiOptions({ snapshot: snapshot({ quotas: { aiCreditsPerMonth: NaN } }) }),
        aiOptions({ snapshot: snapshot({ quotas: { aiCreditsPerMonth: '100' } }) }),
        aiOptions({ snapshot: snapshot({ quotas: { aiCreditsPerMonth: -1 } }) }),
      ];
      for (const options of cases) {
        await assert.rejects(reserveAiUsage(options), is503);
      }
    });
  });

  it('malformed options/idempotencyKey/now/ttlMs fail closed, not TypeError', async () => {
    await withProcessNodeEnv('test', async () => {
      for (const options of [null, [], 'options', 42]) {
        await assert.rejects(reserveAiUsage(options as never), is503);
      }
      for (const overrides of [
        { idempotencyKey: 42 },
        { now: '2026-12-25' },
        { now: new Date('not-a-date') },
        { ttlMs: '60000' },
        { ttlMs: 0 },
        { ttlMs: NaN },
        { ttlMs: null },
      ]) {
        await assert.rejects(reserveAiUsage(aiOptions(overrides)), is503);
      }
    });
  });

  it('malformed reserve result from an injected store fails closed', async () => {
    await withProcessNodeEnv('test', async () => {
      for (const result of [null, {}, { replayed: 0 }, { replayed: 'false' }]) {
        const store = {
          kind: 'durable',
          durable: true,
          reserveUsage: async () => result,
          commitUsage: async () => ({}),
          releaseUsage: async () => ({}),
        };
        await assert.rejects(reserveAiUsage(aiOptions({ store })), is503);
      }
    });
  });

  it('non-function work is refused before any reservation is charged', async () => {
    await withProcessNodeEnv('test', async () => {
      const store = new InMemoryEntitlementQuotaStore();
      await assert.rejects(
        runWithAiUsageReservation(
          aiOptions({ store }),
          'not-a-function' as never
        )
      );
      const sum = await store.summarizeUsage('u1', '2026-12', 100, now);
      assert.deepEqual([sum.committed, sum.reserved], [0, 0]);
    });
  });

  it('verified owner and known zero-cost feature bypasses are preserved', async () => {
    await withProcessNodeEnv('production', async () => {
      const owner = await reserveAiUsage(
        aiOptions({
          env: {},
          store: undefined,
          snapshot: snapshot({
            isOwner: true,
            quotas: { aiCreditsPerMonth: null },
          }),
        })
      );
      assert.equal(owner.ownerBypass, true);
      await owner.commit();
      const free = await reserveAiUsage(
        aiOptions({ env: {}, feature: 'courses.full' })
      );
      assert.equal(free.cost, 0);
      await free.release();
    });
  });
});

describe('shared-quota production fail-closed residuals', () => {
  it('env:{} does not mask production in resolveSharedQuotaStore', async () => {
    await withProcessNodeEnv('production', () => {
      assert.throws(() => resolveSharedQuotaStore({ env: {} }), is503);
      assert.throws(() => resolveSharedQuotaStore(), is503);
    });
  });

  it('explicit non-production env still resolves the in-memory store', async () => {
    await withProcessNodeEnv('production', () => {
      const store = resolveSharedQuotaStore({ env: { NODE_ENV: 'test' } });
      assert.equal(store.kind, 'in-memory');
      assert.equal(store.durable, false);
    });
  });

  it('malformed options/env declarations fail closed 503', async () => {
    await withProcessNodeEnv('test', () => {
      for (const options of [null, [], 'options']) {
        assert.throws(
          () => resolveSharedQuotaStore(options as never),
          is503
        );
      }
      for (const env of [
        'production',
        [],
        null,
        { NODE_ENV: 123 },
        { NODE_ENV: ['production'] },
      ]) {
        assert.throws(
          () => resolveSharedQuotaStore({ env: env as never }),
          is503
        );
      }
    });
  });

  it('bogus durableStore declarations are refused, not accepted or replaced', async () => {
    await withProcessNodeEnv('test', () => {
      const methods = {
        acquire: async () => {
          throw new Error('must not be called');
        },
        release: async () => {},
      };
      for (const durableStore of [
        { ...methods, kind: 'durable', durable: 'yes' },
        { ...methods, kind: 'volatile', durable: true },
        { ...methods, kind: 'in-memory', durable: true },
        { ...methods, kind: 'durable', durable: false },
        { kind: 'durable', durable: true },
        null,
      ]) {
        assert.throws(
          () =>
            resolveSharedQuotaStore({
              env: { NODE_ENV: 'test' },
              durableStore: durableStore as never,
            }),
          is503
        );
      }
      const valid = { ...methods, kind: 'durable' as const, durable: true };
      assert.equal(
        resolveSharedQuotaStore({ env: {}, durableStore: valid as never }),
        valid as never
      );
    });
  });

  it('in-memory store caps must be bounded integers', () => {
    for (const options of [
      null,
      [],
      { maxQuotaKeys: NaN },
      { maxQuotaKeys: Infinity },
      { maxQuotaKeys: '2' },
      { maxQuotaKeys: 0 },
      { maxConcurrencyKeys: -1 },
      { maxConcurrencyKeys: 1.5 },
    ]) {
      assert.throws(
        () => new InMemorySharedQuotaStore(options as never),
        is503
      );
    }
    assert.ok(new InMemorySharedQuotaStore({ maxQuotaKeys: 2 }));
  });

  it('malformed acquire requests fail closed 400', async () => {
    const store = new InMemorySharedQuotaStore();
    const base = {
      routeKey: 'ai-tutor',
      uid: 'u1',
      maxRequestsPerWindow: 5,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    for (const request of [
      null,
      [],
      { ...base, routeKey: 123 },
      { ...base, uid: 123 },
      { ...base, uid: '' },
      { ...base, ip: 123 },
      { ...base, ip: null },
      { ...base, signal: { aborted: 0 } },
      { ...base, signal: 'aborted' },
      { ...base, concurrencyTtlMs: null },
      { ...base, nowMs: null },
    ]) {
      await assert.rejects(store.acquire(request as never), is400);
    }
    const lease = await store.acquire(base);
    await lease.release();
  });

  it('bogus deferUntilSettled arguments throw and release still frees the slot', async () => {
    const store = new InMemorySharedQuotaStore();
    const request = {
      routeKey: 'ai-tutor',
      uid: 'u1',
      maxRequestsPerWindow: 5,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    const lease = await store.acquire(request);
    assert.throws(
      () => lease.deferUntilSettled(Promise.resolve(), NaN),
      is400
    );
    assert.throws(
      () => lease.deferUntilSettled('not-a-promise' as never),
      is400
    );
    await lease.release();
    const next = await store.acquire(request);
    await next.release();
  });

  it('file store constructor refuses malformed file/options', () => {
    for (const file of [123, null, '', 'relative/path.json']) {
      assert.throws(
        () => new FileSharedQuotaStore(file as never),
        is503
      );
    }
    assert.throws(
      () => new FileSharedQuotaStore('/tmp/x.json', null as never),
      is503
    );
  });
});

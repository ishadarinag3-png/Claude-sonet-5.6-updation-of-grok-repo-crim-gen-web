import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiRateLimitError,
  classifyApiRateLimit,
  enforceApiRateLimit,
  withApiRateLimit,
} from '../../lib/api-rate-limit.server';
import {
  handleSearchRequest,
  judgmentSearchDailyLimit,
} from '../../lib/search/search-route.server';
import {
  InMemorySearchIndexAdapter,
  resetSearchIndexAdapterForTests,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';
import {
  InMemorySharedQuotaStore,
  resetSharedQuotaStoreForTests,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';

// Production fail-closed residuals (pattern 57c9b78/acedbf1) in the two
// direct injected-store paths: the general API rate-limit guard and the
// search route. env:{} must not mask a production process env (or an
// armed search kill switch), malformed env/options/deps and bogus
// kind/backend/durable declarations must refuse with a typed 503 rather
// than fall back to in-memory/sample state. Payments/external AI OFF,
// Gate 0 open, Level A 0; no adapter/store below contacts anything live.

const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://clpa.example${path}`, init);
const post = () =>
  new Request('http://localhost/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'BNSS' }),
  });
const noLease = () => ({ release: () => {}, deferUntilSettled: () => {} });
const guest = async (): Promise<SearchPrincipal> => ({ kind: 'guest' });
const member = (overrides: Record<string, unknown> = {}) =>
  ({
    kind: 'authenticated',
    uid: 'u1',
    features: ['judgment.search.basic'],
    isOwner: false,
    judgmentSearchesPerDay: 100,
    ...overrides,
  }) as never;

async function withProcessEnv<T>(
  patch: Record<string, string | undefined>,
  run: () => Promise<T> | T
): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const previous = new Map(Object.keys(patch).map((k) => [k, env[k]]));
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  try {
    return await run();
  } finally {
    for (const [k, v] of previous) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    resetSharedQuotaStoreForTests();
    resetSearchIndexAdapterForTests();
  }
}

const isApi503 = (e: unknown) =>
  e instanceof ApiRateLimitError && e.status === 503;

function quotaStoreFake(overrides: Record<string, unknown> = {}) {
  const inner = new InMemorySharedQuotaStore();
  let acquires = 0;
  const store = {
    kind: 'in-memory',
    durable: false,
    acquire: async (request: never) => {
      acquires += 1;
      return inner.acquire(request);
    },
    release: (id: string) => inner.release(id),
    ...overrides,
  };
  return { store: store as never, acquires: () => acquires };
}

function durableQuotaStore() {
  return quotaStoreFake({ kind: 'durable', durable: true });
}

function adapterFake(overrides: Record<string, unknown> = {}) {
  let searches = 0;
  const adapter = {
    backend: 'opensearch',
    durable: true,
    search: async () => {
      searches += 1;
      return { total: 0, limit: 20, offset: 0, results: [] };
    },
    ...overrides,
  };
  return { adapter: adapter as never, searches: () => searches };
}

function searchDeps(overrides: Record<string, unknown> = {}) {
  return {
    env: { NODE_ENV: 'test' },
    resolvePrincipal: guest,
    acquireLease: noLease,
    adapter: new InMemorySearchIndexAdapter(),
    quotaStore: new InMemorySharedQuotaStore(),
    ...overrides,
  } as never;
}

describe('api-rate-limit production fail-closed residuals', () => {
  it('env:{} does not mask production for an injected in-memory store', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      await assert.rejects(
        enforceApiRateLimit(req('/api/practice-hub'), {
          env: {},
          store: new InMemorySharedQuotaStore(),
          ip: '198.51.100.21',
        }),
        (e: unknown) =>
          isApi503(e) &&
          (e as ApiRateLimitError).code === 'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
    });
  });

  it('env:{} does not mask production identity or the default store', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const { store } = durableQuotaStore();
      await assert.rejects(
        enforceApiRateLimit(req('/api/practice-hub'), { env: {}, store }),
        (e: unknown) =>
          isApi503(e) &&
          (e as ApiRateLimitError).code === 'API_RATE_LIMIT_IDENTITY_UNAVAILABLE'
      );
      await assert.rejects(
        enforceApiRateLimit(req('/api/practice-hub'), {
          env: {},
          ip: '198.51.100.22',
        }),
        isApi503
      );
    });
  });

  it('explicit non-production env still resolves in-memory in a production process', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const lease = await enforceApiRateLimit(req('/api/practice-hub'), {
        env: { NODE_ENV: 'test' },
        store: new InMemorySharedQuotaStore(),
        ip: '198.51.100.23',
      });
      assert.ok(lease);
      await lease.release();
    });
  });

  it('malformed env/options fail closed 503, never TypeError or a pass', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      for (const env of [
        'production',
        [],
        null,
        { NODE_ENV: 123 },
        { NODE_ENV: null },
        { NODE_ENV: ['production'] },
        { CLPA_TRUST_PROXY_HEADERS: true },
        { CLPA_TRUSTED_PROXY_HOPS: 2 },
        { CLPA_SHARED_QUOTA_STORE: 123 },
      ]) {
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), {
            env,
            store: new InMemorySharedQuotaStore(),
            ip: '198.51.100.24',
          } as never),
          isApi503,
          JSON.stringify(env)
        );
      }
      for (const options of [null, [], 'x', 42]) {
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), options as never),
          isApi503,
          String(options)
        );
      }
    });
  });

  it('bogus store kind/durable declarations are refused, even outside production', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const bogus: Array<Record<string, unknown>> = [
        { kind: 'bogus', durable: false },
        { kind: 'bogus', durable: true },
        { kind: 'in-memory', durable: 'yes' },
        { kind: 'in-memory', durable: 1 },
        { kind: 'in-memory', durable: true },
        { kind: 'durable', durable: false },
        { kind: 'durable', durable: 'yes' },
        { kind: undefined, durable: 'yes' },
        { kind: 'durable', durable: true, acquire: undefined },
        { kind: 'in-memory', durable: false, release: 'x' },
      ];
      for (const overrides of bogus) {
        const { store, acquires } = quotaStoreFake(overrides);
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), {
            env: { NODE_ENV: 'test' },
            store,
            ip: '198.51.100.25',
          }),
          isApi503,
          JSON.stringify(overrides)
        );
        assert.equal(acquires(), 0, JSON.stringify(overrides));
      }
      for (const store of [null, 'x', 42, []]) {
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), {
            env: { NODE_ENV: 'test' },
            store,
            ip: '198.51.100.25',
          } as never),
          isApi503,
          String(store)
        );
      }
    });
  });

  it('kind may be omitted only with a boolean durable (existing fakes preserved)', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const prod = quotaStoreFake({ kind: undefined, durable: true });
      const lease = await enforceApiRateLimit(req('/api/practice-hub'), {
        env: { NODE_ENV: 'production' },
        store: prod.store,
        ip: '198.51.100.26',
      });
      assert.ok(lease);
      await lease.release();
      const dev = quotaStoreFake({ kind: undefined, durable: false });
      const devLease = await enforceApiRateLimit(req('/api/practice-hub'), {
        env: { NODE_ENV: 'test' },
        store: dev.store,
        ip: '198.51.100.26',
      });
      assert.ok(devLease);
      await devLease.release();
    });
  });

  it('malformed uid/ip/policy/nowMs/signal fail closed before acquiring', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const cases: Array<Record<string, unknown>> = [
        { uid: 123 },
        { uid: {} },
        { uid: '' },
        { ip: 123 },
        { ip: {} },
        { policy: null },
        { policy: 'tight' },
        { policy: [] },
        { nowMs: 'now' },
        { nowMs: Number.NaN },
        { nowMs: -1 },
        { signal: 'x' },
        { signal: { aborted: 'yes' } },
      ];
      for (const extra of cases) {
        const { store, acquires } = quotaStoreFake();
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), {
            env: { NODE_ENV: 'test' },
            store,
            ip: '198.51.100.27',
            ...extra,
          } as never),
          isApi503,
          JSON.stringify(extra)
        );
        assert.equal(acquires(), 0, JSON.stringify(extra));
      }
    });
  });

  it('a malformed lease handle from the store fails closed and is released', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      for (const handle of [null, 'x', {}, { leaseId: 1, expiresAtMs: 'x' }]) {
        let released = 0;
        const store = {
          kind: 'in-memory',
          durable: false,
          acquire: async () =>
            handle && typeof handle === 'object'
              ? { ...handle, release: async () => { released += 1; }, deferUntilSettled: () => {} }
              : handle,
          release: async () => {},
        } as unknown as SharedQuotaStore;
        await assert.rejects(
          enforceApiRateLimit(req('/api/practice-hub'), {
            env: { NODE_ENV: 'test' },
            store,
            ip: '198.51.100.28',
          }),
          isApi503,
          JSON.stringify(handle)
        );
        // Object handles must be released exactly once; non-object
        // handles have no release to call and must not invent one.
        assert.equal(released, handle && typeof handle === 'object' ? 1 : 0);
      }
    });
  });

  it('classify refuses malformed requests with a typed 503', () => {
    for (const bad of [null, undefined, 'x', {}, { method: 123, url: 'https://x/api/health' }]) {
      assert.throws(() => classifyApiRateLimit(bad as never), isApi503, String(bad));
    }
  });

  it('wrapper refuses a non-function handler before acquiring a lease', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const { store, acquires } = quotaStoreFake();
      const res = await withApiRateLimit(
        req('/api/practice-hub'),
        { env: { NODE_ENV: 'test' }, store, ip: '198.51.100.29' },
        'not-a-handler' as never
      );
      assert.equal(res.status, 503);
      assert.equal(acquires(), 0);
    });
  });
});

describe('search-route production fail-closed residuals', () => {
  it('env:{} does not mask production for injected in-memory adapter/quota', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const res = await handleSearchRequest(post(), searchDeps({ env: {} }));
      assert.equal(res.status, 503);
      assert.equal((await res.json()).code, 'SEARCH_INDEX_UNAVAILABLE');
    });
  });

  it('env:{} does not mask production for the default adapter or quota store', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const noAdapter = await handleSearchRequest(
        post(),
        searchDeps({ env: {}, adapter: undefined })
      );
      assert.equal(noAdapter.status, 503);
      assert.equal((await noAdapter.json()).code, 'SEARCH_INDEX_UNAVAILABLE');

      const { adapter } = adapterFake();
      const noQuota = await handleSearchRequest(
        post(),
        searchDeps({
          env: {},
          adapter,
          quotaStore: new InMemorySharedQuotaStore(),
          resolvePrincipal: async () => member(),
        })
      );
      assert.equal(noQuota.status, 503);
      assert.equal((await noQuota.json()).code, 'SHARED_QUOTA_STORE_UNAVAILABLE');
    });
  });

  it('env:{} does not mask an armed search kill switch', async () => {
    await withProcessEnv(
      { NODE_ENV: 'test', CLPA_KILL_SEARCH: 'true' },
      async () => {
        const res = await handleSearchRequest(post(), searchDeps({ env: {} }));
        assert.equal(res.status, 503);
        assert.equal((await res.json()).code, 'SEARCH_DISABLED');
      }
    );
  });

  it('explicit non-production env still serves sample search in a production process', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const res = await handleSearchRequest(post(), searchDeps());
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.corpus.kind, 'sample');
      assert.equal(body.corpus.levelACount, 0);
    });
  });

  it('malformed deps/env fail closed 503, never sample data', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      for (const deps of [null, [], 'x', 42]) {
        const res = await handleSearchRequest(post(), deps as never);
        assert.equal(res.status, 503, String(deps));
        assert.equal('results' in (await res.json()), false);
      }
      for (const env of [
        'production',
        [],
        null,
        { NODE_ENV: 123 },
        { NODE_ENV: null },
        { CLPA_KILL_SEARCH: true },
        { CLPA_SEARCH_CURSOR_SECRET: 123 },
        { CLPA_SHARED_QUOTA_STORE: 123 },
      ]) {
        const res = await handleSearchRequest(post(), searchDeps({ env }));
        assert.equal(res.status, 503, JSON.stringify(env));
        assert.equal('results' in (await res.json()), false);
      }
    });
  });

  it('bogus adapter backend/durable declarations are refused, even outside production', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const bogus: Array<Record<string, unknown>> = [
        { backend: 'bogus', durable: true },
        { backend: 'bogus', durable: false },
        { backend: 'in-memory-reference', durable: true },
        { backend: 'opensearch', durable: false },
        { backend: 'opensearch', durable: 'yes' },
        { backend: 'opensearch', durable: 1 },
        { backend: undefined, durable: 'yes' },
        { backend: 'opensearch', durable: true, search: undefined },
        { backend: 'opensearch', durable: true, searchPage: 'x' },
      ];
      for (const overrides of bogus) {
        const { adapter, searches } = adapterFake(overrides);
        const res = await handleSearchRequest(post(), searchDeps({ adapter }));
        assert.equal(res.status, 503, JSON.stringify(overrides));
        assert.equal((await res.json()).code, 'SEARCH_INDEX_UNAVAILABLE');
        assert.equal(searches(), 0, JSON.stringify(overrides));
      }
      for (const adapter of [null, 'x', 42, []]) {
        const res = await handleSearchRequest(post(), searchDeps({ adapter }));
        assert.equal(res.status, 503, String(adapter));
      }
    });
  });

  it('adapter backend may be omitted only with a boolean durable (existing fakes preserved)', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const { adapter } = adapterFake({ backend: undefined, durable: true });
      const { store } = durableQuotaStore();
      const res = await handleSearchRequest(
        post(),
        searchDeps({
          env: { NODE_ENV: 'production' },
          adapter,
          quotaStore: store,
          resolvePrincipal: async () => member(),
        })
      );
      assert.equal(res.status, 200);
      assert.equal((await res.json()).corpus.kind, 'durable');
    });
  });

  it('bogus quota-store kind/durable declarations are refused before acquiring', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const bogus: Array<Record<string, unknown>> = [
        { kind: 'bogus', durable: true },
        { kind: 'bogus', durable: false },
        { kind: 'in-memory', durable: 'yes' },
        { kind: 'in-memory', durable: true },
        { kind: 'durable', durable: false },
        { kind: 'durable', durable: 'yes' },
        { kind: undefined, durable: 'yes' },
        { kind: 'in-memory', durable: false, acquire: undefined },
        { kind: 'in-memory', durable: false, release: 'x' },
      ];
      for (const overrides of bogus) {
        const { store, acquires } = quotaStoreFake(overrides);
        const res = await handleSearchRequest(
          post(),
          searchDeps({ quotaStore: store })
        );
        assert.equal(res.status, 503, JSON.stringify(overrides));
        assert.equal((await res.json()).code, 'SHARED_QUOTA_STORE_UNAVAILABLE');
        assert.equal(acquires(), 0, JSON.stringify(overrides));
      }
      for (const quotaStore of [null, 'x', 42, []]) {
        const res = await handleSearchRequest(post(), searchDeps({ quotaStore }));
        assert.equal(res.status, 503, String(quotaStore));
      }
    });
  });

  it('quota-store kind may be omitted only with a boolean durable', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const { adapter } = adapterFake();
      const { store } = quotaStoreFake({ kind: undefined, durable: true });
      const res = await handleSearchRequest(
        post(),
        searchDeps({
          env: { NODE_ENV: 'production' },
          adapter,
          quotaStore: store,
          resolvePrincipal: async () => member(),
        })
      );
      assert.equal(res.status, 200);
    });
  });

  it('malformed principal declarations fail closed before lease/quota/search', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const principals: unknown[] = [
        null,
        'x',
        [],
        { kind: 'bogus' },
        member({ uid: 123 }),
        member({ uid: '' }),
        member({ features: 'judgment.search.basic' }),
        member({ features: ['bogus.feature'] }),
        member({ isOwner: 'yes' }),
        member({ isOwner: 'yes', judgmentSearchesPerDay: null }),
        member({ judgmentSearchesPerDay: '100' }),
      ];
      for (const principal of principals) {
        const { adapter, searches } = adapterFake({
          backend: 'in-memory-reference',
          durable: false,
        });
        const { store, acquires } = quotaStoreFake();
        let leases = 0;
        const res = await handleSearchRequest(
          post(),
          searchDeps({
            adapter,
            quotaStore: store,
            resolvePrincipal: async () => principal,
            acquireLease: () => {
              leases += 1;
              return noLease();
            },
          })
        );
        assert.equal(res.status, 503, JSON.stringify(principal));
        assert.equal(searches(), 0, JSON.stringify(principal));
        assert.equal(acquires(), 0, JSON.stringify(principal));
        assert.equal(leases, 0, JSON.stringify(principal));
      }
    });
  });

  it('judgmentSearchDailyLimit refuses malformed principals directly', () => {
    for (const principal of [
      null,
      [],
      { kind: 'bogus' },
      member({ isOwner: 'yes' }),
      member({ judgmentSearchesPerDay: '100' }),
    ]) {
      assert.throws(
        () => judgmentSearchDailyLimit(principal as never),
        (e: unknown) => (e as { status?: number }).status === 503,
        JSON.stringify(principal)
      );
    }
    assert.equal(judgmentSearchDailyLimit({ kind: 'guest' }), 20);
    assert.equal(
      judgmentSearchDailyLimit(member({ isOwner: true, judgmentSearchesPerDay: null }) as never),
      null
    );
  });

  it('malformed deps functions/clock/secret and lease handles fail closed', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      for (const extra of [
        { resolvePrincipal: 'x' },
        { acquireLease: 'x' },
        { nowMs: 'now' },
        { nowMs: Number.NaN },
        { cursorSecret: 123 },
        { acquireLease: () => null },
        { acquireLease: () => ({}) },
        { acquireLease: () => ({ release: 'x' }) },
      ]) {
        const res = await handleSearchRequest(post(), searchDeps(extra));
        assert.equal(res.status, 503, JSON.stringify(Object.keys(extra)));
        assert.equal('results' in (await res.json()), false);
      }
    });
  });

  it('a malformed quota lease handle or search result fails closed', async () => {
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const badHandle = quotaStoreFake({
        acquire: async () => ({ leaseId: 1, release: async () => {} }),
      });
      const res1 = await handleSearchRequest(
        post(),
        searchDeps({ quotaStore: badHandle.store })
      );
      assert.equal(res1.status, 503);

      const { adapter } = adapterFake({
        backend: 'in-memory-reference',
        durable: false,
        search: async () => null,
      });
      const res2 = await handleSearchRequest(post(), searchDeps({ adapter }));
      assert.equal(res2.status, 503);
      assert.equal('results' in (await res2.json()), false);
    });
  });
});

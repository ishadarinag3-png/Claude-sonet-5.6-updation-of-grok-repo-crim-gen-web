import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleSearchRequest } from '../../lib/search/search-route.server';
import {
  InMemorySearchIndexAdapter,
  type SearchIndexAdapter,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';
import {
  InMemorySharedQuotaStore,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';
import { FREE_PLAN } from '../../lib/commercial/plans';

const noLease = () => ({ release: () => {}, deferUntilSettled: () => {} });
const T0 = Date.parse('2026-12-25T10:00:00.000Z');

function post(): Request {
  return new Request('http://localhost/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'BNSS' }),
  });
}

function deps(
  principal: SearchPrincipal,
  quotaStore: SharedQuotaStore,
  extra: Record<string, unknown> = {}
) {
  return {
    env: { NODE_ENV: 'test' },
    resolvePrincipal: async () => principal,
    acquireLease: noLease,
    adapter: new InMemorySearchIndexAdapter(),
    quotaStore,
    nowMs: T0,
    ...extra,
  };
}

const member = (uid: string, quota: number | null, isOwner = false): SearchPrincipal => ({
  kind: 'authenticated',
  uid,
  features: ['judgment.search.basic'],
  isOwner,
  judgmentSearchesPerDay: quota,
});

describe('plan judgmentSearchesPerDay quota on search route', () => {
  it('guest is capped at the free-plan daily quota, then 429 with Retry-After', async () => {
    const store = new InMemorySharedQuotaStore();
    const limit = FREE_PLAN.quotas.judgmentSearchesPerDay;
    for (let i = 0; i < limit; i += 1) {
      const res = await handleSearchRequest(post(), deps({ kind: 'guest' }, store));
      assert.equal(res.status, 200, `request ${i + 1}`);
      assert.equal(res.headers.get('x-judgment-search-limit'), String(limit));
    }
    const over = await handleSearchRequest(post(), deps({ kind: 'guest' }, store));
    assert.equal(over.status, 429);
    assert.equal((await over.json()).code, 'SHARED_QUOTA_LIMIT');
    assert.ok(Number(over.headers.get('retry-after')) > 0);
  });

  it('authenticated plan quota is per-uid: another uid is unaffected', async () => {
    const store = new InMemorySharedQuotaStore();
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 2), store))).status, 200);
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 2), store))).status, 200);
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 2), store))).status, 429);
    assert.equal((await handleSearchRequest(post(), deps(member('u2', 2), store))).status, 200);
  });

  it('quota window resets after 24 hours', async () => {
    const store = new InMemorySharedQuotaStore();
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 1), store))).status, 200);
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 1), store))).status, 429);
    const nextDay = await handleSearchRequest(
      post(),
      deps(member('u1', 1), store, { nowMs: T0 + 24 * 60 * 60_000 + 1 })
    );
    assert.equal(nextDay.status, 200);
  });

  it('invalid request does not consume daily quota', async () => {
    const store = new InMemorySharedQuotaStore();
    const bad = await handleSearchRequest(
      new Request('http://localhost/api/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '  ' }),
      }),
      deps(member('u1', 1), store)
    );
    assert.equal(bad.status, 400);
    assert.equal((await handleSearchRequest(post(), deps(member('u1', 1), store))).status, 200);
  });

  it('verified owner (null quota) bypasses the store; non-owner null fails closed', async () => {
    const throwingStore: SharedQuotaStore = {
      kind: 'in-memory',
      durable: false,
      acquire: async () => {
        throw new Error('must not be called for owner');
      },
      release: async () => {},
    };
    const owner = await handleSearchRequest(post(), deps(member('owner', null, true), throwingStore));
    assert.equal(owner.status, 200);
    assert.equal(owner.headers.get('x-judgment-search-limit'), 'unlimited');

    const nonOwner = await handleSearchRequest(
      post(),
      deps(member('u1', null, false), new InMemorySharedQuotaStore())
    );
    assert.equal(nonOwner.status, 503);
    assert.equal((await nonOwner.json()).code, 'SEARCH_QUOTA_UNAVAILABLE');
  });

  it('zero quota denies with 429; malformed quota fails closed with 503', async () => {
    const zero = await handleSearchRequest(
      post(),
      deps(member('u1', 0), new InMemorySharedQuotaStore())
    );
    assert.equal(zero.status, 429);
    assert.equal((await zero.json()).code, 'SEARCH_QUOTA_EXHAUSTED');

    for (const quota of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      const res = await handleSearchRequest(
        post(),
        deps(member('u1', quota), new InMemorySharedQuotaStore())
      );
      assert.equal(res.status, 503, String(quota));
      assert.equal((await res.json()).code, 'SEARCH_QUOTA_UNAVAILABLE');
    }
  });

  it('production without a durable quota store fails closed 503, even with a durable search adapter', async () => {
    const durableAdapter = {
      durable: true,
      search: async () => ({ total: 0, limit: 20, offset: 0, results: [] }),
    } as unknown as SearchIndexAdapter;
    const res = await handleSearchRequest(post(), {
      env: { NODE_ENV: 'production' },
      resolvePrincipal: async () => member('u1', 100),
      acquireLease: noLease,
      adapter: durableAdapter,
      nowMs: T0,
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'SHARED_QUOTA_STORE_UNAVAILABLE');
  });

  it('production refuses an injected non-durable quota store', async () => {
    const durableAdapter = {
      durable: true,
      search: async () => ({ total: 0, limit: 20, offset: 0, results: [] }),
    } as unknown as SearchIndexAdapter;
    const res = await handleSearchRequest(post(), {
      env: { NODE_ENV: 'production' },
      resolvePrincipal: async () => member('u1', 100),
      acquireLease: noLease,
      adapter: durableAdapter,
      quotaStore: new InMemorySharedQuotaStore(),
      nowMs: T0,
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'SHARED_QUOTA_STORE_UNAVAILABLE');
  });

  it('production with an injected durable quota store enforces the plan limit', async () => {
    const inner = new InMemorySharedQuotaStore();
    const durableStore: SharedQuotaStore = {
      kind: 'durable',
      durable: true,
      acquire: (req) => inner.acquire(req),
      release: (id) => inner.release(id),
    };
    const durableAdapter = {
      durable: true,
      search: async () => ({ total: 0, limit: 20, offset: 0, results: [] }),
    } as unknown as SearchIndexAdapter;
    const prodDeps = {
      env: { NODE_ENV: 'production' },
      resolvePrincipal: async () => member('u1', 1),
      acquireLease: noLease,
      adapter: durableAdapter,
      quotaStore: durableStore,
      nowMs: T0,
    };
    assert.equal((await handleSearchRequest(post(), prodDeps)).status, 200);
    assert.equal((await handleSearchRequest(post(), prodDeps)).status, 429);
  });
});

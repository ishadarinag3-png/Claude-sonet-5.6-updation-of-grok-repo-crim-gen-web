import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySharedQuotaStore,
  SharedQuotaLimitError,
  SharedQuotaStoreUnavailableError,
  resetSharedQuotaStoreForTests,
  resolveSharedQuotaStore,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';
import {
  acquireAiQuotaLeaseShared,
  guardErrorToResponse,
} from '../../lib/ai-route-guard.server';

// Shared quota/concurrency lease store boundary (BUG-002 remainder).
// In-memory implementation is dev/test only and per-instance; production
// must fail closed until a durable shared adapter is injected.
const cfg = {
  routeKey: 'tutor',
  maxRequestsPerWindow: 2,
  windowMs: 60_000,
  maxConcurrentPerUser: 1,
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('shared quota store — fail-closed resolution', () => {
  it('production without a durable adapter throws 503, whatever env names', () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', CLPA_SHARED_QUOTA_STORE: 'memory' },
      { NODE_ENV: 'production', CLPA_SHARED_QUOTA_STORE: 'redis' },
      { NODE_ENV: 'production', CLPA_SHARED_QUOTA_STORE: 'firestore' },
    ]) {
      assert.throws(
        () => resolveSharedQuotaStore({ env }),
        (e: unknown) =>
          e instanceof SharedQuotaStoreUnavailableError &&
          e.status === 503 &&
          e.code === 'SHARED_QUOTA_STORE_UNAVAILABLE'
      );
    }
  });

  it('an injected non-durable store is refused; a durable adapter is accepted', () => {
    assert.throws(
      () =>
        resolveSharedQuotaStore({
          env: { NODE_ENV: 'production' },
          durableStore: new InMemorySharedQuotaStore(),
        }),
      (e: unknown) => e instanceof SharedQuotaStoreUnavailableError
    );
    const durable: SharedQuotaStore = {
      kind: 'durable',
      durable: true,
      acquire: async () => {
        throw new Error('not called');
      },
      release: async () => {},
    };
    assert.equal(
      resolveSharedQuotaStore({ env: { NODE_ENV: 'production' }, durableStore: durable }),
      durable
    );
  });

  it('development/test resolve to a shared in-memory store, resettable for tests', () => {
    resetSharedQuotaStoreForTests();
    const a = resolveSharedQuotaStore({ env: { NODE_ENV: 'test' } });
    const b = resolveSharedQuotaStore({ env: { NODE_ENV: 'development' } });
    assert.equal(a, b);
    assert.equal(a.durable, false);
    resetSharedQuotaStoreForTests();
    assert.notEqual(resolveSharedQuotaStore({ env: { NODE_ENV: 'test' } }), a);
    resetSharedQuotaStoreForTests();
  });
});

describe('in-memory shared quota store — lease semantics (dev/test only)', () => {
  it('enforces concurrency, window quota and IP bucket with 429 + retry-after', async () => {
    const store = new InMemorySharedQuotaStore();
    const first = await store.acquire({ ...cfg, uid: 'u1', ip: '198.51.100.7', nowMs: 1_000 });
    assert.ok(first.leaseId.length >= 16);
    assert.ok(first.expiresAtMs > 1_000);
    // Concurrency: same uid/route already holds the only slot.
    await assert.rejects(
      store.acquire({ ...cfg, uid: 'u1', ip: '198.51.100.7', nowMs: 1_100 }),
      (e: unknown) => e instanceof SharedQuotaLimitError && e.status === 429
    );
    await first.release();
    const second = await store.acquire({ ...cfg, uid: 'u1', ip: '198.51.100.7', nowMs: 1_200 });
    await second.release();
    // Window quota: 2 requests already committed in the window.
    await assert.rejects(
      store.acquire({ ...cfg, uid: 'u1', ip: '198.51.100.7', nowMs: 1_300 }),
      (e: unknown) =>
        e instanceof SharedQuotaLimitError && e.status === 429 && (e.retryAfterSeconds ?? 0) > 0
    );
    // After the window passes, admission resumes.
    const later = await store.acquire({ ...cfg, uid: 'u1', ip: '198.51.100.7', nowMs: 62_000 });
    await later.release();
  });

  it('release is idempotent and identity-scoped: stale release cannot free a newer lease', async () => {
    const store = new InMemorySharedQuotaStore();
    const stale = await store.acquire({
      ...cfg, maxRequestsPerWindow: 100, uid: 'u2', ip: 'unknown',
      concurrencyTtlMs: 1_000, nowMs: 1_000,
    });
    // TTL expiry admits a fresh lease for the same uid/route.
    const fresh = await store.acquire({
      ...cfg, maxRequestsPerWindow: 100, uid: 'u2', ip: 'unknown',
      concurrencyTtlMs: 1_000, nowMs: 2_500,
    });
    assert.notEqual(stale.leaseId, fresh.leaseId);
    await stale.release();
    await stale.release(); // idempotent
    await assert.rejects(
      store.acquire({ ...cfg, maxRequestsPerWindow: 100, uid: 'u2', ip: 'unknown', nowMs: 2_600 }),
      (e: unknown) => e instanceof SharedQuotaLimitError && e.status === 429
    );
    await fresh.release();
    const again = await store.acquire({
      ...cfg, maxRequestsPerWindow: 100, uid: 'u2', ip: 'unknown', nowMs: 2_700,
    });
    await again.release();
  });

  it('capacity caps fail closed instead of evicting unexpired quota state', async () => {
    const store = new InMemorySharedQuotaStore({ maxQuotaKeys: 2, maxConcurrencyKeys: 2 });
    const a = await store.acquire({ ...cfg, uid: 'a', ip: 'unknown', nowMs: 1_000 });
    const b = await store.acquire({ ...cfg, uid: 'b', ip: 'unknown', nowMs: 1_000 });
    await assert.rejects(
      store.acquire({ ...cfg, uid: 'c', ip: 'unknown', nowMs: 1_000 }),
      (e: unknown) => e instanceof SharedQuotaLimitError && e.status === 429
    );
    // Existing holders are unaffected (no eviction / quota reset).
    await a.release();
    await b.release();
    // Expired state is swept, so admission resumes after expiry.
    const c = await store.acquire({ ...cfg, uid: 'c', ip: 'unknown', nowMs: 1_000 + 11 * 60_000 });
    await c.release();
  });

  it('rejects malformed requests and pre-aborted signals before creating state', async () => {
    const store = new InMemorySharedQuotaStore();
    for (const bad of [
      { ...cfg, uid: '', ip: 'unknown' },
      { ...cfg, uid: 'x'.repeat(129), ip: 'unknown' },
      { ...cfg, routeKey: 'bad route!', uid: 'u', ip: 'unknown' },
      { ...cfg, maxRequestsPerWindow: 0, uid: 'u', ip: 'unknown' },
      { ...cfg, maxRequestsPerWindow: Number.NaN, uid: 'u', ip: 'unknown' },
      { ...cfg, windowMs: -1, uid: 'u', ip: 'unknown' },
      { ...cfg, maxConcurrentPerUser: 1.5, uid: 'u', ip: 'unknown' },
      { ...cfg, concurrencyTtlMs: 10, uid: 'u', ip: 'unknown' },
      { ...cfg, uid: 'u', ip: 'not-an-ip' },
    ]) {
      await assert.rejects(store.acquire(bad), (e: unknown) =>
        e instanceof Error && (e as { status?: number }).status === 400
      );
    }
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      store.acquire({ ...cfg, uid: 'u3', ip: 'unknown', signal: controller.signal }),
      (e: unknown) => e instanceof Error && (e as { status?: number }).status === 499
    );
    assert.deepEqual(store.sizesForTests(), { quota: 0, concurrency: 0 });
  });

  it('deferUntilSettled holds the slot until work settles, bounded by grace', async () => {
    const store = new InMemorySharedQuotaStore();
    const lease = await store.acquire({ ...cfg, maxRequestsPerWindow: 100, uid: 'u4', ip: 'unknown' });
    let finish: () => void = () => {};
    const work = new Promise<void>((r) => { finish = r; });
    lease.deferUntilSettled(work, 5_000);
    await lease.release(); // caller release is a no-op once deferred
    await assert.rejects(
      store.acquire({ ...cfg, maxRequestsPerWindow: 100, uid: 'u4', ip: 'unknown' }),
      (e: unknown) => e instanceof SharedQuotaLimitError
    );
    finish();
    await sleep(10);
    const next = await store.acquire({ ...cfg, maxRequestsPerWindow: 100, uid: 'u4', ip: 'unknown' });
    next.deferUntilSettled(new Promise<void>(() => {}), 20); // never settles
    await sleep(50);
    const afterGrace = await store.acquire({
      ...cfg, maxRequestsPerWindow: 100, uid: 'u4', ip: 'unknown',
    });
    await afterGrace.release();
  });
});

describe('AI guard wiring for the shared quota store', () => {
  it('acquireAiQuotaLeaseShared adapts the store handle to the QuotaLease contract', async () => {
    resetSharedQuotaStoreForTests();
    const lease = await acquireAiQuotaLeaseShared({ uid: 'u5', ip: 'unknown' }, cfg);
    await assert.rejects(
      acquireAiQuotaLeaseShared({ uid: 'u5', ip: 'unknown' }, cfg),
      (e: unknown) => e instanceof SharedQuotaLimitError && e.status === 429
    );
    lease.release();
    await sleep(10);
    const next = await acquireAiQuotaLeaseShared({ uid: 'u5', ip: 'unknown' }, cfg);
    next.release();
    resetSharedQuotaStoreForTests();
  });

  it('guardErrorToResponse maps shared-store errors to JSON with code/retry-after', async () => {
    const unavailable = guardErrorToResponse(
      new SharedQuotaStoreUnavailableError('not configured')
    );
    assert.equal(unavailable?.status, 503);
    assert.equal((await unavailable?.json())?.code, 'SHARED_QUOTA_STORE_UNAVAILABLE');
    const limited = guardErrorToResponse(new SharedQuotaLimitError('slow down', 7));
    assert.equal(limited?.status, 429);
    assert.equal(limited?.headers.get('Retry-After'), '7');
  });
});

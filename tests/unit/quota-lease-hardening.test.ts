import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AiGuardError,
  acquireAiQuotaLease,
  aiQuotaStoreSizesForTests,
  extractClientIp,
  resetAiQuotaStoresForTests,
  runAiWorkWithTimeout,
} from '../../lib/ai-route-guard.server';

// BUG-002 / BUG-003 bounded in-process hardening. These stores remain
// per-instance: multi-instance quota/lease durability needs a shared store
// and is NOT proven here.
const cfg = { routeKey: 'ql', maxRequestsPerWindow: 100, windowMs: 60_000, maxConcurrentPerUser: 1 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('quota/lease hardening (BUG-002/BUG-003, in-process only)', () => {
  it('trusted-proxy IP uses the proxy-appended entry, not spoofable left entries', () => {
    const req = new Request('https://example.test/', {
      headers: { 'x-forwarded-for': '198.51.100.99, 203.0.113.9' },
    });
    const priorTrust = process.env.CLPA_TRUST_PROXY_HEADERS;
    const priorHops = process.env.CLPA_TRUSTED_PROXY_HOPS;
    process.env.CLPA_TRUST_PROXY_HEADERS = 'true';
    try {
      delete process.env.CLPA_TRUSTED_PROXY_HOPS;
      // Default 1 hop: rightmost entry is what the trusted proxy appended;
      // the client-supplied left entry must not choose its own IP bucket.
      assert.equal(extractClientIp(req), '203.0.113.9');
      process.env.CLPA_TRUSTED_PROXY_HOPS = '2';
      assert.equal(extractClientIp(req), '198.51.100.99');
      // Chain shorter than configured hops fails closed.
      process.env.CLPA_TRUSTED_PROXY_HOPS = '3';
      assert.equal(extractClientIp(req), 'unknown');
      // Non-IP at the trusted position fails closed, no fallback to spoofable entries.
      process.env.CLPA_TRUSTED_PROXY_HOPS = '1';
      const bad = new Request('https://example.test/', {
        headers: { 'x-forwarded-for': '203.0.113.9, not-an-ip' },
      });
      assert.equal(extractClientIp(bad), 'unknown');
    } finally {
      if (priorTrust === undefined) delete process.env.CLPA_TRUST_PROXY_HEADERS;
      else process.env.CLPA_TRUST_PROXY_HEADERS = priorTrust;
      if (priorHops === undefined) delete process.env.CLPA_TRUSTED_PROXY_HOPS;
      else process.env.CLPA_TRUSTED_PROXY_HOPS = priorHops;
    }
  });

  it('stale lease release after TTL expiry does not free a newer lease slot', () => {
    resetAiQuotaStoresForTests();
    const stale = acquireAiQuotaLease({ uid: 'u1', ip: 'unknown' }, cfg, 1_000);
    // Concurrency TTL is 10 minutes; after expiry a fresh lease is admitted.
    const fresh = acquireAiQuotaLease({ uid: 'u1', ip: 'unknown' }, cfg, 1_000 + 11 * 60_000);
    stale.release(); // must not decrement/free the fresh lease
    assert.throws(
      () => acquireAiQuotaLease({ uid: 'u1', ip: 'unknown' }, cfg, 1_000 + 11 * 60_000 + 1),
      (e: unknown) => e instanceof AiGuardError && e.status === 429
    );
    fresh.release();
    const again = acquireAiQuotaLease({ uid: 'u1', ip: 'unknown' }, cfg, 1_000 + 11 * 60_000 + 2);
    again.release();
    resetAiQuotaStoresForTests();
  });

  it('timeout aborts work and holds the lease until work settles', async () => {
    resetAiQuotaStoresForTests();
    const lease = acquireAiQuotaLease({ uid: 'u2', ip: 'unknown' }, cfg);
    let sawAbort = false;
    let finishWork: () => void = () => {};
    const workDone = new Promise<void>((r) => { finishWork = r; });
    await assert.rejects(
      runAiWorkWithTimeout(
        { lease, timeoutMs: 20, label: 'Test tool', leaseGraceMs: 5_000 },
        async (signal) => {
          signal.addEventListener('abort', () => { sawAbort = true; });
          await workDone; // provider ignoring abort for now
          return 'late';
        }
      ),
      (e: unknown) => e instanceof AiGuardError && e.status === 504
    );
    assert.equal(sawAbort, true);
    // Caller finally-block release must not free the slot while work runs.
    lease.release();
    assert.throws(
      () => acquireAiQuotaLease({ uid: 'u2', ip: 'unknown' }, cfg),
      (e: unknown) => e instanceof AiGuardError && e.status === 429
    );
    finishWork();
    await sleep(10);
    const next = acquireAiQuotaLease({ uid: 'u2', ip: 'unknown' }, cfg);
    next.release();
    resetAiQuotaStoresForTests();
  });

  it('lease is force-released after grace if aborted work never settles', async () => {
    resetAiQuotaStoresForTests();
    const lease = acquireAiQuotaLease({ uid: 'u3', ip: 'unknown' }, cfg);
    await assert.rejects(
      runAiWorkWithTimeout(
        { lease, timeoutMs: 10, label: 'Hung tool', leaseGraceMs: 30 },
        () => new Promise<string>(() => {}) // never settles
      ),
      (e: unknown) => e instanceof AiGuardError && e.status === 504
    );
    lease.release();
    assert.equal(aiQuotaStoreSizesForTests().concurrency, 1);
    await sleep(60);
    assert.equal(aiQuotaStoreSizesForTests().concurrency, 0);
    resetAiQuotaStoresForTests();
  });

  it('client disconnect aborts work with 499 and frees lease on settle', async () => {
    resetAiQuotaStoresForTests();
    const lease = acquireAiQuotaLease({ uid: 'u4', ip: 'unknown' }, cfg);
    const client = new AbortController();
    const pending = runAiWorkWithTimeout(
      { lease, timeoutMs: 5_000, label: 'Disconnect tool', clientSignal: client.signal },
      (signal) => new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      })
    );
    client.abort();
    await assert.rejects(pending, (e: unknown) => e instanceof AiGuardError && e.status === 499);
    lease.release();
    await sleep(10);
    assert.equal(aiQuotaStoreSizesForTests().concurrency, 0);
    resetAiQuotaStoresForTests();
  });

  it('successful work returns value and releases the lease', async () => {
    resetAiQuotaStoresForTests();
    const lease = acquireAiQuotaLease({ uid: 'u5', ip: 'unknown' }, cfg);
    const value = await runAiWorkWithTimeout(
      { lease, timeoutMs: 5_000, label: 'Fast tool' },
      async () => 'done'
    );
    assert.equal(value, 'done');
    lease.release();
    await sleep(5);
    assert.equal(aiQuotaStoreSizesForTests().concurrency, 0);
    resetAiQuotaStoresForTests();
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ApiRateLimitError,
  apiRateLimitErrorResponse,
  classifyApiRateLimit,
  enforceApiRateLimit,
  withApiRateLimit,
} from '../../lib/api-rate-limit.server';
import {
  InMemorySharedQuotaStore,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';

const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://clpa.example${path}`, init);

describe('general non-AI API rate-limit guard', () => {
  it('classifies non-AI routes, exempts health, and refuses AI routes', () => {
    assert.equal(classifyApiRateLimit(req('/api/health')).exempt, true);
    assert.equal(classifyApiRateLimit(req('/api/judgment-search/grouped')).policyClass, 'search');
    assert.equal(
      classifyApiRateLimit(req('/api/statutory-comparison', { method: 'POST' })).policyClass,
      'validator'
    );
    assert.equal(
      classifyApiRateLimit(req('/api/billing/checkout', { method: 'POST' })).policyClass,
      'billing'
    );
    assert.equal(
      classifyApiRateLimit(req('/api/billing/webhook', { method: 'POST' })).policyClass,
      'webhook'
    );
    assert.equal(
      classifyApiRateLimit(req('/api/practice/upload', { method: 'POST' })).policyClass,
      'upload'
    );
    assert.throws(
      () => classifyApiRateLimit(req('/api/ai/tutor', { method: 'POST' })),
      (e: unknown) => e instanceof ApiRateLimitError && e.status === 503
    );
    assert.throws(
      () => classifyApiRateLimit(req('/not-api')),
      (e: unknown) => e instanceof ApiRateLimitError && e.status === 503
    );
  });

  it('enforces window and concurrency through the shared-store boundary', async () => {
    const store = new InMemorySharedQuotaStore();
    const request = req('/api/statutory-comparison', { method: 'POST' });
    const options = {
      store,
      env: { NODE_ENV: 'test' },
      uid: 'verified-user-1',
      ip: '198.51.100.10',
      policy: { maxRequestsPerWindow: 2, windowMs: 60_000, maxConcurrentPerUser: 1 },
      nowMs: 1_000,
    };
    const first = await enforceApiRateLimit(request, options);
    assert.ok(first);
    await assert.rejects(
      enforceApiRateLimit(request, { ...options, nowMs: 1_100 }),
      (e: unknown) =>
        e instanceof ApiRateLimitError && e.status === 429 && (e.retryAfterSeconds ?? 0) > 0
    );
    await first.release();
    const second = await enforceApiRateLimit(request, { ...options, nowMs: 1_200 });
    await second?.release();
    await assert.rejects(
      enforceApiRateLimit(request, { ...options, nowMs: 1_300 }),
      (e: unknown) => e instanceof ApiRateLimitError && e.code === 'API_RATE_LIMITED'
    );
    const later = await enforceApiRateLimit(request, { ...options, nowMs: 62_000 });
    await later?.release();
  });

  it('production fails closed without a durable shared adapter, whatever env names', async () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', CLPA_SHARED_QUOTA_STORE: 'memory' },
      { NODE_ENV: 'production', CLPA_SHARED_QUOTA_STORE: 'redis' },
    ]) {
      await assert.rejects(
        enforceApiRateLimit(req('/api/practice-hub'), { env, ip: '198.51.100.11' }),
        (e: unknown) =>
          e instanceof ApiRateLimitError &&
          e.status === 503 &&
          e.code === 'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
    }
    await assert.rejects(
      enforceApiRateLimit(req('/api/practice-hub'), {
        env: { NODE_ENV: 'production' },
        store: new InMemorySharedQuotaStore(),
        ip: '198.51.100.11',
      }),
      (e: unknown) => e instanceof ApiRateLimitError && e.status === 503
    );
  });

  it('accepts an injected durable adapter in production', async () => {
    const inner = new InMemorySharedQuotaStore();
    const durable: SharedQuotaStore = {
      kind: 'durable',
      durable: true,
      acquire: (request) => inner.acquire(request),
      release: (leaseId) => inner.release(leaseId),
    };
    const lease = await enforceApiRateLimit(req('/api/practice-hub'), {
      env: { NODE_ENV: 'production' },
      store: durable,
      ip: '198.51.100.12',
    });
    assert.ok(lease);
    await lease.release();
  });

  it('never trusts caller-supplied identity headers and hashes verified uid/IP identities', async () => {
    const seen: string[] = [];
    const inner = new InMemorySharedQuotaStore();
    const store: SharedQuotaStore = {
      kind: 'in-memory',
      durable: false,
      acquire: async (request) => {
        seen.push(request.uid);
        return inner.acquire(request);
      },
      release: (leaseId) => inner.release(leaseId),
    };
    const spoofed = req('/api/practice-hub', {
      headers: { 'x-user-id': 'victim', 'x-forwarded-for': '203.0.113.99' },
    });
    const anon = await enforceApiRateLimit(spoofed, {
      store,
      env: { NODE_ENV: 'test', CLPA_TRUST_PROXY_HEADERS: 'false' },
    });
    await anon?.release();
    assert.equal(seen[0], 'anon');

    const verified = await enforceApiRateLimit(req('/api/me/entitlements'), {
      store,
      env: { NODE_ENV: 'test' },
      uid: 'sensitive-firebase-uid',
      ip: '198.51.100.13',
    });
    await verified?.release();
    assert.match(seen[1] ?? '', /^u_[A-Za-z0-9_-]{32,}$/);
    assert.equal((seen[1] ?? '').includes('sensitive-firebase-uid'), false);
  });

  it('production public requests without trusted IP or verified uid fail closed', async () => {
    const inner = new InMemorySharedQuotaStore();
    const durable: SharedQuotaStore = {
      kind: 'durable',
      durable: true,
      acquire: (request) => inner.acquire(request),
      release: (leaseId) => inner.release(leaseId),
    };
    await assert.rejects(
      enforceApiRateLimit(req('/api/practice-hub', {
        headers: { 'x-forwarded-for': '203.0.113.5' },
      }), {
        env: { NODE_ENV: 'production', CLPA_TRUST_PROXY_HEADERS: 'false' },
        store: durable,
      }),
      (e: unknown) =>
        e instanceof ApiRateLimitError &&
        e.status === 503 &&
        e.code === 'API_RATE_LIMIT_IDENTITY_UNAVAILABLE'
    );
  });

  it('invalid policy overrides fail closed as configuration errors', async () => {
    for (const policy of [
      { maxRequestsPerWindow: 0 },
      { maxRequestsPerWindow: Number.NaN },
      { windowMs: 10 },
      { maxConcurrentPerUser: 10_000 },
      { concurrencyTtlMs: 10 },
    ]) {
      await assert.rejects(
        enforceApiRateLimit(req('/api/practice-hub'), {
          env: { NODE_ENV: 'test' },
          store: new InMemorySharedQuotaStore(),
          ip: '198.51.100.14',
          policy,
        }),
        (e: unknown) =>
          e instanceof ApiRateLimitError &&
          e.status === 503 &&
          e.code === 'API_RATE_LIMIT_CONFIG_INVALID'
      );
    }
  });

  it('wrapper holds the lease during work, releases after, and maps 429 responses', async () => {
    const store = new InMemorySharedQuotaStore();
    const request = req('/api/judgment-search/grouped');
    const options = {
      store,
      env: { NODE_ENV: 'test' },
      ip: '198.51.100.15',
      policy: { maxRequestsPerWindow: 10, windowMs: 60_000, maxConcurrentPerUser: 1 },
    };
    let releaseWork: () => void = () => {};
    const pending = withApiRateLimit(request, options, async () => {
      await new Promise<void>((resolve) => { releaseWork = resolve; });
      return Response.json({ ok: true });
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const blocked = await withApiRateLimit(request, options, async () =>
      Response.json({ ok: true })
    );
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
    assert.equal(blocked.headers.get('Cache-Control'), 'no-store');
    releaseWork();
    const done = await pending;
    assert.equal(done.status, 200);
    assert.equal(done.headers.get('X-RateLimit-Policy'), 'search');

    const mapped = apiRateLimitErrorResponse(new ApiRateLimitError('slow down', 429, 'API_RATE_LIMITED', 7));
    assert.equal(mapped?.status, 429);
    assert.equal(mapped?.headers.get('Retry-After'), '7');
    assert.equal(apiRateLimitErrorResponse(new Error('other')), null);
  });

  it('representative public non-AI routes are wired before search/body work', () => {
    const grouped = readFileSync('app/api/judgment-search/grouped/route.ts', 'utf8');
    const upload = readFileSync('app/api/practice/upload/route.ts', 'utf8');
    assert.match(grouped, /withApiRateLimit\(request/);
    assert.match(upload, /withApiRateLimit\(req/);
  });
});

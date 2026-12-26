import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AiGuardError,
  acquireAiQuotaLease,
  aiQuotaStoreSizesForTests,
  assertJsonContentType,
  createResearchPollToken,
  extractClientIp,
  resetAiQuotaStoresForTests,
} from '../../lib/ai-route-guard.server';
import { bodyTooLargeResponse, readJsonObject, RequestBodyError } from '../../lib/request-body.server';
import { validateRuntimeEnvironment } from '../../lib/env';
import { ACADEMY_IDENTITY } from '../../lib/env';

const cfg = { routeKey: 'p0', maxRequestsPerWindow: 100, windowMs: 60_000, maxConcurrentPerUser: 5 };
const firebaseCfg = {
  projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
  firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
};

describe('Bob P0 rescue (Monkey implementation, Bob headless produced no output)', () => {
  it('rejects non-JSON bodies with 415 and accepts application/json / +json', async () => {
    const bad = new Request('https://example.test/', {
      method: 'POST', body: '{"ok":true}', headers: { 'content-type': 'text/plain' },
    });
    await assert.rejects(readJsonObject(bad), (e: unknown) =>
      (e as { status?: number }).status === 415);
    assert.throws(() => assertJsonContentType(bad),
      (e: unknown) => e instanceof AiGuardError && e.status === 415);
    const good = new Request('https://example.test/', {
      method: 'POST', body: '{"ok":true}',
      headers: { 'content-type': 'application/vnd.clpa+json; charset=utf-8' },
    });
    assert.deepEqual(await readJsonObject(good), { ok: true });
  });

  it('bodyTooLargeResponse preserves 415 vs 413 (BUG-009 residual)', () => {
    assert.equal(bodyTooLargeResponse(new RequestBodyError('ct', 415))?.status, 415);
    assert.equal(bodyTooLargeResponse(new RequestBodyError('big', 413))?.status, 413);
    assert.equal(bodyTooLargeResponse(new RequestBodyError('bad', 400)), null);
    assert.equal(bodyTooLargeResponse(new Error('x')), null);
  });

  it('ignores spoofable forwarded headers unless trusted proxy is opted in', () => {
    const req = new Request('https://example.test/', {
      headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'x-real-ip': '203.0.113.10' },
    });
    const priorTrust = process.env.CLPA_TRUST_PROXY_HEADERS;
    delete process.env.CLPA_TRUST_PROXY_HEADERS;
    assert.equal(extractClientIp(req), 'unknown');
    process.env.CLPA_TRUST_PROXY_HEADERS = 'true';
    try {
      // Default 1 trusted hop: rightmost (proxy-appended) entry wins; the
      // client-supplied left entry is spoofable and must not pick the bucket.
      assert.equal(extractClientIp(req), '10.0.0.1');
      const spoof = new Request('https://example.test/', {
        headers: { 'x-forwarded-for': 'not-an-ip' },
      });
      assert.equal(extractClientIp(spoof), 'unknown');
    } finally {
      if (priorTrust === undefined) delete process.env.CLPA_TRUST_PROXY_HEADERS;
      else process.env.CLPA_TRUST_PROXY_HEADERS = priorTrust;
    }
  });

  it('bounds quota/concurrency stores and expires stale entries', () => {
    resetAiQuotaStoresForTests();
    for (let i = 0; i < 10_000; i++) {
      const lease = acquireAiQuotaLease({ uid: `u${i}`, ip: 'unknown' }, cfg, 1_000 + i);
      lease.release();
    }
    // At cap with unexpired entries: fail closed, never evict active quota.
    assert.throws(() => acquireAiQuotaLease({ uid: 'overflow', ip: 'unknown' }, cfg, 11_500),
      (e: unknown) => e instanceof AiGuardError && e.status === 429);
    const sizes = aiQuotaStoreSizesForTests();
    assert.ok(sizes.quota <= 10_000, `quota store unbounded: ${sizes.quota}`);
    assert.equal(sizes.concurrency, 0);
    // Expired buckets are swept on later access
    const lease = acquireAiQuotaLease({ uid: 'fresh', ip: 'unknown' }, cfg, 1_000 + 120_000);
    lease.release();
    assert.ok(aiQuotaStoreSizesForTests().quota <= 2);
    resetAiQuotaStoresForTests();
  });

  it('research secret fails closed in production when external AI enabled', () => {
    const prev = { ...process.env };
    (process.env as Record<string,string|undefined>).NODE_ENV = 'production';
    process.env.CLPA_EXTERNAL_AI_ENABLED = 'true';
    delete process.env.RESEARCH_TOKEN_SECRET;
    try {
      assert.throws(() => createResearchPollToken('u1', 'int_1'),
        (e: unknown) => e instanceof AiGuardError && e.status === 503);
      process.env.RESEARCH_TOKEN_SECRET = 'short';
      assert.throws(() => createResearchPollToken('u1', 'int_1'),
        (e: unknown) => e instanceof AiGuardError && e.status === 503);
      process.env.RESEARCH_TOKEN_SECRET = 'x'.repeat(40);
      assert.ok(createResearchPollToken('u1', 'int_1').includes('.'));
    } finally {
      // Object.assign alone leaks keys added during the test (e.g.
      // CLPA_EXTERNAL_AI_ENABLED=true) into later files in this process.
      for (const key of Object.keys(process.env)) {
        if (!(key in prev)) delete process.env[key];
      }
      Object.assign(process.env, prev);
    }
  });

  it('env validation errors only for production external-AI misconfiguration', () => {
    const bad = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true',
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.includes('RESEARCH_TOKEN_SECRET')));
    const preview = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'false',
    });
    assert.equal(preview.ok, true);
  });
});

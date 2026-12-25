import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../../app/api/practice/upload/route';
import {
  ApiRateLimitError,
  classifyApiRateLimit,
  enforceApiRateLimit,
} from '../../lib/api-rate-limit.server';

const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://clpa.example${path}`, init);

describe('practice upload deterministic refusal (infra-upload-refusal)', () => {
  it('exempts only exact POST /api/practice/upload from rate-limit identity/store', async () => {
    const classification = classifyApiRateLimit(
      req('/api/practice/upload', { method: 'POST' })
    );
    assert.equal(classification.policyClass, 'upload');
    assert.equal(classification.exempt, true);

    // Production with neither trusted identity nor a durable store would
    // normally fail closed with 503. The unconditional refusal must win.
    const lease = await enforceApiRateLimit(
      req('/api/practice/upload', { method: 'POST' }),
      { env: { NODE_ENV: 'production', CLPA_TRUST_PROXY_HEADERS: 'false' } }
    );
    assert.equal(lease, null);
  });

  it('does not weaken the guard for other methods, subpaths, or routes', async () => {
    assert.equal(
      classifyApiRateLimit(req('/api/practice/upload', { method: 'GET' })).exempt,
      false
    );
    assert.equal(
      classifyApiRateLimit(req('/api/practice/upload/extra', { method: 'POST' })).exempt,
      false
    );
    assert.equal(
      classifyApiRateLimit(req('/api/practice/uploads', { method: 'POST' })).exempt,
      false
    );

    await assert.rejects(
      enforceApiRateLimit(req('/api/practice/evaluate', { method: 'POST' }), {
        env: { NODE_ENV: 'production', CLPA_TRUST_PROXY_HEADERS: 'false' },
      }),
      (e: unknown) =>
        e instanceof ApiRateLimitError &&
        e.status === 503 &&
        e.code === 'API_RATE_LIMIT_IDENTITY_UNAVAILABLE'
    );
  });

  it('route returns deterministic 403 in production without rate-limit identity', async () => {
    const env = process.env as Record<string, string | undefined>;
    const previousNodeEnv = env.NODE_ENV;
    const previousTrustProxy = env.CLPA_TRUST_PROXY_HEADERS;
    env.NODE_ENV = 'production';
    env.CLPA_TRUST_PROXY_HEADERS = 'false';
    try {
      const response = await POST(
        new NextRequest('https://clpa.example/api/practice/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: 'real-client-fir.pdf' }),
        })
      );
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      const data = (await response.json()) as { allowed: boolean; code: string };
      assert.equal(data.allowed, false);
      assert.equal(data.code, 'REAL_CLIENT_UPLOADS_PROHIBITED');
    } finally {
      if (previousNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = previousNodeEnv;
      if (previousTrustProxy === undefined) delete env.CLPA_TRUST_PROXY_HEADERS;
      else env.CLPA_TRUST_PROXY_HEADERS = previousTrustProxy;
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withVerifiedUidApiRateLimit } from '../../lib/authenticated-api-rate-limit.server';
import {
  InMemorySharedQuotaStore,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';
import { AiGuardError, type VerifiedAiCaller } from '../../lib/ai-route-guard.server';

const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://clpa.example${path}`, init);

const caller = (uid: string): VerifiedAiCaller => ({
  uid,
  email: 'user@example.com',
  emailVerified: true,
  ip: '198.51.100.20',
});

function recordingStore(seen: string[]): SharedQuotaStore {
  const inner = new InMemorySharedQuotaStore();
  return {
    kind: 'in-memory',
    durable: false,
    acquire: async (request) => {
      seen.push(request.uid);
      return inner.acquire(request);
    },
    release: (leaseId) => inner.release(leaseId),
  };
}

describe('verified uid API rate-limit identity', () => {
  it('keys the limiter by hashed verified uid, never caller-supplied uid headers/query', async () => {
    const seen: string[] = [];
    const response = await withVerifiedUidApiRateLimit(
      req('/api/me/entitlements?uid=victim-uid', {
        headers: { authorization: 'Bearer token', 'x-user-id': 'victim-uid' },
      }),
      { store: recordingStore(seen), env: { NODE_ENV: 'test' } },
      async (verified) => {
        assert.equal(verified?.uid, 'real-verified-uid');
        return Response.json({ ok: true });
      },
      { verifyCaller: async () => caller('real-verified-uid') }
    );
    assert.equal(response.status, 200);
    assert.match(seen[0] ?? '', /^u_[A-Za-z0-9_-]{32,}$/);
    assert.equal((seen[0] ?? '').includes('real-verified-uid'), false);
    assert.equal((seen[0] ?? '').includes('victim-uid'), false);
  });

  it('separates buckets per verified uid on the same IP and limits repeats', async () => {
    const store = new InMemorySharedQuotaStore();
    const options = {
      store,
      env: { NODE_ENV: 'test' },
      ip: '198.51.100.21',
      policy: { maxRequestsPerWindow: 1, windowMs: 60_000, maxConcurrentPerUser: 5 },
    };
    const run = (uid: string) =>
      withVerifiedUidApiRateLimit(
        req('/api/me/entitlements', { headers: { authorization: 'Bearer token' } }),
        options,
        async () => Response.json({ ok: true }),
        { verifyCaller: async () => caller(uid) }
      );
    assert.equal((await run('uid-a')).status, 200);
    assert.equal((await run('uid-b')).status, 200);
    assert.equal((await run('uid-a')).status, 429);
  });

  it('required mode rejects unverified callers before handler or limiter bucket', async () => {
    const seen: string[] = [];
    let handled = false;
    const response = await withVerifiedUidApiRateLimit(
      req('/api/owner-plan'),
      { store: recordingStore(seen), env: { NODE_ENV: 'test' } },
      async () => {
        handled = true;
        return Response.json({ ok: true });
      },
      {
        verifyCaller: async () => {
          throw new AiGuardError('Sign in required.', 401);
        },
      }
    );
    assert.equal(response.status, 401);
    assert.equal(handled, false);
    assert.deepEqual(seen, []);
  });

  it('optional mode preserves anonymous handling but rejects a presented invalid token', async () => {
    const seen: string[] = [];
    const anon = await withVerifiedUidApiRateLimit(
      req('/api/billing/checkout', { method: 'POST' }),
      { store: recordingStore(seen), env: { NODE_ENV: 'test' }, ip: '198.51.100.22' },
      async (verified) => Response.json({ uid: verified?.uid ?? null }),
      { mode: 'optional', verifyCaller: async () => caller('should-not-run') }
    );
    assert.equal(anon.status, 200);
    assert.deepEqual(await anon.json(), { uid: null });
    assert.match(seen[0] ?? '', /^ip_/);

    let handled = false;
    const invalid = await withVerifiedUidApiRateLimit(
      req('/api/billing/checkout', {
        method: 'POST',
        headers: { authorization: 'Bearer forged' },
      }),
      { store: recordingStore(seen), env: { NODE_ENV: 'test' }, ip: '198.51.100.22' },
      async () => {
        handled = true;
        return Response.json({ ok: true });
      },
      {
        mode: 'optional',
        verifyCaller: async () => {
          throw new AiGuardError('Invalid token.', 401);
        },
      }
    );
    assert.equal(invalid.status, 401);
    assert.equal(handled, false);
  });

  it('authenticated non-AI routes wire verified uid into the limiter', () => {
    for (const path of [
      'app/api/billing/checkout/route.ts',
      'app/api/daily-judgments/intake/route.ts',
      'app/api/me/entitlements/route.ts',
      'app/api/owner-plan/route.ts',
    ]) {
      const source = readFileSync(path, 'utf8');
      assert.match(source, /withVerifiedUidApiRateLimit/, path);
      assert.doesNotMatch(source, /withApiRateLimit\(req(?:uest)?, \{\}/, path);
    }
    const checkout = readFileSync('app/api/billing/checkout/route.ts', 'utf8');
    assert.match(checkout, /mode: 'optional'/);
    assert.match(checkout, /uid !== caller\.uid/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySessionRevocationCasBackend,
  sessionRevocationGlobalKey,
  sessionRevocationUidKey,
  type SessionRevocationCasBackend,
} from '../../lib/session-revocation-persistence.server';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
  SessionRevokedError,
  type SessionRevocationStore,
} from '../../lib/session-revocation.server';
import {
  SESSION_REVOCATION_SERVICE_POLICY,
  createSessionRevocationService,
} from '../../lib/session-revocation-service.server';

// Interface-only service tests over synthetic fixtures. No live
// Firebase, credential, rules deployment or route wiring exists;
// Gate 0 remains open, Level A remains 0, payments/external AI
// remain OFF, rules remain undeployed.

const NOW = 1_800_000_000;
const UID = 'uid-secret-42';
const caller = (authTimeSeconds: number, issuedAtSeconds = authTimeSeconds) => ({
  uid: UID,
  authTimeSeconds,
  issuedAtSeconds,
});

function durable(
  inner = new InMemorySessionRevocationCasBackend(),
): SessionRevocationCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

const svc = (backend = new InMemorySessionRevocationCasBackend()) =>
  createSessionRevocationService({ backend, nowSeconds: NOW });

describe('session revocation service construction', () => {
  it('requires an injected backend or store; no live/env/preview fallback', () => {
    assert.throws(() => createSessionRevocationService(), SessionRevocationUnavailableError);
    assert.throws(() => createSessionRevocationService({}), SessionRevocationUnavailableError);
    assert.throws(
      () => createSessionRevocationService({ backend: {} as never }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        createSessionRevocationService({
          store: { kind: 'in-memory', durable: false } as never,
        }),
      SessionRevocationUnavailableError,
    );
  });

  it('refuses ambiguous backend+store and CAS tuning without a backend', () => {
    const backend = new InMemorySessionRevocationCasBackend();
    const store = new InMemorySessionRevocationStore();
    assert.throws(
      () => createSessionRevocationService({ backend, store }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () => createSessionRevocationService({ store, maxAttempts: 2 }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () => createSessionRevocationService({ maxAttempts: 2 }),
      SessionRevocationUnavailableError,
    );
  });

  it('refuses kind/durable mismatch, requireDurable and production on volatile state', () => {
    const inner = new InMemorySessionRevocationStore();
    const mismatched: SessionRevocationStore = {
      kind: 'durable',
      durable: false,
      getRevokedBeforeSeconds: (u) => inner.getRevokedBeforeSeconds(u),
      revokeSessionsIssuedBefore: (u, t) => inner.revokeSessionsIssuedBefore(u, t),
    };
    assert.throws(
      () => createSessionRevocationService({ store: mismatched }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        createSessionRevocationService({
          backend: new InMemorySessionRevocationCasBackend(),
          requireDurable: true,
        }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        createSessionRevocationService({
          backend: new InMemorySessionRevocationCasBackend(),
          env: { NODE_ENV: 'production' },
        }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        createSessionRevocationService({ store: inner, env: { NODE_ENV: 'production' } }),
      SessionRevocationUnavailableError,
    );
    const ok = createSessionRevocationService({
      backend: durable(),
      requireDurable: true,
      env: { NODE_ENV: 'production' },
      nowSeconds: NOW,
    });
    assert.equal(ok.kind, 'durable');
    assert.equal(ok.durable, true);
  });

  it('refuses invalid service policy (clock skew / max auth age / clock)', () => {
    const backend = () => new InMemorySessionRevocationCasBackend();
    assert.throws(
      () => createSessionRevocationService({ backend: backend(), clockSkewSeconds: 301 }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () => createSessionRevocationService({ backend: backend(), clockSkewSeconds: -1 }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        createSessionRevocationService({
          backend: backend(),
          maxAuthAgeSecondsByRole: { owner: 0 },
        }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () => createSessionRevocationService({ backend: backend(), nowSeconds: 0 }),
      SessionRevocationUnavailableError,
    );
  });

  it('exposes a frozen preview policy and no delete/reset/register path', () => {
    const service = svc();
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
    assert.equal(SESSION_REVOCATION_SERVICE_POLICY.ownerApproved, false);
    assert.equal(SESSION_REVOCATION_SERVICE_POLICY.liveBackendWired, false);
    assert.equal(SESSION_REVOCATION_SERVICE_POLICY.routeWired, false);
    assert.equal(SESSION_REVOCATION_SERVICE_POLICY.deletionEnabled, false);
    assert.ok(Object.isFrozen(SESSION_REVOCATION_SERVICE_POLICY));
    for (const name of ['delete', 'remove', 'clear', 'reset', 'register', 'unrevoke']) {
      assert.equal(name in service, false, name);
    }
  });
});

describe('session revocation service checks', () => {
  it('passes a fresh session with checked:true and frozen, uid-free output', async () => {
    const service = svc();
    const result = await service.check(caller(NOW - 60), { role: 'owner' });
    assert.deepEqual(result, {
      ok: true,
      checked: true,
      role: 'owner',
      maxAuthAgeSeconds: 900,
    });
    assert.ok(Object.isFrozen(result));
    assert.ok(!JSON.stringify(result).includes(UID));
    assert.deepEqual(await service.getWatermark(UID), { revokedBeforeSeconds: null });
  });

  it('revoked watermark denies old auth_time even with a refreshed iat', async () => {
    const service = svc();
    await service.revokeSessionsIssuedBefore(UID, NOW - 300);
    await assert.rejects(
      () => service.check(caller(NOW - 600, NOW - 10), { role: 'user' }),
      (e: unknown) =>
        e instanceof SessionRevokedError && e.reasons.includes('session-revoked'),
    );
    // Re-authentication after the watermark passes.
    const ok = await service.check(caller(NOW - 60), { role: 'user' });
    assert.equal(ok.ok, true);
  });

  it('stale owner auth and malformed caller fail closed', async () => {
    const service = svc();
    await assert.rejects(
      () => service.check(caller(NOW - 901), { role: 'owner' }),
      (e: unknown) => e instanceof SessionRevokedError && e.reasons.includes('auth-stale'),
    );
    await assert.rejects(
      () => service.check({ uid: UID }, { role: 'user' }),
      SessionRevokedError,
    );
    await assert.rejects(
      () => service.check(caller(NOW - 60), { role: 'root' as never }),
      SessionRevocationUnavailableError,
    );
  });

  it('global watermark applies to every uid; effective is max(global, per-uid)', async () => {
    const service = svc();
    await service.revokeAllUsersSessionsIssuedBefore(NOW - 300);
    assert.deepEqual(await service.getWatermark(UID), {
      revokedBeforeSeconds: NOW - 300,
    });
    await assert.rejects(
      () => service.check(caller(NOW - 600), { role: 'user' }),
      SessionRevokedError,
    );
    const raised = await service.revokeSessionsIssuedBefore(UID, NOW - 100);
    assert.equal(raised.revokedBeforeSeconds, NOW - 100);
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
    // A lower global revoke never lowers the per-uid effective watermark.
    await service.revokeAllUsersSessionsIssuedBefore(NOW - 200);
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
  });

  it('revokeAllSessions kills tokens from the current second too', async () => {
    const service = svc();
    const result = await service.revokeAllSessions(UID);
    assert.equal(result.revokedBeforeSeconds, NOW + 1);
    await assert.rejects(
      () => service.check(caller(NOW), { role: 'user' }),
      SessionRevokedError,
    );
    const global = await svc().revokeAllUsersSessions();
    assert.equal(global.scope, 'global');
    assert.equal(global.revokedBeforeSeconds, NOW + 1);
  });

  it('watermarks are monotonic: lower revoke is a no-op returning the higher value', async () => {
    const service = svc();
    await service.revokeSessionsIssuedBefore(UID, NOW - 100);
    const again = await service.revokeSessionsIssuedBefore(UID, NOW - 500);
    assert.equal(again.revokedBeforeSeconds, NOW - 100);
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
  });

  it('concurrent revokes settle on the maximum watermark', async () => {
    const service = svc();
    await Promise.all(
      [NOW - 500, NOW - 100, NOW - 300, NOW - 200].map((t) =>
        service.revokeSessionsIssuedBefore(UID, t),
      ),
    );
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
  });

  it('persisted watermark survives a fresh service over the same backend', async () => {
    const backend = new InMemorySessionRevocationCasBackend();
    await svc(backend).revokeSessionsIssuedBefore(UID, NOW - 100);
    const restarted = svc(backend);
    assert.equal((await restarted.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
    await assert.rejects(
      () => restarted.check(caller(NOW - 600), { role: 'user' }),
      SessionRevokedError,
    );
  });

  it('refuses invalid uid / timestamp and far-future watermarks without echoing the uid', async () => {
    const service = svc();
    await assert.rejects(
      () => service.revokeSessionsIssuedBefore('', NOW),
      SessionRevocationUnavailableError,
    );
    await assert.rejects(
      () => service.revokeSessionsIssuedBefore(UID, 0),
      SessionRevocationUnavailableError,
    );
    await assert.rejects(
      () => service.revokeSessionsIssuedBefore(UID, NOW * 1000),
      (e: unknown) =>
        e instanceof SessionRevocationUnavailableError && !e.message.includes(UID),
    );
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, null);
  });
});

describe('session revocation service fail-closed behaviour', () => {
  it('corrupt stored record denies check and revoke (never silently allows)', async () => {
    const backend = new InMemorySessionRevocationCasBackend();
    backend.seedRawForTests(sessionRevocationUidKey(UID), { schemaVersion: 1, bogus: true });
    const service = svc(backend);
    await assert.rejects(
      () => service.check(caller(NOW - 60), { role: 'user' }),
      SessionRevocationUnavailableError,
    );
    await assert.rejects(
      () => service.revokeSessionsIssuedBefore(UID, NOW - 10),
      SessionRevocationUnavailableError,
    );

    const globalBackend = new InMemorySessionRevocationCasBackend();
    globalBackend.seedRawForTests(sessionRevocationGlobalKey(), 'corrupt');
    await assert.rejects(
      () => svc(globalBackend).check(caller(NOW - 60), { role: 'user' }),
      SessionRevocationUnavailableError,
    );
  });

  it('backend read/write failure and CAS contention throw 503, not a pass', async () => {
    const down: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: async () => {
        throw new Error('backend down with secret detail');
      },
      compareAndSwap: async () => {
        throw new Error('backend down');
      },
    };
    const service = createSessionRevocationService({ backend: down, nowSeconds: NOW });
    await assert.rejects(
      () => service.check(caller(NOW - 60), { role: 'user' }),
      (e: unknown) =>
        e instanceof SessionRevocationUnavailableError &&
        !e.message.includes('secret detail'),
    );

    const inner = new InMemorySessionRevocationCasBackend();
    const contended: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    const contendedService = createSessionRevocationService({
      backend: contended,
      nowSeconds: NOW,
      maxAttempts: 2,
    });
    await assert.rejects(
      () => contendedService.revokeSessionsIssuedBefore(UID, NOW - 10),
      SessionRevocationUnavailableError,
    );
    assert.equal(await inner.read(sessionRevocationUidKey(UID)), null);
  });

  it('malformed watermark from an injected store fails closed', async () => {
    for (const bad of ['123', Number.NaN, -5, 1.5, undefined, NOW + 100_000]) {
      const store: SessionRevocationStore = {
        kind: 'in-memory',
        durable: false,
        getRevokedBeforeSeconds: async () => bad as never,
        revokeSessionsIssuedBefore: async () => NOW,
      };
      const service = createSessionRevocationService({ store, nowSeconds: NOW });
      await assert.rejects(
        () => service.check(caller(NOW - 60), { role: 'user' }),
        SessionRevocationUnavailableError,
        String(bad),
      );
    }
  });

  it('a fabricating store that claims a revoke without writing fails closed', async () => {
    const store: SessionRevocationStore = {
      kind: 'in-memory',
      durable: false,
      getRevokedBeforeSeconds: async () => null,
      revokeSessionsIssuedBefore: async (_u, t) => t,
    };
    const service = createSessionRevocationService({ store, nowSeconds: NOW });
    await assert.rejects(
      () => service.revokeSessionsIssuedBefore(UID, NOW - 10),
      SessionRevocationUnavailableError,
    );
  });

  it('watermark regression observed by one service instance fails closed', async () => {
    let watermark: number | null = NOW - 100;
    const store: SessionRevocationStore = {
      kind: 'in-memory',
      durable: false,
      getRevokedBeforeSeconds: async () => watermark,
      revokeSessionsIssuedBefore: async (_u, t) => {
        watermark = Math.max(watermark ?? 0, t);
        return watermark;
      },
    };
    const service = createSessionRevocationService({ store, nowSeconds: NOW });
    assert.equal((await service.getWatermark(UID)).revokedBeforeSeconds, NOW - 100);
    watermark = NOW - 500; // rollback / tamper
    await assert.rejects(
      () => service.check(caller(NOW - 60), { role: 'user' }),
      SessionRevocationUnavailableError,
    );
  });

  it('global revocation on a plain per-uid store is refused, not faked', async () => {
    const service = createSessionRevocationService({
      store: new InMemorySessionRevocationStore(),
      nowSeconds: NOW,
    });
    await assert.rejects(
      () => service.revokeAllUsersSessionsIssuedBefore(NOW - 10),
      SessionRevocationUnavailableError,
    );
    // Per-uid path still works through the plain store.
    await service.revokeSessionsIssuedBefore(UID, NOW - 100);
    await assert.rejects(
      () => service.check(caller(NOW - 600), { role: 'user' }),
      SessionRevokedError,
    );
  });

  it('owner revocation checker denies on revocation and on backend failure', async () => {
    const service = svc();
    const checker = service.makeOwnerRevocationChecker();
    assert.deepEqual(await checker({ ...caller(NOW - 60), email: 'owner@example.com', emailVerified: true }), {
      revoked: false,
      checkedAtSeconds: NOW,
    });
    await service.revokeSessionsIssuedBefore(UID, NOW - 30);
    assert.equal((await checker({ ...caller(NOW - 60), email: 'owner@example.com', emailVerified: true })).revoked, true);

    const down = createSessionRevocationService({
      backend: {
        kind: 'in-memory',
        durable: false,
        read: async () => {
          throw new Error('down');
        },
        compareAndSwap: async () => false,
      },
      nowSeconds: NOW,
    });
    assert.equal((await down.makeOwnerRevocationChecker()({ ...caller(NOW - 60), email: 'owner@example.com', emailVerified: true })).revoked, true);
  });
});

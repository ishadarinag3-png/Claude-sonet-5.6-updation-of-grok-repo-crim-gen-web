import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInMemoryAuditLogStore,
  type AuditLogStore,
} from '../../lib/audit-log.server';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
  checkSessionRevocation,
  getSessionRevocationStore,
  makeOwnerRevocationChecker,
  registerSessionRevocationStore,
  resetSessionRevocationStoreForTests,
  sessionPolicyFromEnv,
  type SessionRevocationStore,
} from '../../lib/session-revocation.server';
import {
  CasSessionRevocationStore,
  InMemorySessionRevocationCasBackend,
  registerCasSessionRevocationStore,
  type SessionRevocationCasBackend,
} from '../../lib/session-revocation-persistence.server';
import { createSessionRevocationService } from '../../lib/session-revocation-service.server';
import {
  assertSessionRevocationWiring,
  createSessionRevocationStoreFromService,
  registerSessionRevocationBackend,
  registerSessionRevocationService,
  unregisterSessionRevocationService,
} from '../../lib/session-revocation-wire.server';
import {
  RevocationIssuanceUnavailableError,
  issueSessionRevocation,
  type RevocationIssuanceStore,
} from '../../lib/session-revocation-issuance.server';
import { registerOwnerRevocationChecker } from '../../lib/owner-identity.server';

// Direct-path residuals of 9509931/9d39f4b: the service layer resolves
// NODE_ENV against process.env, but the persistence / wire / issuance /
// core entry points below still read a raw env object (env:{} bypass),
// an optional production flag (omission bypass), or a truthiness
// durable declaration (bogus kind/durable bypass) when called
// directly. Production must fail closed on every path; non-production
// and durable behaviour is unchanged. No fallback is minted, Gate 0
// stays open, Level A stays 0, payments/external AI stay OFF.

const NOW = 1_800_000_000;
const fresh = { uid: 'user-1', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 120 };

function withProcessEnv(
  vars: Record<string, string | undefined>,
  fn: () => void | Promise<void>,
): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const prior = new Map(Object.keys(vars).map((k) => [k, env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [k, v] of prior) {
        if (v === undefined) delete env[k];
        else env[k] = v;
      }
    });
}

const withProcessProduction = (fn: () => void | Promise<void>) =>
  withProcessEnv({ NODE_ENV: 'production' }, fn);

function durableBackend(
  inner = new InMemorySessionRevocationCasBackend(),
): SessionRevocationCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function durableStore(): SessionRevocationStore {
  const inner = new InMemorySessionRevocationStore();
  return {
    kind: 'durable',
    durable: true,
    getRevokedBeforeSeconds: (u) => inner.getRevokedBeforeSeconds(u),
    revokeSessionsIssuedBefore: (u, t) => inner.revokeSessionsIssuedBefore(u, t),
  };
}

function durableAudit(): AuditLogStore {
  const inner = createInMemoryAuditLogStore();
  return {
    kind: 'durable',
    durable: true,
    append: (i) => inner.append(i),
    list: () => inner.list(),
    headHash: () => inner.headHash(),
  };
}

function assertUnavailable(fn: () => unknown): void {
  assert.throws(fn, SessionRevocationUnavailableError);
}

afterEach(() => {
  unregisterSessionRevocationService();
  resetSessionRevocationStoreForTests();
  registerOwnerRevocationChecker(undefined);
});

describe('persistence direct path durable fail-closed', () => {
  it('Cas store refuses in-memory backend when process env is production and env omits NODE_ENV', async () => {
    await withProcessProduction(() => {
      assertUnavailable(
        () =>
          new CasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
            env: {},
            nowSeconds: NOW,
          }),
      );
      assertUnavailable(() =>
        registerCasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
          env: {},
          nowSeconds: NOW,
        }),
      );
      assert.equal(getSessionRevocationStore(), undefined);
      const durable = new CasSessionRevocationStore(durableBackend(), {
        env: {},
        nowSeconds: NOW,
      });
      assert.equal(durable.durable, true);
    });
    const memory = new CasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
      env: { NODE_ENV: 'test' },
      nowSeconds: NOW,
    });
    assert.equal(memory.durable, false);
  });

  it('Cas store refuses malformed env and bogus kind/durable backend declarations', () => {
    for (const env of ['production', 42, null, [], { NODE_ENV: 42 }, { NODE_ENV: null }]) {
      assertUnavailable(
        () =>
          new CasSessionRevocationStore(durableBackend(), {
            env: env as never,
            nowSeconds: NOW,
          }),
      );
    }
    const inner = new InMemorySessionRevocationCasBackend();
    for (const declaration of [
      { kind: 'volatile', durable: false },
      { kind: 'volatile', durable: true },
      { kind: 'in-memory', durable: 0 },
      { kind: 'in-memory', durable: 'no' },
      { kind: 'durable', durable: 'yes' },
      { kind: 'durable', durable: false },
      { kind: 'in-memory', durable: true },
    ]) {
      const backend = {
        ...declaration,
        read: (k: string) => inner.read(k),
        compareAndSwap: (k: string, e: number | null, n: never) =>
          inner.compareAndSwap(k, e, n),
      } as unknown as SessionRevocationCasBackend;
      assertUnavailable(
        () => new CasSessionRevocationStore(backend, { env: { NODE_ENV: 'test' } }),
      );
    }
  });
});

describe('wire direct path durable fail-closed', () => {
  const memoryService = () =>
    createSessionRevocationService({
      backend: new InMemorySessionRevocationCasBackend(),
      env: { NODE_ENV: 'test' },
      nowSeconds: NOW,
    });

  it('register service/backend refuse non-durable when process env is production and env omits NODE_ENV', async () => {
    const service = memoryService();
    await withProcessProduction(() => {
      assertUnavailable(() => registerSessionRevocationService(service, { env: {} }));
      assertUnavailable(() => registerSessionRevocationService(service));
      assertUnavailable(() =>
        registerSessionRevocationBackend(new InMemorySessionRevocationCasBackend(), {
          env: {},
          nowSeconds: NOW,
        }),
      );
      assertUnavailable(() => createSessionRevocationStoreFromService(service));
      assert.equal(getSessionRevocationStore(), undefined);
    });
    // Non-production registration is unchanged.
    const registration = registerSessionRevocationService(service, {
      env: { NODE_ENV: 'test' },
    });
    assert.equal(registration.store.durable, false);
  });

  it('register service refuses malformed env / non-boolean flags', () => {
    const service = memoryService();
    for (const options of [
      { env: 'production' },
      { env: null },
      { env: { NODE_ENV: 42 } },
      { env: { NODE_ENV: 'test' }, requireDurable: 'yes' },
      { env: { NODE_ENV: 'test' }, requireDurable: 1 },
      { env: { NODE_ENV: 'test' }, registerOwnerChecker: 'no' },
    ]) {
      assertUnavailable(() =>
        registerSessionRevocationService(service, options as never),
      );
      assert.equal(getSessionRevocationStore(), undefined);
    }
  });

  it('assert wiring resolves NODE_ENV and required flag against process env', async () => {
    registerSessionRevocationService(memoryService(), { env: { NODE_ENV: 'test' } });
    await withProcessProduction(() => {
      // env omits NODE_ENV: process production still applies.
      assertUnavailable(() =>
        assertSessionRevocationWiring({ CLPA_REQUIRE_SESSION_REVOCATION: 'true' }),
      );
    });
    await withProcessEnv(
      { NODE_ENV: 'production', CLPA_REQUIRE_SESSION_REVOCATION: 'true' },
      () => {
        // env:{} must not hide either declaration.
        assertUnavailable(() => assertSessionRevocationWiring({}));
      },
    );
    for (const env of ['production', 42, null, [], { NODE_ENV: 42 }]) {
      assertUnavailable(() => assertSessionRevocationWiring(env as never));
    }
    // Explicit non-production declaration still reports the wiring.
    const wiring = assertSessionRevocationWiring({
      NODE_ENV: 'test',
      CLPA_REQUIRE_SESSION_REVOCATION: 'true',
    });
    assert.deepEqual(
      { required: wiring.required, wired: wiring.wired, durable: wiring.durable },
      { required: true, wired: true, durable: false },
    );
  });
});

describe('core direct path durable fail-closed', () => {
  it('raw registration refuses non-durable store in production and bogus stores anywhere', async () => {
    await withProcessProduction(() => {
      assertUnavailable(() =>
        registerSessionRevocationStore(new InMemorySessionRevocationStore()),
      );
      assert.equal(getSessionRevocationStore(), undefined);
      const durable = durableStore();
      registerSessionRevocationStore(durable);
      assert.equal(getSessionRevocationStore(), durable);
    });
    resetSessionRevocationStoreForTests();
    const inner = new InMemorySessionRevocationStore();
    for (const declaration of [
      { kind: 'volatile', durable: true },
      { kind: 'durable', durable: 'yes' },
      { kind: 'in-memory', durable: 0 },
      { kind: 'durable', durable: false },
    ]) {
      const bogus = {
        ...declaration,
        getRevokedBeforeSeconds: (u: string) => inner.getRevokedBeforeSeconds(u),
        revokeSessionsIssuedBefore: (u: string, t: number) =>
          inner.revokeSessionsIssuedBefore(u, t),
      } as unknown as SessionRevocationStore;
      assertUnavailable(() => registerSessionRevocationStore(bogus));
    }
    assertUnavailable(() =>
      registerSessionRevocationStore({ kind: 'durable', durable: true } as never),
    );
    assert.equal(getSessionRevocationStore(), undefined);
  });

  it('check resolves production against process env when the flag is omitted', async () => {
    await withProcessProduction(async () => {
      await assert.rejects(
        () =>
          checkSessionRevocation(fresh, {
            role: 'user',
            nowSeconds: NOW,
            required: true,
            store: new InMemorySessionRevocationStore(),
          }),
        SessionRevocationUnavailableError,
      );
      const ok = await checkSessionRevocation(fresh, {
        role: 'user',
        nowSeconds: NOW,
        required: true,
        store: durableStore(),
      });
      assert.equal(ok.checked, true);
      // Owner checker denies on a non-durable store in production.
      const checker = makeOwnerRevocationChecker(new InMemorySessionRevocationStore(), {
        nowSeconds: NOW,
      });
      const verdict = await checker({
        ...fresh,
        uid: 'owner-1',
        email: 'owner@example.test',
        emailVerified: true,
      });
      assert.equal(verdict.revoked, true);
    });
  });

  it('check refuses non-boolean flags, explicit null store and bogus declarations', async () => {
    for (const options of [
      { required: 'yes', store: durableStore() },
      { required: true, production: 'yes', store: durableStore() },
      { required: true, production: 1, store: new InMemorySessionRevocationStore() },
      { required: true, store: null },
    ]) {
      await assert.rejects(
        () =>
          checkSessionRevocation(fresh, {
            role: 'user',
            nowSeconds: NOW,
            ...(options as Record<string, unknown>),
          }),
        SessionRevocationUnavailableError,
      );
    }
    const inner = new InMemorySessionRevocationStore();
    const bogus = {
      kind: 'durable',
      durable: 'yes',
      getRevokedBeforeSeconds: (u: string) => inner.getRevokedBeforeSeconds(u),
      revokeSessionsIssuedBefore: (u: string, t: number) =>
        inner.revokeSessionsIssuedBefore(u, t),
    } as unknown as SessionRevocationStore;
    await assert.rejects(
      () =>
        checkSessionRevocation(fresh, {
          role: 'user',
          nowSeconds: NOW,
          required: true,
          production: true,
          store: bogus,
        }),
      SessionRevocationUnavailableError,
    );
  });

  it('sessionPolicyFromEnv refuses malformed env; in-memory capacity must be bounded', () => {
    for (const env of [
      'production',
      42,
      null,
      [],
      { CLPA_REQUIRE_SESSION_REVOCATION: true },
      { CLPA_SESSION_CLOCK_SKEW_SECONDS: 30 },
    ]) {
      assertUnavailable(() => sessionPolicyFromEnv(env as never));
    }
    assert.equal(sessionPolicyFromEnv({}).required, false);
    for (const maxEntries of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY]) {
      assertUnavailable(() => new InMemorySessionRevocationStore({ maxEntries }));
    }
  });
});

describe('issuance direct path durable fail-closed', () => {
  const request = () => ({
    actorUid: 'actor-owner-uid-456',
    scope: 'uid' as const,
    targetUid: 'target-user-uid-123',
    revokedBeforeSeconds: NOW,
    reasonCode: 'compromised-credential' as const,
    idempotencyKey: 'incident-direct-0001',
    nowSeconds: NOW,
    verifyActor: async () => ({ authorised: true, role: 'owner' }),
  });

  it('omitted production flag still requires durable stores in production process env', async () => {
    const store = new InMemorySessionRevocationStore() as RevocationIssuanceStore;
    const audit = createInMemoryAuditLogStore();
    await withProcessProduction(async () => {
      await assert.rejects(
        () => issueSessionRevocation(request(), { store, auditStore: audit }),
        RevocationIssuanceUnavailableError,
      );
      assert.equal(await store.getRevokedBeforeSeconds('target-user-uid-123'), null);
      assert.equal((await audit.list()).length, 0);
      // Durable pair issues normally with the flag omitted.
      const result = await issueSessionRevocation(request(), {
        store: durableStore() as RevocationIssuanceStore,
        auditStore: durableAudit(),
      });
      assert.equal(result.issuedCount, 1);
    });
  });

  it('refuses non-boolean production and bogus kind/durable declarations', async () => {
    await assert.rejects(
      () =>
        issueSessionRevocation(request(), {
          store: durableStore() as RevocationIssuanceStore,
          auditStore: durableAudit(),
          production: 'yes' as never,
        }),
      RevocationIssuanceUnavailableError,
    );
    const inner = new InMemorySessionRevocationStore();
    const bogusStore = {
      kind: 'volatile',
      durable: true,
      getRevokedBeforeSeconds: (u: string) => inner.getRevokedBeforeSeconds(u),
      revokeSessionsIssuedBefore: (u: string, t: number) =>
        inner.revokeSessionsIssuedBefore(u, t),
    } as unknown as RevocationIssuanceStore;
    await assert.rejects(
      () =>
        issueSessionRevocation(request(), {
          store: bogusStore,
          auditStore: durableAudit(),
          production: true,
        }),
      RevocationIssuanceUnavailableError,
    );
    const auditInner = createInMemoryAuditLogStore();
    const bogusAudit = {
      kind: 'durable',
      durable: 'yes',
      append: (i: never) => auditInner.append(i),
      list: () => auditInner.list(),
      headHash: () => auditInner.headHash(),
    } as unknown as AuditLogStore;
    await assert.rejects(
      () =>
        issueSessionRevocation(request(), {
          store: durableStore() as RevocationIssuanceStore,
          auditStore: bogusAudit,
          production: true,
        }),
      RevocationIssuanceUnavailableError,
    );
    assert.equal(await inner.getRevokedBeforeSeconds('target-user-uid-123'), null);
  });
});

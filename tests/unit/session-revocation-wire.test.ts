import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
  SessionRevokedError,
  checkSessionRevocation,
  getSessionRevocationStore,
  registerSessionRevocationStore,
  resetSessionRevocationStoreForTests,
} from '../../lib/session-revocation.server';
import {
  InMemorySessionRevocationCasBackend,
  type SessionRevocationCasBackend,
} from '../../lib/session-revocation-persistence.server';
import { createSessionRevocationService } from '../../lib/session-revocation-service.server';
import {
  SESSION_REVOCATION_WIRE_POLICY,
  assertSessionRevocationWiring,
  createSessionRevocationStoreFromService,
  getRegisteredSessionRevocationService,
  registerSessionRevocationBackend,
  registerSessionRevocationService,
  unregisterSessionRevocationService,
} from '../../lib/session-revocation-wire.server';
import {
  getOwnerRevocationChecker,
  registerOwnerRevocationChecker,
} from '../../lib/owner-identity.server';
import { resolveEntitlementForCaller } from '../../lib/commercial/entitlements.server';
import type { RevocationIssuanceStore } from '../../lib/session-revocation-issuance.server';

// Composition-seam tests over synthetic fixtures. Registration is an
// explicit injected-backend call only: no live Firebase, credential,
// rules deployment, auto-registration or preview-default change.
// Gate 0 remains open, Level A remains 0, payments/external AI OFF.

const NOW = 1_800_000_000;
const fresh = { uid: 'user-1', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 120 };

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

const memoryService = () =>
  createSessionRevocationService({
    backend: new InMemorySessionRevocationCasBackend(),
    nowSeconds: NOW,
  });

afterEach(() => {
  unregisterSessionRevocationService();
  resetSessionRevocationStoreForTests();
  registerOwnerRevocationChecker(undefined);
});

describe('session revocation service -> store adapter', () => {
  it('delegates kind/durable and per-uid + global watermarks through the service', async () => {
    const service = createSessionRevocationService({
      backend: durableBackend(),
      nowSeconds: NOW,
    });
    const store = createSessionRevocationStoreFromService(service);
    // Compile-time proof the adapter satisfies the issuance seam too.
    const issuanceStore: RevocationIssuanceStore = store;
    assert.equal(issuanceStore, store);
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    assert.ok(Object.isFrozen(store));
    assert.equal(await store.getRevokedBeforeSeconds('user-1'), null);
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW - 30), NOW - 30);
    assert.equal(await store.getRevokedBeforeSeconds('user-1'), NOW - 30);
    // Monotonic: a lower revoke never moves the watermark backwards.
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW - 90), NOW - 30);
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), null);
    assert.equal(await store.revokeAllUsersSessionsIssuedBefore(NOW - 10), NOW - 10);
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), NOW - 10);
    // Effective per-uid read includes the global floor.
    assert.equal(await store.getRevokedBeforeSeconds('user-1'), NOW - 10);
    assert.equal(await store.getRevokedBeforeSeconds('someone-else'), NOW - 10);
  });

  it('refuses anything that is not a real service instance', () => {
    for (const bad of [undefined, null, {}, new InMemorySessionRevocationStore()]) {
      assert.throws(
        () => createSessionRevocationStoreFromService(bad as never),
        SessionRevocationUnavailableError,
      );
    }
  });

  it('global adapter calls fail closed when the service store is not global-capable', async () => {
    const service = createSessionRevocationService({
      store: new InMemorySessionRevocationStore(),
      nowSeconds: NOW,
    });
    const store = createSessionRevocationStoreFromService(service);
    await assert.rejects(
      () => store.getGlobalRevokedBeforeSeconds(),
      SessionRevocationUnavailableError,
    );
    await assert.rejects(
      () => store.revokeAllUsersSessionsIssuedBefore(NOW - 10),
      SessionRevocationUnavailableError,
    );
    // Per-uid path still works.
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW - 30), NOW - 30);
  });
});

describe('registering the service into the existing registry seam', () => {
  it('registered adapter is what checkSessionRevocation and entitlements consume', async () => {
    const service = memoryService();
    const registration = registerSessionRevocationService(service, {
      env: { NODE_ENV: 'test' },
    });
    assert.ok(Object.isFrozen(registration));
    assert.equal(getSessionRevocationStore(), registration.store);
    assert.equal(getRegisteredSessionRevocationService(), service);

    const ok = await checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW });
    assert.equal(ok.checked, true);

    await service.revokeSessionsIssuedBefore('user-1', NOW - 30);
    await assert.rejects(
      () => checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW }),
      SessionRevokedError,
    );
    // Real consumer: entitlement resolution reads the same registry and
    // a revoked session cannot resolve even a free snapshot.
    await assert.rejects(
      resolveEntitlementForCaller(
        { ...fresh, email: 'student@example.com', emailVerified: true },
        { env: { NODE_ENV: 'test' }, now: new Date(NOW * 1000) },
      ),
      SessionRevokedError,
    );
  });

  it('registers the service owner checker; it denies revoked and allows fresh', async () => {
    const service = memoryService();
    registerSessionRevocationService(service, { env: { NODE_ENV: 'test' } });
    const checker = getOwnerRevocationChecker();
    assert.ok(checker);
    const owner = { ...fresh, email: 'owner@example.com', emailVerified: true };
    assert.equal((await checker(owner)).revoked, false);
    await service.revokeSessionsIssuedBefore('user-1', NOW - 30);
    assert.equal((await checker(owner)).revoked, true);
  });

  it('owner checker registration can be opted out without affecting the store', () => {
    const registration = registerSessionRevocationService(memoryService(), {
      env: { NODE_ENV: 'test' },
      registerOwnerChecker: false,
    });
    assert.equal(registration.ownerCheckerRegistered, false);
    assert.equal(getOwnerRevocationChecker(), undefined);
    assert.equal(getSessionRevocationStore(), registration.store);
  });

  it('production refuses a non-durable service and leaves the registry untouched', () => {
    const prior = new InMemorySessionRevocationStore();
    registerSessionRevocationStore(prior);
    assert.throws(
      () =>
        registerSessionRevocationService(memoryService(), {
          env: { NODE_ENV: 'production' },
        }),
      SessionRevocationUnavailableError,
    );
    assert.equal(getSessionRevocationStore(), prior);
    assert.equal(getOwnerRevocationChecker(), undefined);
    assert.equal(getRegisteredSessionRevocationService(), undefined);
  });

  it('requireDurable refuses in-memory outside production; durable registers in production', () => {
    assert.throws(
      () =>
        registerSessionRevocationService(memoryService(), {
          env: { NODE_ENV: 'test' },
          requireDurable: true,
        }),
      SessionRevocationUnavailableError,
    );
    assert.equal(getSessionRevocationStore(), undefined);

    const service = createSessionRevocationService({
      backend: durableBackend(),
      nowSeconds: NOW,
      env: { NODE_ENV: 'production' },
    });
    const registration = registerSessionRevocationService(service, {
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(getSessionRevocationStore(), registration.store);
    assert.equal(registration.store.durable, true);
  });

  it('backend failure through the registered adapter fails closed 503, never allows', async () => {
    const down: SessionRevocationCasBackend = {
      kind: 'durable',
      durable: true,
      read: async () => {
        throw new Error('down');
      },
      compareAndSwap: async () => false,
    };
    registerSessionRevocationBackend(down, {
      nowSeconds: NOW,
      env: { NODE_ENV: 'production' },
    });
    await assert.rejects(
      () =>
        checkSessionRevocation(fresh, {
          role: 'user',
          nowSeconds: NOW,
          required: true,
          production: true,
        }),
      (e: unknown) => e instanceof SessionRevocationUnavailableError && e.status === 503,
    );
    const checker = getOwnerRevocationChecker();
    assert.ok(checker);
    assert.equal(
      (await checker({ ...fresh, email: 'owner@example.com', emailVerified: true })).revoked,
      true,
    );
  });
});

describe('registerSessionRevocationBackend composition entry', () => {
  it('absent or malformed backend throws before touching the registry', () => {
    const prior = new InMemorySessionRevocationStore();
    registerSessionRevocationStore(prior);
    for (const bad of [undefined, null, {}]) {
      assert.throws(
        () =>
          registerSessionRevocationBackend(bad as never, {
            nowSeconds: NOW,
            env: { NODE_ENV: 'production' },
          }),
        SessionRevocationUnavailableError,
      );
    }
    assert.equal(getSessionRevocationStore(), prior);
    assert.equal(getOwnerRevocationChecker(), undefined);
  });

  it('non-durable backend in production throws; durable backend wires end to end', async () => {
    assert.throws(
      () =>
        registerSessionRevocationBackend(new InMemorySessionRevocationCasBackend(), {
          nowSeconds: NOW,
          env: { NODE_ENV: 'production' },
        }),
      SessionRevocationUnavailableError,
    );
    assert.equal(getSessionRevocationStore(), undefined);

    const registration = registerSessionRevocationBackend(durableBackend(), {
      nowSeconds: NOW,
      env: { NODE_ENV: 'production' },
    });
    assert.equal(getRegisteredSessionRevocationService(), registration.service);
    await registration.service.revokeAllSessions('user-1', NOW - 30);
    await assert.rejects(
      () => checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW }),
      SessionRevokedError,
    );
  });
});

describe('preview default and wiring assertion', () => {
  it('unregistered + not required preserves the documented preview pass', async () => {
    const result = await checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW });
    assert.equal(result.ok, true);
    assert.equal(result.checked, false);
    const wiring = assertSessionRevocationWiring({ NODE_ENV: 'production' });
    assert.equal(wiring.required, false);
    assert.equal(wiring.wired, false);
    assert.ok(Object.isFrozen(wiring));
  });

  it('required + unwired fails closed; required + production + non-durable fails closed', async () => {
    await assert.rejects(
      () => checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW, required: true }),
      SessionRevocationUnavailableError,
    );
    assert.throws(
      () =>
        assertSessionRevocationWiring({
          NODE_ENV: 'production',
          CLPA_REQUIRE_SESSION_REVOCATION: 'true',
        }),
      SessionRevocationUnavailableError,
    );

    registerSessionRevocationService(memoryService(), { env: { NODE_ENV: 'test' } });
    assert.throws(
      () =>
        assertSessionRevocationWiring({
          NODE_ENV: 'production',
          CLPA_REQUIRE_SESSION_REVOCATION: 'true',
        }),
      SessionRevocationUnavailableError,
    );
    const wiring = assertSessionRevocationWiring({
      NODE_ENV: 'test',
      CLPA_REQUIRE_SESSION_REVOCATION: 'true',
    });
    assert.deepEqual(
      { required: wiring.required, wired: wiring.wired, durable: wiring.durable },
      { required: true, wired: true, durable: false },
    );
  });

  it('required + production + durable registration satisfies the assertion', () => {
    registerSessionRevocationBackend(durableBackend(), {
      nowSeconds: NOW,
      env: { NODE_ENV: 'production' },
    });
    const wiring = assertSessionRevocationWiring({
      NODE_ENV: 'production',
      CLPA_REQUIRE_SESSION_REVOCATION: 'true',
    });
    assert.deepEqual(
      { required: wiring.required, wired: wiring.wired, durable: wiring.durable },
      { required: true, wired: true, durable: true },
    );
  });
});

describe('unregister symmetry', () => {
  it('clears only its own registrations, never a later replacement', () => {
    const registration = registerSessionRevocationService(memoryService(), {
      env: { NODE_ENV: 'test' },
    });
    const replacement = new InMemorySessionRevocationStore();
    registerSessionRevocationStore(replacement);
    assert.equal(getRegisteredSessionRevocationService(), undefined);

    const cleared = unregisterSessionRevocationService();
    assert.equal(cleared.storeCleared, false);
    assert.equal(cleared.ownerCheckerCleared, true);
    assert.equal(getSessionRevocationStore(), replacement);
    assert.equal(getOwnerRevocationChecker(), undefined);
    assert.notEqual(getSessionRevocationStore(), registration.store);
  });

  it('plain unregister restores the unwired preview state', async () => {
    registerSessionRevocationService(memoryService(), { env: { NODE_ENV: 'test' } });
    const cleared = unregisterSessionRevocationService();
    assert.deepEqual(
      { store: cleared.storeCleared, checker: cleared.ownerCheckerCleared },
      { store: true, checker: true },
    );
    assert.equal(getSessionRevocationStore(), undefined);
    assert.equal(getOwnerRevocationChecker(), undefined);
    const result = await checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW });
    assert.equal(result.checked, false);
  });

  it('policy stays preview with no live backend or auto-registration', () => {
    assert.equal(SESSION_REVOCATION_WIRE_POLICY.mode, 'preview');
    assert.equal(SESSION_REVOCATION_WIRE_POLICY.ownerApproved, false);
    assert.equal(SESSION_REVOCATION_WIRE_POLICY.liveBackendWired, false);
    assert.equal(SESSION_REVOCATION_WIRE_POLICY.autoRegistered, false);
    assert.equal(SESSION_REVOCATION_WIRE_POLICY.requiresInjectedBackend, true);
    assert.ok(Object.isFrozen(SESSION_REVOCATION_WIRE_POLICY));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasAuditLogStore,
  InMemoryAuditLogCasBackend,
  type AuditLogCasBackend,
} from '../../lib/audit-log-persistence.server';
import {
  AuditLogUnavailableError,
  createInMemoryAuditLogStore,
  resolveAuditLogStore,
  type AuditLogStore,
} from '../../lib/audit-log.server';
import { createAuditLogService } from '../../lib/audit-log-service.server';
import {
  resetPreviewGovernanceAuditStore,
  resolveGovernanceAuditStore,
} from '../../lib/audit-wire.server';

// Durable fail-closed parity with session-revocation (9509931) /
// privacy-disposition (399dde4): a non-durable audit store (service
// store path, service backend path, direct CAS persistence, and the
// governance wire) must be refused in production even when the caller
// forgets `requireDurable: true` or passes an env object without
// NODE_ENV, a non-boolean requireDurable must not silently read as
// false, a malformed env declaration must not bypass the production
// check, and a bogus kind declaration must not pass the kind/durable
// consistency check. A volatile audit chain would silently lose /
// fork the governance record on restart / across instances. No
// fallback store is minted. Gate 0 stays open, Level A stays 0,
// payments/external AI stay OFF, rules remain undeployed.

function durableBackend(): AuditLogCasBackend {
  const inner = new InMemoryAuditLogCasBackend();
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function durableStore(): AuditLogStore {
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
  assert.throws(fn, AuditLogUnavailableError);
}

function withProcessProduction(fn: () => void): void {
  const env = process.env as Record<string, string | undefined>;
  const prior = env.NODE_ENV;
  env.NODE_ENV = 'production';
  try {
    fn();
  } finally {
    if (prior === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prior;
  }
}

describe('audit log service durable fail-closed', () => {
  it('refuses in-memory store and backend in production without requireDurable', () => {
    assertUnavailable(() =>
      createAuditLogService({
        store: createInMemoryAuditLogStore(),
        env: { NODE_ENV: 'production' },
      }),
    );
    assertUnavailable(() =>
      createAuditLogService({
        backend: new InMemoryAuditLogCasBackend(),
        env: { NODE_ENV: 'production' },
      }),
    );
  });

  it('refuses non-durable stores when process env is production and env omits NODE_ENV', () => {
    withProcessProduction(() => {
      // An env object without NODE_ENV must not bypass the check.
      assertUnavailable(() =>
        createAuditLogService({ store: createInMemoryAuditLogStore(), env: {} }),
      );
      assertUnavailable(() =>
        createAuditLogService({ backend: new InMemoryAuditLogCasBackend(), env: {} }),
      );
      assertUnavailable(() =>
        createAuditLogService({ store: createInMemoryAuditLogStore() }),
      );
      assertUnavailable(() =>
        createAuditLogService({ backend: new InMemoryAuditLogCasBackend() }),
      );
      // Same bypass at the persistence and wire layers: direct CAS
      // construction, a non-durable casBackend, and the preview
      // fallback (which must not be minted in production).
      assertUnavailable(
        () => new CasAuditLogStore(new InMemoryAuditLogCasBackend(), { env: {} }),
      );
      assertUnavailable(() =>
        resolveGovernanceAuditStore({
          env: {},
          casBackend: new InMemoryAuditLogCasBackend(),
        }),
      );
      resetPreviewGovernanceAuditStore();
      assertUnavailable(() => resolveGovernanceAuditStore({ env: {} }));
      assertUnavailable(() => resolveGovernanceAuditStore());
    });
  });

  it('accepts durable store and backend in production, with and without requireDurable', () => {
    const plain = createAuditLogService({
      store: durableStore(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal(plain.durable, true);
    const strict = createAuditLogService({
      backend: durableBackend(),
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(strict.kind, 'durable');
    withProcessProduction(() => {
      assert.equal(
        resolveGovernanceAuditStore({ env: {}, casBackend: durableBackend() }).durable,
        true,
      );
      assert.equal(
        resolveGovernanceAuditStore({ env: {}, durableStore: durableStore() }).durable,
        true,
      );
    });
  });

  it('still accepts explicitly injected in-memory stores outside production', () => {
    const viaStore = createAuditLogService({
      store: createInMemoryAuditLogStore(),
      env: { NODE_ENV: 'test' },
    });
    assert.equal(viaStore.kind, 'in-memory');
    assert.equal(viaStore.durable, false);
    const viaBackend = createAuditLogService({
      backend: new InMemoryAuditLogCasBackend(),
      env: { NODE_ENV: 'test' },
    });
    assert.equal(viaBackend.kind, 'in-memory');
    assert.equal(
      resolveGovernanceAuditStore({
        env: { NODE_ENV: 'test' },
        casBackend: new InMemoryAuditLogCasBackend(),
      }).kind,
      'in-memory',
    );
  });

  it('refuses non-boolean requireDurable instead of reading it as false', () => {
    for (const requireDurable of ['true', 1, null] as unknown[]) {
      assertUnavailable(() =>
        createAuditLogService({
          store: createInMemoryAuditLogStore(),
          env: { NODE_ENV: 'test' },
          requireDurable: requireDurable as never,
        }),
      );
      // Even a durable backend does not excuse a malformed declaration.
      assertUnavailable(() =>
        createAuditLogService({
          backend: durableBackend(),
          env: { NODE_ENV: 'production' },
          requireDurable: requireDurable as never,
        }),
      );
    }
  });

  it('refuses bogus or inconsistent kind/durable declarations', () => {
    const inner = createInMemoryAuditLogStore();
    for (const declaration of [
      { kind: 'volatile', durable: false },
      { kind: 'durable', durable: false },
      { kind: 'in-memory', durable: true },
      { kind: 'in-memory', durable: 0 },
      { kind: 'durable', durable: 'yes' },
      { durable: false },
    ] as unknown[]) {
      const bogus = {
        ...(declaration as Record<string, unknown>),
        append: (i: never) => inner.append(i),
        list: () => inner.list(),
        headHash: () => inner.headHash(),
      } as unknown as AuditLogStore;
      assertUnavailable(() =>
        createAuditLogService({ store: bogus, env: { NODE_ENV: 'test' } }),
      );
    }
    // Backend path: a bogus backend kind must not slip through the
    // wrap, at the service, persistence or wire layer.
    const bogusBackend = {
      kind: 'volatile',
      durable: false,
      read: async () => null,
      compareAndSwap: async () => true,
    } as unknown as AuditLogCasBackend;
    assertUnavailable(() =>
      createAuditLogService({ backend: bogusBackend, env: { NODE_ENV: 'test' } }),
    );
    assertUnavailable(
      () => new CasAuditLogStore(bogusBackend, { env: { NODE_ENV: 'test' } }),
    );
    assertUnavailable(() =>
      resolveGovernanceAuditStore({ env: { NODE_ENV: 'test' }, casBackend: bogusBackend }),
    );
    const nonBooleanDurable = {
      ...bogusBackend,
      kind: 'in-memory',
      durable: 0,
    } as unknown as AuditLogCasBackend;
    assertUnavailable(
      () => new CasAuditLogStore(nonBooleanDurable, { env: { NODE_ENV: 'test' } }),
    );
  });

  it('refuses malformed env declarations', () => {
    for (const env of [
      'production',
      42,
      null,
      [],
      { NODE_ENV: 42 },
      { NODE_ENV: null },
    ] as unknown[]) {
      assertUnavailable(() =>
        createAuditLogService({ store: durableStore(), env: env as never }),
      );
      assertUnavailable(() =>
        createAuditLogService({ backend: durableBackend(), env: env as never }),
      );
      assertUnavailable(
        () => new CasAuditLogStore(durableBackend(), { env: env as never }),
      );
      assertUnavailable(() =>
        resolveGovernanceAuditStore({ env: env as never, casBackend: durableBackend() }),
      );
      assertUnavailable(() =>
        resolveGovernanceAuditStore({ env: env as never, durableStore: durableStore() }),
      );
      assertUnavailable(() => resolveGovernanceAuditStore({ env: env as never }));
    }
  });

  // Residual from 71615cc: resolveAuditLogStore itself still read the
  // raw env object, so a direct call with env:{} minted the in-memory
  // store in production. Same fail-closed pattern as every layer above.
  it('resolveAuditLogStore refuses to mint in-memory when process env is production and env omits NODE_ENV', () => {
    withProcessProduction(() => {
      assertUnavailable(() => resolveAuditLogStore({ env: {} }));
      assertUnavailable(() => resolveAuditLogStore());
      assertUnavailable(() =>
        resolveAuditLogStore({ env: {}, durableStore: createInMemoryAuditLogStore() }),
      );
      const durable = durableStore();
      assert.equal(resolveAuditLogStore({ env: {}, durableStore: durable }), durable);
    });
    // Outside production the dev/test preview mint is unchanged.
    assert.equal(
      resolveAuditLogStore({ env: { NODE_ENV: 'test' } }).kind,
      'in-memory',
    );
  });

  it('resolveAuditLogStore refuses malformed env declarations', () => {
    for (const env of [
      'production',
      42,
      null,
      [],
      { NODE_ENV: 42 },
      { NODE_ENV: null },
    ] as unknown[]) {
      assertUnavailable(() =>
        resolveAuditLogStore({ env: env as never, durableStore: durableStore() }),
      );
      assertUnavailable(() => resolveAuditLogStore({ env: env as never }));
    }
  });

  it('resolveAuditLogStore refuses bogus kind/durable durableStore declarations', () => {
    const inner = createInMemoryAuditLogStore();
    for (const declaration of [
      { kind: 'durable', durable: 'yes' },
      { kind: 'volatile', durable: true },
      { kind: 'in-memory', durable: true },
      { kind: 'durable', durable: false },
    ] as unknown[]) {
      const bogus = {
        ...(declaration as Record<string, unknown>),
        append: (i: never) => inner.append(i),
        list: () => inner.list(),
        headHash: () => inner.headHash(),
      } as unknown as AuditLogStore;
      assertUnavailable(() =>
        resolveAuditLogStore({ env: { NODE_ENV: 'test' }, durableStore: bogus }),
      );
    }
    // A durable declaration without the store methods is not a store.
    assertUnavailable(() =>
      resolveAuditLogStore({
        env: { NODE_ENV: 'test' },
        durableStore: { kind: 'durable', durable: true } as unknown as AuditLogStore,
      }),
    );
  });
});

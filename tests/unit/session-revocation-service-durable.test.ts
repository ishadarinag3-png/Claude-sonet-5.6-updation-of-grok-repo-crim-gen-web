import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySessionRevocationCasBackend,
  type SessionRevocationCasBackend,
} from '../../lib/session-revocation-persistence.server';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
  type SessionRevocationStore,
} from '../../lib/session-revocation.server';
import { createSessionRevocationService } from '../../lib/session-revocation-service.server';

// Durable fail-closed parity with privacy-disposition (399dde4) /
// Gate 0 (1c74874): a non-durable store (either injection path) must
// be refused in production even when the caller forgets
// `requireDurable: true` or passes an env object without NODE_ENV, a
// non-boolean requireDurable must not silently read as false, a
// malformed env declaration must not bypass the production check,
// and a bogus kind declaration must not pass the kind/durable
// consistency check. Volatile revocation state would silently
// un-revoke sessions on restart / across instances. No fallback
// store is minted. Gate 0 stays open, Level A stays 0,
// payments/external AI stay OFF, rules remain undeployed.

const NOW = 1_800_000_000;

function durableBackend(): SessionRevocationCasBackend {
  const inner = new InMemorySessionRevocationCasBackend();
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

function assertUnavailable(fn: () => unknown): void {
  assert.throws(fn, SessionRevocationUnavailableError);
}

describe('session revocation service durable fail-closed', () => {
  it('refuses in-memory store and backend in production without requireDurable', () => {
    assertUnavailable(() =>
      createSessionRevocationService({
        store: new InMemorySessionRevocationStore(),
        env: { NODE_ENV: 'production' },
        nowSeconds: NOW,
      }),
    );
    assertUnavailable(() =>
      createSessionRevocationService({
        backend: new InMemorySessionRevocationCasBackend(),
        env: { NODE_ENV: 'production' },
        nowSeconds: NOW,
      }),
    );
  });

  it('refuses non-durable stores when process env is production and env omits NODE_ENV', () => {
    const env = process.env as Record<string, string | undefined>;
    const prior = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      // An env object without NODE_ENV must not bypass the check.
      assertUnavailable(() =>
        createSessionRevocationService({
          store: new InMemorySessionRevocationStore(),
          env: {},
          nowSeconds: NOW,
        }),
      );
      assertUnavailable(() =>
        createSessionRevocationService({
          backend: new InMemorySessionRevocationCasBackend(),
          env: {},
          nowSeconds: NOW,
        }),
      );
      assertUnavailable(() =>
        createSessionRevocationService({
          store: new InMemorySessionRevocationStore(),
          nowSeconds: NOW,
        }),
      );
      assertUnavailable(() =>
        createSessionRevocationService({
          backend: new InMemorySessionRevocationCasBackend(),
          nowSeconds: NOW,
        }),
      );
    } finally {
      if (prior === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prior;
    }
  });

  it('accepts durable store and backend in production, with and without requireDurable', () => {
    const plain = createSessionRevocationService({
      store: durableStore(),
      env: { NODE_ENV: 'production' },
      nowSeconds: NOW,
    });
    assert.equal(plain.durable, true);
    const strict = createSessionRevocationService({
      backend: durableBackend(),
      env: { NODE_ENV: 'production' },
      requireDurable: true,
      nowSeconds: NOW,
    });
    assert.equal(strict.kind, 'durable');
  });

  it('still accepts explicitly injected in-memory stores outside production', () => {
    const viaStore = createSessionRevocationService({
      store: new InMemorySessionRevocationStore(),
      env: { NODE_ENV: 'test' },
      nowSeconds: NOW,
    });
    assert.equal(viaStore.kind, 'in-memory');
    assert.equal(viaStore.durable, false);
    const viaBackend = createSessionRevocationService({
      backend: new InMemorySessionRevocationCasBackend(),
      env: { NODE_ENV: 'test' },
      nowSeconds: NOW,
    });
    assert.equal(viaBackend.kind, 'in-memory');
  });

  it('refuses non-boolean requireDurable instead of reading it as false', () => {
    for (const requireDurable of ['true', 1, null] as unknown[]) {
      assertUnavailable(() =>
        createSessionRevocationService({
          store: new InMemorySessionRevocationStore(),
          env: { NODE_ENV: 'test' },
          requireDurable: requireDurable as never,
          nowSeconds: NOW,
        }),
      );
      // Even a durable backend does not excuse a malformed declaration.
      assertUnavailable(() =>
        createSessionRevocationService({
          backend: durableBackend(),
          env: { NODE_ENV: 'production' },
          requireDurable: requireDurable as never,
          nowSeconds: NOW,
        }),
      );
    }
  });

  it('refuses bogus or inconsistent kind/durable declarations', () => {
    const inner = new InMemorySessionRevocationStore();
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
        getRevokedBeforeSeconds: (u: string) => inner.getRevokedBeforeSeconds(u),
        revokeSessionsIssuedBefore: (u: string, t: number) =>
          inner.revokeSessionsIssuedBefore(u, t),
      } as unknown as SessionRevocationStore;
      assertUnavailable(() =>
        createSessionRevocationService({
          store: bogus,
          env: { NODE_ENV: 'test' },
          nowSeconds: NOW,
        }),
      );
    }
    // Backend path: a bogus backend kind must not slip through the wrap.
    const bogusBackend = {
      kind: 'volatile',
      durable: false,
      read: async () => null,
      compareAndSwap: async () => true,
    } as unknown as SessionRevocationCasBackend;
    assertUnavailable(() =>
      createSessionRevocationService({
        backend: bogusBackend,
        env: { NODE_ENV: 'test' },
        nowSeconds: NOW,
      }),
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
        createSessionRevocationService({
          store: durableStore(),
          env: env as never,
          nowSeconds: NOW,
        }),
      );
      assertUnavailable(() =>
        createSessionRevocationService({
          backend: durableBackend(),
          env: env as never,
          nowSeconds: NOW,
        }),
      );
    }
  });
});

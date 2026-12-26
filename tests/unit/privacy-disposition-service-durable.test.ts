import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasPrivacyDispositionRegister,
  InMemoryPrivacyDispositionCasBackend,
  type PrivacyDispositionCasBackend,
} from '../../lib/privacy-disposition-persistence.server';
import {
  PrivacyDispositionService,
  PrivacyDispositionServiceError,
  createPrivacyDispositionService,
  type PrivacyDispositionServicePersistence,
} from '../../lib/privacy-disposition-service.server';

// Durable fail-closed parity with Gate0RegisterService (1c74874) and the
// user-rights / consent-retention / audit-log / session-revocation
// boundaries: a non-durable store (either injection path) must be
// refused in production even when the caller forgets
// `requireDurable: true`, a non-boolean requireDurable must not
// silently read as false, a malformed env declaration must not bypass
// the production check, and a bogus kind declaration must not pass the
// kind/durable consistency check. No fallback store is minted.
// Gate 0 stays open, Level A stays 0, payments/external AI stay OFF.

function inMemoryPersistence(): PrivacyDispositionServicePersistence {
  return new CasPrivacyDispositionRegister(
    new InMemoryPrivacyDispositionCasBackend(),
  );
}

function durablePersistence(): PrivacyDispositionServicePersistence {
  const inner = inMemoryPersistence();
  return {
    kind: 'durable',
    durable: true,
    loadState: () => inner.loadState(),
    save: (entries, version) => inner.save(entries, version),
  };
}

function durableBackend(): PrivacyDispositionCasBackend {
  const inner = new InMemoryPrivacyDispositionCasBackend();
  return {
    kind: 'durable',
    durable: true,
    read: (key) => inner.read(key),
    compareAndSwap: (key, expectedVersion, next) =>
      inner.compareAndSwap(key, expectedVersion, next),
  };
}

function assertServiceCode(fn: () => unknown, code: string): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof PrivacyDispositionServiceError && err.code === code,
  );
}

describe('privacy disposition service durable fail-closed', () => {
  it('refuses in-memory persistence in production without requireDurable', () => {
    assertServiceCode(
      () =>
        createPrivacyDispositionService({
          persistence: inMemoryPersistence(),
          maxAttempts: 3,
          env: { NODE_ENV: 'production' },
        }),
      'UNAVAILABLE',
    );
  });

  it('refuses in-memory backend in production without requireDurable', () => {
    assertServiceCode(
      () =>
        createPrivacyDispositionService({
          backend: new InMemoryPrivacyDispositionCasBackend(),
          maxAttempts: 3,
          env: { NODE_ENV: 'production' },
        }),
      'UNAVAILABLE',
    );
  });

  it('refuses non-durable stores when process env is production and env omits NODE_ENV', () => {
    const env = process.env as Record<string, string | undefined>;
    const prior = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      // An env object without NODE_ENV must not bypass the check.
      assertServiceCode(
        () =>
          createPrivacyDispositionService({
            persistence: inMemoryPersistence(),
            maxAttempts: 3,
            env: {},
          }),
        'UNAVAILABLE',
      );
      assertServiceCode(
        () =>
          createPrivacyDispositionService({
            backend: new InMemoryPrivacyDispositionCasBackend(),
            maxAttempts: 3,
          }),
        'UNAVAILABLE',
      );
    } finally {
      if (prior === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prior;
    }
  });

  it('accepts durable persistence and backend in production, with and without requireDurable', () => {
    const plain = createPrivacyDispositionService({
      persistence: durablePersistence(),
      maxAttempts: 3,
      env: { NODE_ENV: 'production' },
    });
    assert.equal(plain.durable, true);
    const strict = createPrivacyDispositionService({
      backend: durableBackend(),
      maxAttempts: 3,
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(strict.kind, 'durable');
  });

  it('still accepts explicitly injected in-memory stores outside production', () => {
    const viaPersistence = createPrivacyDispositionService({
      persistence: inMemoryPersistence(),
      maxAttempts: 3,
      env: { NODE_ENV: 'test' },
    });
    assert.equal(viaPersistence.kind, 'in-memory');
    assert.equal(viaPersistence.durable, false);
    const viaBackend = createPrivacyDispositionService({
      backend: new InMemoryPrivacyDispositionCasBackend(),
      maxAttempts: 3,
      env: { NODE_ENV: 'test' },
    });
    assert.equal(viaBackend.kind, 'in-memory');
  });

  it('refuses non-boolean requireDurable instead of reading it as false', () => {
    for (const requireDurable of ['true', 1, null] as unknown[]) {
      assertServiceCode(
        () =>
          createPrivacyDispositionService({
            persistence: inMemoryPersistence(),
            maxAttempts: 3,
            env: { NODE_ENV: 'test' },
            requireDurable: requireDurable as never,
          }),
        'UNAVAILABLE',
      );
      // Even a durable store does not excuse a malformed declaration.
      assertServiceCode(
        () =>
          createPrivacyDispositionService({
            backend: durableBackend(),
            maxAttempts: 3,
            env: { NODE_ENV: 'production' },
            requireDurable: requireDurable as never,
          }),
        'UNAVAILABLE',
      );
    }
  });

  it('refuses bogus or inconsistent kind/durable declarations', () => {
    const inner = inMemoryPersistence();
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
        loadState: () => inner.loadState(),
        save: (entries: never, version: never) => inner.save(entries, version),
      } as unknown as PrivacyDispositionServicePersistence;
      assertServiceCode(
        () =>
          new PrivacyDispositionService({
            persistence: bogus,
            maxAttempts: 3,
            env: { NODE_ENV: 'test' },
          }),
        'INVALID_INPUT',
      );
    }
    // Backend path: a bogus backend kind must not slip through the wrap.
    const bogusBackend = {
      kind: 'volatile',
      durable: false,
      read: async () => null,
      compareAndSwap: async () => true,
    } as unknown as PrivacyDispositionCasBackend;
    assertServiceCode(
      () =>
        createPrivacyDispositionService({
          backend: bogusBackend,
          maxAttempts: 3,
          env: { NODE_ENV: 'test' },
        }),
      'INVALID_INPUT',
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
      assertServiceCode(
        () =>
          createPrivacyDispositionService({
            persistence: durablePersistence(),
            maxAttempts: 3,
            env: env as never,
          }),
        'UNAVAILABLE',
      );
    }
  });
});

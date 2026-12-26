import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasGate0Register,
  Gate0RegisterPersistenceError,
  InMemoryGate0RegisterCasBackend,
} from '../../lib/gate0-register-persistence.server';
import {
  Gate0RegisterService,
  createGate0RegisterService,
  type Gate0RegisterServicePersistence,
} from '../../lib/gate0-register-service.server';

// Durable fail-closed parity with user-rights (3498945), consent-retention
// (01324f1), audit-log and session-revocation services: an injected
// in-memory persistence must be refused in production even when the
// caller forgets `requireDurable: true`, a non-boolean requireDurable
// must not silently read as false, and a bogus kind declaration must
// not pass the kind/durable consistency check. Gate 0 stays open,
// Level A stays 0, payments/external AI stay OFF.

function inMemoryPersistence(): Gate0RegisterServicePersistence {
  return new CasGate0Register(new InMemoryGate0RegisterCasBackend());
}

function durablePersistence(): Gate0RegisterServicePersistence {
  const inner = inMemoryPersistence();
  return {
    kind: 'durable',
    durable: true,
    loadState: () => inner.loadState(),
    save: (record, version) => inner.save(record, version),
  };
}

function assertUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof Gate0RegisterPersistenceError && err.code === 'UNAVAILABLE',
  );
}

describe('gate0 register service durable fail-closed', () => {
  it('refuses in-memory persistence in production without requireDurable', () => {
    assertUnavailable(() =>
      createGate0RegisterService({
        persistence: inMemoryPersistence(),
        env: { NODE_ENV: 'production' },
      }),
    );
  });

  it('refuses in-memory persistence when process env is production and env omits NODE_ENV', () => {
    const env = process.env as Record<string, string | undefined>;
    const prior = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      // An env object without NODE_ENV must not bypass the production check.
      assertUnavailable(() =>
        createGate0RegisterService({ persistence: inMemoryPersistence(), env: {} }),
      );
      assertUnavailable(() =>
        createGate0RegisterService({ persistence: inMemoryPersistence() }),
      );
    } finally {
      if (prior === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prior;
    }
  });

  it('accepts durable persistence in production, with and without requireDurable', () => {
    const plain = createGate0RegisterService({
      persistence: durablePersistence(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal(plain.durable, true);
    const strict = createGate0RegisterService({
      persistence: durablePersistence(),
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(strict.kind, 'durable');
  });

  it('still accepts explicitly injected in-memory persistence outside production', () => {
    const service = createGate0RegisterService({
      persistence: inMemoryPersistence(),
      env: { NODE_ENV: 'test' },
    });
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
  });

  it('refuses non-boolean requireDurable instead of reading it as false', () => {
    for (const requireDurable of ['true', 1, null] as unknown[]) {
      assertUnavailable(() =>
        createGate0RegisterService({
          persistence: inMemoryPersistence(),
          env: { NODE_ENV: 'test' },
          requireDurable: requireDurable as never,
        }),
      );
    }
  });

  it('refuses a bogus kind declaration even when durable is false', () => {
    const inner = inMemoryPersistence();
    const bogus = {
      kind: 'volatile',
      durable: false,
      loadState: () => inner.loadState(),
      save: (record: never, version: never) => inner.save(record, version),
    } as unknown as Gate0RegisterServicePersistence;
    assertUnavailable(
      () => new Gate0RegisterService({ persistence: bogus, env: { NODE_ENV: 'test' } }),
    );
  });

  it('refuses malformed env declarations', () => {
    for (const env of ['production', 42, { NODE_ENV: 42 }] as unknown[]) {
      assertUnavailable(() =>
        createGate0RegisterService({
          persistence: durablePersistence(),
          env: env as never,
        }),
      );
    }
  });
});

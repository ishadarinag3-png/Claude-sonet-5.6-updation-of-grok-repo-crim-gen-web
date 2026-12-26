import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasOwnerDecisionRegister,
  InMemoryOwnerDecisionCasBackend,
  OwnerDecisionPersistenceError,
} from '../../lib/owner-decisions-persistence.server';
import {
  OwnerDecisionsService,
  createOwnerDecisionsService,
  type OwnerDecisionsServicePersistence,
} from '../../lib/owner-decisions-service.server';

// Durable fail-closed parity with the Gate 0 register service
// (1c74874) and the user-rights / consent-retention / audit-log /
// session-revocation boundaries: an injected in-memory persistence
// must be refused in production even when the caller forgets
// `requireDurable: true`, a non-boolean requireDurable must not
// silently read as false, a malformed env declaration must not
// bypass the production check, and a bogus/inconsistent kind/durable
// declaration must not pass. No fallback store is minted. Recording
// a decision still closes nothing: Gate 0 stays open, Level A stays
// 0, payments/external AI stay OFF.

function inMemoryPersistence(): OwnerDecisionsServicePersistence {
  return new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
}

function durablePersistence(): OwnerDecisionsServicePersistence {
  const inner = inMemoryPersistence();
  return {
    kind: 'durable',
    durable: true,
    loadState: () => inner.loadState(),
    save: (register, version) => inner.save(register, version),
  };
}

function assertUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof OwnerDecisionPersistenceError && err.code === 'UNAVAILABLE',
  );
}

describe('owner decisions service durable fail-closed', () => {
  it('refuses in-memory persistence in production without requireDurable', () => {
    assertUnavailable(() =>
      createOwnerDecisionsService({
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
        createOwnerDecisionsService({ persistence: inMemoryPersistence(), env: {} }),
      );
      assertUnavailable(() =>
        createOwnerDecisionsService({ persistence: inMemoryPersistence() }),
      );
    } finally {
      if (prior === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prior;
    }
  });

  it('accepts durable persistence in production, with and without requireDurable', () => {
    const plain = createOwnerDecisionsService({
      persistence: durablePersistence(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal(plain.durable, true);
    const strict = createOwnerDecisionsService({
      persistence: durablePersistence(),
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(strict.kind, 'durable');
  });

  it('still accepts explicitly injected in-memory persistence outside production', () => {
    const service = createOwnerDecisionsService({
      persistence: inMemoryPersistence(),
      env: { NODE_ENV: 'test' },
    });
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
  });

  it('refuses non-boolean requireDurable instead of reading it as false', () => {
    for (const requireDurable of ['true', 1, null] as unknown[]) {
      assertUnavailable(() =>
        createOwnerDecisionsService({
          persistence: inMemoryPersistence(),
          env: { NODE_ENV: 'test' },
          requireDurable: requireDurable as never,
        }),
      );
    }
  });

  it('refuses a bogus or inconsistent kind/durable declaration', () => {
    const inner = inMemoryPersistence();
    const declarations = [
      { kind: 'volatile', durable: false },
      { kind: 'durable', durable: false },
      { kind: 'in-memory', durable: true },
      { kind: 'in-memory', durable: 'yes' },
      { kind: 'durable', durable: 'yes' },
      { kind: undefined, durable: false },
    ] as unknown[];
    for (const declaration of declarations) {
      const bogus = {
        ...(declaration as Record<string, unknown>),
        loadState: () => inner.loadState(),
        save: (register: never, version: never) => inner.save(register, version),
      } as unknown as OwnerDecisionsServicePersistence;
      assertUnavailable(
        () =>
          new OwnerDecisionsService({
            persistence: bogus,
            env: { NODE_ENV: 'production' },
          }),
      );
    }
  });

  it('refuses malformed env declarations', () => {
    for (const env of ['production', 42, null, [], { NODE_ENV: 42 }, { NODE_ENV: null }] as unknown[]) {
      assertUnavailable(() =>
        createOwnerDecisionsService({
          persistence: durablePersistence(),
          env: env as never,
        }),
      );
    }
  });
});

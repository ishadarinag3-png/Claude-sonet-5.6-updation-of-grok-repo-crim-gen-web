import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createConsentService,
  type ConsentServiceLedger,
} from '../../lib/consent-service.server';
import {
  CasConsentRetentionLedger,
  InMemoryConsentCasBackend,
  resolveCasConsentRetentionLedger,
  type ConsentCasBackend,
} from '../../lib/consent-retention-persistence.server';
import {
  ConsentRetentionUnavailableError,
  createInMemoryConsentRetentionLedger,
  resolveConsentRetentionLedger,
  type ConsentRetentionLedger,
} from '../../lib/consent-retention.server';

/**
 * Production fail-closed residuals for the consent stack, following
 * the session-revocation (9509931), audit-log (71615cc) and
 * audit/user-rights residual (9d39f4b) pattern: an env object without
 * NODE_ENV must never resolve as non-production when process.env is
 * production, malformed env / kind / durable / requireDurable
 * declarations refuse with 503, and no in-memory fallback is minted.
 * Explicit non-production declarations and durable stores keep
 * working exactly as before.
 */

function assertUnavailable(fn: () => unknown): void {
  assert.throws(fn, ConsentRetentionUnavailableError);
}

function withProcessNodeEnv(value: string | undefined, fn: () => void): void {
  const env = process.env as Record<string, string | undefined>;
  const prior = env.NODE_ENV;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
  try {
    fn();
  } finally {
    if (prior === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prior;
  }
}

function durableBackend(inner = new InMemoryConsentCasBackend()): ConsentCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function durableLedger(): ConsentServiceLedger {
  return new CasConsentRetentionLedger(durableBackend());
}

function inMemoryLedger(): ConsentServiceLedger {
  return new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), {
    env: { NODE_ENV: 'development' },
  });
}

const MALFORMED_ENVS = [
  'production',
  42,
  null,
  [],
  { NODE_ENV: 42 },
  { NODE_ENV: null },
] as unknown[];

describe('consent CAS persistence production fail-closed residuals', () => {
  it('refuses in-memory backend when process env is production and env omits NODE_ENV', () => {
    withProcessNodeEnv('production', () => {
      assertUnavailable(
        () => new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), { env: {} }),
      );
      assertUnavailable(() => new CasConsentRetentionLedger(new InMemoryConsentCasBackend()));
      assertUnavailable(() =>
        resolveCasConsentRetentionLedger({
          env: {},
          backend: new InMemoryConsentCasBackend(),
        }),
      );
      const durable = new CasConsentRetentionLedger(durableBackend(), { env: {} });
      assert.equal(durable.kind, 'durable');
      assert.equal(durable.durable, true);
    });
  });

  it('explicit non-production env and env:{} outside production still work', () => {
    withProcessNodeEnv('test', () => {
      const ledger = new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), {
        env: {},
      });
      assert.equal(ledger.kind, 'in-memory');
      assert.equal(ledger.durable, false);
    });
    withProcessNodeEnv('production', () => {
      // An explicit declaration is the caller's stated environment,
      // matching the audit/session pattern; only omission/malformed
      // declarations must not bypass.
      const ledger = new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), {
        env: { NODE_ENV: 'development' },
      });
      assert.equal(ledger.kind, 'in-memory');
    });
  });

  it('refuses malformed env declarations even with a durable backend', () => {
    for (const env of MALFORMED_ENVS) {
      assertUnavailable(
        () => new CasConsentRetentionLedger(durableBackend(), { env: env as never }),
      );
      assertUnavailable(
        () =>
          new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), {
            env: env as never,
          }),
      );
      assertUnavailable(() =>
        resolveCasConsentRetentionLedger({ env: env as never, backend: durableBackend() }),
      );
    }
  });

  it('refuses bogus kind/durable backend declarations', () => {
    const inner = new InMemoryConsentCasBackend();
    for (const declaration of [
      { kind: 'in-memory', durable: 'yes' },
      { kind: 'in-memory', durable: 1 },
      { kind: 'in-memory', durable: 0 },
      { kind: 'durable', durable: 'yes' },
      { kind: 'volatile', durable: false },
      { kind: 'volatile', durable: true },
    ] as unknown[]) {
      const bogus = {
        ...(declaration as Record<string, unknown>),
        read: (k: string) => inner.read(k),
        compareAndSwap: (k: string, e: number | null, n: never) =>
          inner.compareAndSwap(k, e, n),
      } as unknown as ConsentCasBackend;
      assertUnavailable(
        () => new CasConsentRetentionLedger(bogus, { env: { NODE_ENV: 'development' } }),
      );
      // A truthy non-boolean durable must not pass as durable in production.
      assertUnavailable(
        () => new CasConsentRetentionLedger(bogus, { env: { NODE_ENV: 'production' } }),
      );
    }
  });

  it('refuses non-boolean requireDurable and malformed options', () => {
    for (const requireDurable of ['yes', 1, null] as unknown[]) {
      assertUnavailable(
        () =>
          new CasConsentRetentionLedger(durableBackend(), {
            requireDurable: requireDurable as never,
          }),
      );
    }
    assertUnavailable(
      () => new CasConsentRetentionLedger(durableBackend(), [] as never),
    );
    assertUnavailable(
      () => new CasConsentRetentionLedger(durableBackend(), null as never),
    );
  });
});

describe('consent service production fail-closed residuals', () => {
  it('refuses in-memory backend when process env is production and env omits NODE_ENV', () => {
    withProcessNodeEnv('production', () => {
      assertUnavailable(() =>
        createConsentService({ backend: new InMemoryConsentCasBackend(), env: {} }),
      );
      assertUnavailable(() =>
        createConsentService({ backend: new InMemoryConsentCasBackend() }),
      );
      const svc = createConsentService({ backend: durableBackend(), env: {} });
      assert.equal(svc.kind, 'durable');
      assert.equal(svc.durable, true);
    });
  });

  it('refuses in-memory ledger when process env is production and env omits NODE_ENV', () => {
    const ledger = inMemoryLedger();
    withProcessNodeEnv('production', () => {
      assertUnavailable(() => createConsentService({ ledger, env: {} }));
      assertUnavailable(() => createConsentService({ ledger }));
      const svc = createConsentService({ ledger: durableLedger(), env: {} });
      assert.equal(svc.durable, true);
    });
    withProcessNodeEnv('test', () => {
      const svc = createConsentService({ ledger, env: {} });
      assert.equal(svc.kind, 'in-memory');
      assert.equal(svc.durable, false);
    });
  });

  it('refuses malformed env declarations on both backend and ledger paths', () => {
    for (const env of MALFORMED_ENVS) {
      assertUnavailable(() =>
        createConsentService({ backend: durableBackend(), env: env as never }),
      );
      assertUnavailable(() =>
        createConsentService({ ledger: durableLedger(), env: env as never }),
      );
      assertUnavailable(() =>
        createConsentService({ ledger: inMemoryLedger(), env: env as never }),
      );
    }
  });

  it('refuses bogus kind/durable ledger declarations', () => {
    const inner = inMemoryLedger();
    for (const declaration of [
      { kind: 'volatile', durable: false },
      { kind: 'volatile', durable: true },
      { kind: 'in-memory', durable: 'yes' },
      { kind: 'in-memory', durable: 1 },
      { kind: 'in-memory', durable: 0 },
      { kind: 'durable', durable: 'yes' },
      { durable: false },
      { kind: 'in-memory' },
    ] as unknown[]) {
      const bogus = {
        ...(declaration as Record<string, unknown>),
        append: (i: never) => inner.append(i),
        list: () => inner.list(),
        verifyChain: () => inner.verifyChain(),
      } as unknown as ConsentServiceLedger;
      assertUnavailable(() =>
        createConsentService({ ledger: bogus, env: { NODE_ENV: 'development' } }),
      );
      assertUnavailable(() =>
        createConsentService({ ledger: bogus, env: { NODE_ENV: 'production' } }),
      );
    }
  });

  it('refuses non-boolean requireDurable on the ledger path, not silently ignoring it', () => {
    for (const requireDurable of ['yes', 1, null] as unknown[]) {
      assertUnavailable(() =>
        createConsentService({
          ledger: inMemoryLedger(),
          requireDurable: requireDurable as never,
          env: { NODE_ENV: 'development' },
        }),
      );
      assertUnavailable(() =>
        createConsentService({
          ledger: durableLedger(),
          requireDurable: requireDurable as never,
          env: { NODE_ENV: 'development' },
        }),
      );
      assertUnavailable(() =>
        createConsentService({
          backend: durableBackend(),
          requireDurable: requireDurable as never,
          env: { NODE_ENV: 'development' },
        }),
      );
    }
  });

  it('malformed options fail closed with 503, not a TypeError', () => {
    for (const options of [null, 42, 'production'] as unknown[]) {
      assertUnavailable(() => createConsentService(options as never));
    }
  });
});

describe('consent retention resolver production fail-closed residuals', () => {
  it('refuses in-memory store when process env is production and env omits NODE_ENV', () => {
    withProcessNodeEnv('production', () => {
      assertUnavailable(() =>
        resolveConsentRetentionLedger({
          env: {},
          store: createInMemoryConsentRetentionLedger(),
        }),
      );
      assertUnavailable(() =>
        resolveConsentRetentionLedger({ store: createInMemoryConsentRetentionLedger() }),
      );
    });
  });

  it('refuses malformed env and nodeEnv declarations', () => {
    const store = createInMemoryConsentRetentionLedger();
    for (const env of MALFORMED_ENVS) {
      assertUnavailable(() =>
        resolveConsentRetentionLedger({ env: env as never, store }),
      );
    }
    for (const nodeEnv of [42, {}, [], true] as unknown[]) {
      // A malformed nodeEnv must not mask a production process env.
      withProcessNodeEnv('production', () => {
        assertUnavailable(() =>
          resolveConsentRetentionLedger({ nodeEnv: nodeEnv as never, store }),
        );
      });
      assertUnavailable(() =>
        resolveConsentRetentionLedger({ nodeEnv: nodeEnv as never, store }),
      );
    }
  });

  it('refuses bogus kind/durable store declarations', () => {
    const base = createInMemoryConsentRetentionLedger();
    for (const declaration of [
      { kind: 'in-memory', durable: 'yes' },
      { kind: 'in-memory', durable: 1 },
      { kind: 'in-memory', durable: 0 },
      { kind: 'durable', durable: 'yes' },
      { kind: 'volatile', durable: false },
    ] as unknown[]) {
      const bogus = {
        ...base,
        ...(declaration as Record<string, unknown>),
      } as unknown as ConsentRetentionLedger;
      assertUnavailable(() =>
        resolveConsentRetentionLedger({ env: { NODE_ENV: 'development' }, store: bogus }),
      );
      assertUnavailable(() =>
        resolveConsentRetentionLedger({ env: { NODE_ENV: 'production' }, store: bogus }),
      );
    }
  });
});

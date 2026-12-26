import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_RETENTION_POLICY,
  ConsentRetentionUnavailableError,
  createInMemoryConsentRetentionLedger,
  resolveConsentRetentionLedger,
  type ConsentRetentionLedger,
} from '../../lib/consent-retention.server';
import {
  CasConsentRetentionLedger,
  InMemoryConsentCasBackend,
  resolveCasConsentRetentionLedger,
  type ConsentCasBackend,
} from '../../lib/consent-retention-persistence.server';

function durableLedger(): ConsentRetentionLedger {
  return { ...createInMemoryConsentRetentionLedger(), kind: 'durable', durable: true };
}

function durableBackend(inner = new InMemoryConsentCasBackend()): ConsentCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function assertUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof ConsentRetentionUnavailableError &&
      err.status === 503 &&
      err.code === 'CONSENT_RETENTION_STORE_UNAVAILABLE',
  );
}

describe('consent-retention ledger durable boundary (lower-level factory)', () => {
  it('policy declares injected store required and no fallback, frozen', () => {
    assert.equal(CONSENT_RETENTION_POLICY.requiresInjectedStore, true);
    assert.equal(CONSENT_RETENTION_POLICY.fallbackStore, false);
    assert.equal(Object.isFrozen(CONSENT_RETENTION_POLICY), true);
  });

  it('missing store fails closed in every environment (no silent in-memory mint)', () => {
    for (const nodeEnv of ['production', 'development', 'test', undefined]) {
      assertUnavailable(() => resolveConsentRetentionLedger({ nodeEnv }));
    }
    assertUnavailable(() => resolveConsentRetentionLedger());
    assertUnavailable(() =>
      resolveConsentRetentionLedger({ env: { NODE_ENV: 'development' } }),
    );
    assertUnavailable(() =>
      resolveConsentRetentionLedger(null as unknown as undefined),
    );
  });

  it('explicitly injected in-memory store is returned as-is outside production', () => {
    const injected = createInMemoryConsentRetentionLedger();
    assert.equal(
      resolveConsentRetentionLedger({ nodeEnv: 'development', store: injected }),
      injected,
    );
    assert.equal(
      resolveConsentRetentionLedger({ env: { NODE_ENV: 'test' }, store: injected }),
      injected,
    );
  });

  it('requireDurable refuses in-memory store even outside production', () => {
    assertUnavailable(() =>
      resolveConsentRetentionLedger({
        nodeEnv: 'development',
        store: createInMemoryConsentRetentionLedger(),
        requireDurable: true,
      }),
    );
  });

  it('production refuses in-memory store; durable store passes production + requireDurable', () => {
    assertUnavailable(() =>
      resolveConsentRetentionLedger({
        nodeEnv: 'production',
        store: createInMemoryConsentRetentionLedger(),
      }),
    );
    const durable = durableLedger();
    assert.equal(
      resolveConsentRetentionLedger({
        nodeEnv: 'production',
        store: durable,
        requireDurable: true,
      }),
      durable,
    );
  });

  it('malformed injected store fails closed', () => {
    const base = createInMemoryConsentRetentionLedger();
    for (const store of [
      { ...base, kind: 'durable', durable: false },
      { ...base, kind: 'in-memory', durable: true },
      { ...base, kind: 'bogus', durable: false },
      { ...base, append: undefined },
      { ...base, verifyChain: 'nope' },
      { ...base, evaluateDeletionEligibility: undefined },
      null,
    ]) {
      assertUnavailable(() =>
        resolveConsentRetentionLedger({
          nodeEnv: 'development',
          store: store as unknown as ConsentRetentionLedger,
        }),
      );
    }
  });

  it('non-boolean requireDurable fails closed rather than being ignored', () => {
    assertUnavailable(() =>
      resolveConsentRetentionLedger({
        nodeEnv: 'development',
        store: createInMemoryConsentRetentionLedger(),
        requireDurable: 'yes' as unknown as boolean,
      }),
    );
  });

  it('conflicting nodeEnv/env declarations fail closed', () => {
    assertUnavailable(() =>
      resolveConsentRetentionLedger({
        nodeEnv: 'development',
        env: { NODE_ENV: 'production' },
        store: durableLedger(),
      }),
    );
  });
});

describe('CAS consent-retention ledger durable boundary (lower-level factory)', () => {
  it('missing backend fails closed in every environment (no silent in-memory mint)', () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'development' },
      { NODE_ENV: 'test' },
      {},
      { NODE_ENV: 'development', CLPA_CONSENT_STORE: 'firestore' },
    ]) {
      assertUnavailable(() => resolveCasConsentRetentionLedger({ env }));
    }
    assertUnavailable(() => resolveCasConsentRetentionLedger());
    assertUnavailable(() =>
      resolveCasConsentRetentionLedger(null as unknown as undefined),
    );
  });

  it('explicitly injected in-memory backend works outside production', async () => {
    const ledger = resolveCasConsentRetentionLedger({
      backend: new InMemoryConsentCasBackend(),
      env: { NODE_ENV: 'development' },
    });
    assert.equal(ledger.kind, 'in-memory');
    assert.equal(ledger.durable, false);
    assert.deepEqual(await ledger.list(), []);
  });

  it('requireDurable refuses in-memory backend outside production (resolver + constructor)', () => {
    assertUnavailable(() =>
      resolveCasConsentRetentionLedger({
        backend: new InMemoryConsentCasBackend(),
        env: { NODE_ENV: 'development' },
        requireDurable: true,
      }),
    );
    assertUnavailable(
      () =>
        new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), {
          env: { NODE_ENV: 'development' },
          requireDurable: true,
        }),
    );
  });

  it('durable backend passes production + requireDurable', () => {
    const ledger = resolveCasConsentRetentionLedger({
      backend: durableBackend(),
      env: { NODE_ENV: 'production' },
      requireDurable: true,
    });
    assert.equal(ledger.kind, 'durable');
    assert.equal(ledger.durable, true);
  });

  it('malformed backend / non-boolean requireDurable fail closed', () => {
    const base = durableBackend();
    for (const backend of [
      { ...base, kind: 'bogus', durable: false },
      { ...base, kind: 'durable', durable: false },
      { ...base, read: undefined },
      null,
    ]) {
      assertUnavailable(() =>
        resolveCasConsentRetentionLedger({
          backend: backend as unknown as ConsentCasBackend,
          env: { NODE_ENV: 'development' },
        }),
      );
    }
    assertUnavailable(() =>
      resolveCasConsentRetentionLedger({
        backend: durableBackend(),
        env: { NODE_ENV: 'development' },
        requireDurable: 'yes' as unknown as boolean,
      }),
    );
    assertUnavailable(
      () =>
        new CasConsentRetentionLedger(durableBackend(), {
          requireDurable: 1 as unknown as boolean,
        }),
    );
  });
});

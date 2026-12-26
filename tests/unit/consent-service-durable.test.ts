import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_SERVICE_POLICY,
  createConsentService,
  type ConsentServiceLedger,
} from '../../lib/consent-service.server';
import {
  CasConsentRetentionLedger,
  InMemoryConsentCasBackend,
  type ConsentCasBackend,
} from '../../lib/consent-retention-persistence.server';
import { ConsentRetentionUnavailableError } from '../../lib/consent-retention.server';

function durable(inner = new InMemoryConsentCasBackend()): ConsentCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

describe('consent service injection discipline (no default/fallback store)', () => {
  it('policy declares injected-only, no fallback store', () => {
    assert.equal(CONSENT_SERVICE_POLICY.requiresInjectedBackend, true);
    assert.equal(CONSENT_SERVICE_POLICY.fallbackStore, false);
    assert.ok(Object.isFrozen(CONSENT_SERVICE_POLICY));
  });

  it('no injected backend or ledger fails closed in every environment', () => {
    for (const env of [
      undefined,
      { NODE_ENV: 'development' },
      { NODE_ENV: 'test' },
      { NODE_ENV: 'production' },
    ]) {
      assert.throws(
        () => createConsentService(env ? { env } : {}),
        ConsentRetentionUnavailableError,
        JSON.stringify(env),
      );
    }
  });

  it('backend and ledger together are ambiguous and refused', () => {
    const backend = new InMemoryConsentCasBackend();
    const ledger = new CasConsentRetentionLedger(backend);
    assert.throws(
      () => createConsentService({ backend, ledger }),
      ConsentRetentionUnavailableError,
    );
  });

  it('CAS tuning without a backend is refused, not silently ignored', () => {
    const ledger = new CasConsentRetentionLedger(new InMemoryConsentCasBackend());
    for (const tuning of [{ maxAttempts: 2 }, { maxEvents: 10 }, { ledgerId: 'x' }]) {
      assert.throws(
        () => createConsentService({ ledger, ...tuning }),
        ConsentRetentionUnavailableError,
        JSON.stringify(tuning),
      );
    }
  });

  it('requireDurable refuses in-memory backend and ledger outside production', () => {
    assert.throws(
      () =>
        createConsentService({
          backend: new InMemoryConsentCasBackend(),
          requireDurable: true,
          env: { NODE_ENV: 'development' },
        }),
      ConsentRetentionUnavailableError,
    );
    const ledger = new CasConsentRetentionLedger(new InMemoryConsentCasBackend());
    assert.throws(
      () =>
        createConsentService({
          ledger,
          requireDurable: true,
          env: { NODE_ENV: 'development' },
        }),
      ConsentRetentionUnavailableError,
    );
  });

  it('requireDurable accepts a durable backend and records through it', async () => {
    const svc = createConsentService({
      backend: durable(),
      requireDurable: true,
      env: { NODE_ENV: 'development' },
    });
    assert.equal(svc.kind, 'durable');
    assert.equal(svc.durable, true);
    const r = await svc.recordConsent({
      uid: 'user-1',
      purpose: 'account',
      occurredAt: '2026-12-26T00:00:00.000Z',
    });
    assert.equal(r.outcome, 'recorded');
    assert.equal(r.deletionPerformed, false);
  });

  it('explicit in-memory injection still works in preview without requireDurable', async () => {
    const svc = createConsentService({
      backend: new InMemoryConsentCasBackend(),
      env: { NODE_ENV: 'development' },
    });
    assert.equal(svc.kind, 'in-memory');
    assert.equal(svc.durable, false);
    const s = await svc.getConsentStatus({ uid: 'user-1', purpose: 'account' });
    assert.equal(s.status, 'missing');
    assert.equal(s.allowed, false);
  });

  it('malformed injected ledger fails closed', () => {
    const bogus = { kind: 'durable', durable: true } as unknown as ConsentServiceLedger;
    assert.throws(
      () => createConsentService({ ledger: bogus, requireDurable: true }),
      ConsentRetentionUnavailableError,
    );
    const inconsistent = {
      kind: 'in-memory',
      durable: true,
      append: async () => { throw new Error('unreachable'); },
      list: async () => [],
      verifyChain: async () => ({ ok: true, eventCount: 0, failureCount: 0 }),
    } as unknown as ConsentServiceLedger;
    assert.throws(
      () => createConsentService({ ledger: inconsistent }),
      ConsentRetentionUnavailableError,
    );
  });
});

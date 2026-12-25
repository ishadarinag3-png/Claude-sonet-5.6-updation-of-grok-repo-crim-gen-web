import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInMemoryAuditLogStore,
  verifyAuditChain,
  type AuditLogStore,
} from '../../lib/audit-log.server';
import {
  CasSessionRevocationStore,
  InMemorySessionRevocationCasBackend,
  sessionRevocationUidHash,
} from '../../lib/session-revocation-persistence.server';
import { InMemorySessionRevocationStore } from '../../lib/session-revocation.server';
import {
  RevocationIssuanceDeniedError,
  RevocationIssuanceUnavailableError,
  RevocationIssuanceValidationError,
  issueSessionRevocation,
  type RevocationActorVerifier,
  type RevocationIssuanceStore,
} from '../../lib/session-revocation-issuance.server';

const NOW = 1_800_000_000;
const TARGET = 'target-user-uid-123';
const ACTOR = 'actor-owner-uid-456';

const ownerVerifier: RevocationActorVerifier = async () => ({
  authorised: true,
  role: 'owner',
});
const delegatedVerifier: RevocationActorVerifier = async () => ({
  authorised: true,
  role: 'delegated-admin',
});

function casStore(): CasSessionRevocationStore {
  return new CasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
    nowSeconds: NOW,
    env: {},
  });
}

function base(overrides: Record<string, unknown> = {}) {
  return {
    actorUid: ACTOR,
    scope: 'uid' as const,
    targetUid: TARGET,
    revokedBeforeSeconds: NOW,
    reasonCode: 'compromised-credential' as const,
    idempotencyKey: 'incident-2026-0001',
    nowSeconds: NOW,
    verifyActor: ownerVerifier,
    ...overrides,
  };
}

describe('session revocation issuance (authorised, audited, fail-closed)', () => {
  it('owner per-uid issuance writes intent+completion audit and watermark', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    const result = await issueSessionRevocation(base(), { store, auditStore: audit });
    assert.deepEqual(result, {
      requestedCount: 1,
      issuedCount: 1,
      alreadyIssuedCount: 0,
      auditEntryCount: 2,
    });
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), NOW);
    const entries = await audit.list();
    assert.equal(entries.length, 2);
    assert.equal(verifyAuditChain(entries).ok, true);
    assert.deepEqual(
      entries.map((e) => e.action),
      ['session.revocation.intent', 'session.revocation.issued'],
    );
  });

  it('audit and alert payloads carry hashed uid only, never raw uid/PII', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    const alerts: unknown[] = [];
    await issueSessionRevocation(base(), {
      store,
      auditStore: audit,
      alertHook: (alert) => {
        alerts.push(alert);
      },
    });
    const serialised = JSON.stringify({ entries: await audit.list(), alerts });
    assert.ok(!serialised.includes(TARGET), 'raw target uid leaked');
    assert.ok(!serialised.includes(ACTOR), 'raw actor uid leaked');
    assert.ok(serialised.includes(sessionRevocationUidHash(TARGET)));
    assert.equal(alerts.length, 1);
  });

  it('audit intent failure prevents issuance entirely', async () => {
    const store = casStore();
    const audit: AuditLogStore = {
      kind: 'in-memory',
      durable: false,
      append: async () => {
        throw new Error('audit down');
      },
      list: async () => [],
      headHash: async () => '0'.repeat(64),
    };
    await assert.rejects(
      issueSessionRevocation(base(), { store, auditStore: audit }),
      RevocationIssuanceUnavailableError,
    );
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), null);
  });

  it('completion audit failure does not silently succeed; idempotent retry completes', async () => {
    const store = casStore();
    const inner = createInMemoryAuditLogStore();
    let appends = 0;
    const flaky: AuditLogStore = {
      kind: 'in-memory',
      durable: false,
      append: async (input) => {
        appends += 1;
        if (appends === 2) throw new Error('audit down mid-issuance');
        return inner.append(input);
      },
      list: () => inner.list(),
      headHash: () => inner.headHash(),
    };
    await assert.rejects(
      issueSessionRevocation(base(), { store, auditStore: flaky }),
      RevocationIssuanceUnavailableError,
    );
    // Revocation itself is monotonic/safe-direction and already effective.
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), NOW);
    const retry = await issueSessionRevocation(base(), { store, auditStore: flaky });
    assert.equal(retry.issuedCount + retry.alreadyIssuedCount, 1);
    assert.equal((await inner.list()).length, 2);
    assert.equal(verifyAuditChain(await inner.list()).ok, true);
  });

  it('idempotent re-issue with same key returns already-issued, no new audit entries', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    await issueSessionRevocation(base(), { store, auditStore: audit });
    const again = await issueSessionRevocation(base(), { store, auditStore: audit });
    assert.deepEqual(again, {
      requestedCount: 1,
      issuedCount: 0,
      alreadyIssuedCount: 1,
      auditEntryCount: 0,
    });
    assert.equal((await audit.list()).length, 2);
  });

  it('same idempotency key with different parameters is refused', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    await issueSessionRevocation(base(), { store, auditStore: audit });
    await assert.rejects(
      issueSessionRevocation(base({ revokedBeforeSeconds: NOW + 60 }), {
        store,
        auditStore: audit,
      }),
      RevocationIssuanceValidationError,
    );
  });

  it('unauthorised / malformed / throwing verifier fails closed, no issuance, denial audited', async () => {
    for (const verifyActor of [
      async () => ({ authorised: false, role: 'owner' as const }),
      async () => ({ authorised: true, role: 'user' as const }),
      async () => {
        throw new Error('verifier down');
      },
      async () => null as never,
    ]) {
      const store = casStore();
      const audit = createInMemoryAuditLogStore();
      await assert.rejects(
        issueSessionRevocation(base({ verifyActor }), { store, auditStore: audit }),
        RevocationIssuanceDeniedError,
      );
      assert.equal(await store.getRevokedBeforeSeconds(TARGET), null);
      const entries = await audit.list();
      assert.equal(entries.length, 1);
      assert.equal(entries[0].outcome, 'denied');
    }
  });

  it('delegated-admin may revoke per-uid but never global; owner may revoke global', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    const perUid = await issueSessionRevocation(base({ verifyActor: delegatedVerifier }), {
      store,
      auditStore: audit,
    });
    assert.equal(perUid.issuedCount, 1);
    await assert.rejects(
      issueSessionRevocation(
        base({
          verifyActor: delegatedVerifier,
          scope: 'global',
          targetUid: undefined,
          idempotencyKey: 'incident-2026-global-denied',
        }),
        { store, auditStore: audit },
      ),
      RevocationIssuanceDeniedError,
    );
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), null);
    const global = await issueSessionRevocation(
      base({ scope: 'global', targetUid: undefined, idempotencyKey: 'incident-2026-global' }),
      { store, auditStore: audit },
    );
    assert.equal(global.issuedCount, 1);
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), NOW);
    assert.equal(await store.getRevokedBeforeSeconds('any-other-user'), NOW);
  });

  it('global issuance fails closed when store lacks global support', async () => {
    const store = new InMemorySessionRevocationStore() as RevocationIssuanceStore;
    const audit = createInMemoryAuditLogStore();
    await assert.rejects(
      issueSessionRevocation(base({ scope: 'global', targetUid: undefined }), {
        store,
        auditStore: audit,
      }),
      RevocationIssuanceUnavailableError,
    );
    assert.equal((await audit.list()).length, 0);
  });

  it('free-text reason, bad uid, far-future watermark and bad key are validation errors', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    for (const overrides of [
      { reasonCode: 'because I said so, email me at x@y.z' },
      { targetUid: '' },
      { targetUid: 'x'.repeat(129) },
      { revokedBeforeSeconds: NOW + 86_400 },
      { revokedBeforeSeconds: 0 },
      { idempotencyKey: 'has spaces and @pii' },
      { actorUid: '' },
    ]) {
      await assert.rejects(
        issueSessionRevocation(base(overrides), { store, auditStore: audit }),
        RevocationIssuanceValidationError,
      );
    }
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), null);
    assert.equal((await audit.list()).length, 0);
  });

  it('production requires durable store and durable audit', async () => {
    const store = casStore();
    const audit = createInMemoryAuditLogStore();
    await assert.rejects(
      issueSessionRevocation(base(), { store, auditStore: audit, production: true }),
      RevocationIssuanceUnavailableError,
    );
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), null);
    assert.equal((await audit.list()).length, 0);
  });

  it('already-covered watermark counts as already-issued, still audited', async () => {
    const store = casStore();
    await store.revokeSessionsIssuedBefore(TARGET, NOW + 10);
    const audit = createInMemoryAuditLogStore();
    const result = await issueSessionRevocation(base(), { store, auditStore: audit });
    assert.equal(result.issuedCount, 0);
    assert.equal(result.alreadyIssuedCount, 1);
    assert.equal(result.auditEntryCount, 2);
    assert.equal(await store.getRevokedBeforeSeconds(TARGET), NOW + 10);
  });

  it('store failure after intent is reported, failure audited, no success claimed', async () => {
    const audit = createInMemoryAuditLogStore();
    const store: RevocationIssuanceStore = {
      kind: 'in-memory',
      durable: false,
      getRevokedBeforeSeconds: async () => null,
      revokeSessionsIssuedBefore: async () => {
        throw new Error('store down');
      },
    };
    await assert.rejects(
      issueSessionRevocation(base(), { store, auditStore: audit }),
      RevocationIssuanceUnavailableError,
    );
    const entries = await audit.list();
    assert.deepEqual(
      entries.map((e) => [e.action, e.outcome]),
      [
        ['session.revocation.intent', 'success'],
        ['session.revocation.issued', 'failure'],
      ],
    );
  });
});

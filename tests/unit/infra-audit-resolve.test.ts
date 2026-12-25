import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordGovernanceAudit,
  resetPreviewGovernanceAuditStore,
  resolveGovernanceAuditStore,
  verifyGovernanceAuditChain,
  withGovernanceAudit,
} from '../../lib/audit-wire.server';
import {
  AuditLogUnavailableError,
  createInMemoryAuditLogStore,
} from '../../lib/audit-log.server';
import {
  InMemoryAuditLogCasBackend,
  type AuditLogCasBackend,
  type AuditLogEnvelope,
} from '../../lib/audit-log-persistence.server';

const descriptor = {
  actorRef: 'owner-uid-secret-value',
  action: 'governance.review.evaluate',
  entityType: 'contentRevision',
  entityId: 'revision-001',
  summary: 'Evaluated editorial review decision',
};

/** Durable-declaring CAS backend over in-memory map (test double only). */
function durableBackend(): AuditLogCasBackend {
  const inner = new InMemoryAuditLogCasBackend();
  return {
    kind: 'durable',
    durable: true,
    read: (key: string) => inner.read(key),
    compareAndSwap: (
      key: string,
      expectedVersion: number | null,
      next: AuditLogEnvelope,
    ) => inner.compareAndSwap(key, expectedVersion, next),
  };
}

describe('CAS audit persistence composition into governance wiring', () => {
  it('production with injected durable CAS backend records and verifies', async () => {
    const casBackend = durableBackend();
    const entry = await recordGovernanceAudit(descriptor, {
      env: { NODE_ENV: 'production' },
      casBackend,
    });
    assert.equal(entry.seq, 0);
    assert.ok(!JSON.stringify(entry).includes('owner-uid-secret-value'));
    // A fresh resolution over the same backend sees the persisted chain.
    const verification = await verifyGovernanceAuditChain({
      env: { NODE_ENV: 'production' },
      casBackend,
    });
    assert.equal(verification.ok, true);
    assert.equal(verification.length, 1);
  });

  it('production without any backend still refuses (no silent in-memory)', async () => {
    let workRan = false;
    await assert.rejects(
      withGovernanceAudit(
        descriptor,
        async () => {
          workRan = true;
          return 'done';
        },
        { env: { NODE_ENV: 'production', CLPA_AUDIT_LOG_STORE: 'cas' } },
      ),
      (error: unknown) =>
        error instanceof AuditLogUnavailableError && error.status === 503,
    );
    assert.equal(workRan, false);
  });

  it('production with non-durable CAS backend refuses before work', async () => {
    let workRan = false;
    await assert.rejects(
      withGovernanceAudit(
        descriptor,
        async () => {
          workRan = true;
          return 'done';
        },
        {
          env: { NODE_ENV: 'production' },
          casBackend: new InMemoryAuditLogCasBackend(),
        },
      ),
      AuditLogUnavailableError,
    );
    assert.equal(workRan, false);
  });

  it('dev/test with non-durable CAS backend persists chain in backend', async () => {
    const casBackend = new InMemoryAuditLogCasBackend();
    const first = await recordGovernanceAudit(descriptor, {
      env: { NODE_ENV: 'test' },
      casBackend,
    });
    const second = await recordGovernanceAudit(
      { ...descriptor, entityId: 'revision-002' },
      { env: { NODE_ENV: 'test' }, casBackend },
    );
    assert.equal(second.seq, 1);
    assert.equal(second.prevHash, first.entryHash);
    const store = resolveGovernanceAuditStore({
      env: { NODE_ENV: 'test' },
      casBackend,
    });
    assert.equal(store.durable, false);
    assert.equal(store.kind, 'in-memory');
  });

  it('dev/test without backend keeps preview in-memory chain', async () => {
    resetPreviewGovernanceAuditStore();
    const store = resolveGovernanceAuditStore({ env: { NODE_ENV: 'test' } });
    assert.equal(store.kind, 'in-memory');
    assert.equal(store.durable, false);
    resetPreviewGovernanceAuditStore();
  });

  it('ambiguous durableStore + casBackend config fails closed', () => {
    assert.throws(
      () =>
        resolveGovernanceAuditStore({
          env: { NODE_ENV: 'test' },
          durableStore: createInMemoryAuditLogStore(),
          casBackend: durableBackend(),
        }),
      AuditLogUnavailableError,
    );
  });

  it('casStoreOptions without a backend fails closed', () => {
    assert.throws(
      () =>
        resolveGovernanceAuditStore({
          env: { NODE_ENV: 'test' },
          casStoreOptions: { chainId: 'admin' },
        }),
      AuditLogUnavailableError,
    );
  });

  it('malformed CAS backend fails closed, never falls back', () => {
    assert.throws(
      () =>
        resolveGovernanceAuditStore({
          env: { NODE_ENV: 'test' },
          casBackend: {} as AuditLogCasBackend,
        }),
      AuditLogUnavailableError,
    );
  });
});

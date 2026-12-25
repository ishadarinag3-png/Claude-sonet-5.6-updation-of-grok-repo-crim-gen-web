import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GovernanceAuditError,
  auditDescriptorForRequest,
  recordGovernanceAudit,
  resetPreviewGovernanceAuditStore,
  resolveGovernanceAuditStore,
  verifyGovernanceAuditChain,
  withGovernanceAudit,
} from '../../lib/audit-wire.server';
import {
  AuditLogUnavailableError,
  createInMemoryAuditLogStore,
  verifyAuditChain,
} from '../../lib/audit-log.server';
import { ownerGate } from '../../lib/professional-gate.server';

const descriptor = {
  actorRef: 'owner-uid-secret-value',
  action: 'governance.review.evaluate',
  entityType: 'contentRevision',
  entityId: 'revision-001',
  summary: 'Evaluated editorial review decision',
};

describe('audit hash-chain wiring into admin/governance server paths', () => {
  it('production without a durable adapter fails closed before work runs', async () => {
    let workRan = false;
    await assert.rejects(
      withGovernanceAudit(
        descriptor,
        async () => {
          workRan = true;
          return 'done';
        },
        { env: { NODE_ENV: 'production' } },
      ),
      (error: unknown) =>
        error instanceof AuditLogUnavailableError && error.status === 503,
    );
    assert.equal(workRan, false);
    // Naming a store in env text never enables one.
    assert.throws(
      () =>
        resolveGovernanceAuditStore({
          env: { NODE_ENV: 'production', CLPA_AUDIT_LOG_STORE: 'firestore' },
        }),
      AuditLogUnavailableError,
    );
    // A non-durable injected store is refused in production too.
    assert.throws(
      () =>
        resolveGovernanceAuditStore({
          env: { NODE_ENV: 'production' },
          durableStore: createInMemoryAuditLogStore(),
        }),
      AuditLogUnavailableError,
    );
  });

  it('preview chain persists across calls, verifies, and never stores raw actor', async () => {
    resetPreviewGovernanceAuditStore();
    const first = await recordGovernanceAudit(descriptor, {
      env: { NODE_ENV: 'test' },
    });
    const second = await withGovernanceAudit(
      { ...descriptor, action: 'governance.report.compile', entityId: 'report-001' },
      async () => ({ ok: true }),
      { env: { NODE_ENV: 'test' } },
    );
    assert.equal(second.result.ok, true);
    assert.equal(second.entry.seq, 1);
    assert.equal(second.entry.prevHash, first.entryHash);
    const verification = await verifyGovernanceAuditChain({
      env: { NODE_ENV: 'test' },
    });
    assert.equal(verification.ok, true);
    assert.equal(verification.length, 2);
    assert.ok(!JSON.stringify(second.entry).includes('owner-uid-secret-value'));
    resetPreviewGovernanceAuditStore();
  });

  it('work failure appends a failure entry and rethrows the original error', async () => {
    const store = createInMemoryAuditLogStore();
    const durable = { ...store, kind: 'durable' as const, durable: true };
    await assert.rejects(
      withGovernanceAudit(
        descriptor,
        async () => {
          throw new Error('review engine exploded');
        },
        { env: { NODE_ENV: 'production' }, durableStore: durable },
      ),
      /review engine exploded/,
    );
    const entries = await store.list();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].outcome, 'failure');
    assert.equal(verifyAuditChain(entries).ok, true);
  });

  it('success result is withheld when the audit append fails', async () => {
    const broken = {
      kind: 'durable' as const,
      durable: true,
      append: async () => {
        throw new Error('store down');
      },
      list: async () => [],
      headHash: async () => '0'.repeat(64),
    };
    await assert.rejects(
      withGovernanceAudit(descriptor, async () => 'secret-result', {
        env: { NODE_ENV: 'production' },
        durableStore: broken,
      }),
      (error: unknown) =>
        error instanceof GovernanceAuditError && error.status === 503,
    );
  });

  it('request descriptor is route-scoped and identifier-safe', () => {
    const req = new Request('http://localhost/api/verification-audit?x=1', {
      method: 'POST',
    });
    const derived = auditDescriptorForRequest(req, 'owner-uid');
    assert.equal(derived.action, 'owner.gate');
    assert.equal(derived.entityType, 'adminRoute');
    assert.equal(derived.entityId, 'api-verification-audit');
    assert.equal(derived.metadata.method, 'POST');
    assert.ok(!JSON.stringify(derived).includes('x=1'));
  });

  it('ownerGate records denied attempts and still denies unauthenticated callers', async () => {
    resetPreviewGovernanceAuditStore();
    const req = new Request('http://localhost/api/verification-audit', {
      method: 'POST',
    });
    const denied = await ownerGate(req);
    assert.equal(denied?.status, 401);
    const verification = await verifyGovernanceAuditChain({
      env: { NODE_ENV: 'test' },
    });
    assert.equal(verification.ok, true);
    assert.equal(verification.length, 1);
    resetPreviewGovernanceAuditStore();
  });

  it('governance route and gate are wired to the hash chain in source', () => {
    const gate = fs.readFileSync(
      path.join(process.cwd(), 'lib/professional-gate.server.ts'),
      'utf8',
    );
    assert.match(gate, /recordGovernanceAudit/);
    assert.match(gate, /fail-closed|fail closed/i);
    const route = fs.readFileSync(
      path.join(process.cwd(), 'app/api/verification-audit/route.ts'),
      'utf8',
    );
    assert.match(route, /withGovernanceAudit/);
    assert.match(route, /governance\.review\.evaluate/);
    assert.match(route, /governance\.report\.compile/);
  });
});

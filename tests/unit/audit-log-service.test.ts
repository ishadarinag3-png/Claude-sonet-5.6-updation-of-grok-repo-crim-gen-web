import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryAuditLogCasBackend,
  auditLogChainKey,
  type AuditLogCasBackend,
} from '../../lib/audit-log-persistence.server';
import {
  AuditLogUnavailableError,
  createInMemoryAuditLogStore,
  type AuditLogStore,
} from '../../lib/audit-log.server';
import {
  AUDIT_LOG_SERVICE_POLICY,
  AuditLogService,
  createAuditLogService,
} from '../../lib/audit-log-service.server';

// Interface-only service tests over synthetic fixtures. No live
// backend, route wiring, external anchoring or owner-approved
// retention policy exists; Gate 0 remains open, Level A remains 0,
// payments/external AI remain OFF, rules remain undeployed.

const T = '2026-12-26T00:00:00.000Z';
const input = (eventId: string, extra: object = {}) => ({
  eventId,
  occurredAt: T,
  actorRef: 'actor-secret@example.com',
  action: 'admin.role.grant',
  entityType: 'user',
  entityId: 'user-42',
  summary: 'granted role, contact actor-secret@example.com',
  metadata: { password: 'hunter2', note: 'ok' },
  ...extra,
});

function durable(inner = new InMemoryAuditLogCasBackend()): AuditLogCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

describe('audit log service construction', () => {
  it('requires an injected backend or store; no live/env/preview fallback', () => {
    assert.throws(() => createAuditLogService(), AuditLogUnavailableError);
    assert.throws(() => createAuditLogService({}), AuditLogUnavailableError);
    assert.throws(
      () => createAuditLogService({ backend: {} as never }),
      AuditLogUnavailableError,
    );
    assert.throws(
      () => createAuditLogService({ store: { kind: 'in-memory', durable: false } as never }),
      AuditLogUnavailableError,
    );
  });

  it('refuses ambiguous backend+store and tuning without a backend', () => {
    const backend = new InMemoryAuditLogCasBackend();
    const store = createInMemoryAuditLogStore();
    assert.throws(() => createAuditLogService({ backend, store }), AuditLogUnavailableError);
    assert.throws(() => createAuditLogService({ store, chainId: 'x' }), AuditLogUnavailableError);
    assert.throws(() => createAuditLogService({ maxAttempts: 2 }), AuditLogUnavailableError);
  });

  it('refuses kind/durable mismatch, requireDurable and production on volatile state', () => {
    const inner = createInMemoryAuditLogStore();
    const mismatched: AuditLogStore = { ...inner, kind: 'durable', durable: false };
    assert.throws(() => createAuditLogService({ store: mismatched }), AuditLogUnavailableError);
    assert.throws(
      () => createAuditLogService({ backend: new InMemoryAuditLogCasBackend(), requireDurable: true }),
      AuditLogUnavailableError,
    );
    assert.throws(
      () =>
        createAuditLogService({
          backend: new InMemoryAuditLogCasBackend(),
          env: { NODE_ENV: 'production' },
        }),
      AuditLogUnavailableError,
    );
    assert.throws(
      () => createAuditLogService({ store: inner, env: { NODE_ENV: 'production' } }),
      AuditLogUnavailableError,
    );
    const ok = createAuditLogService({
      backend: durable(),
      requireDurable: true,
      env: { NODE_ENV: 'production' },
    });
    assert.equal(ok.kind, 'durable');
    assert.equal(ok.durable, true);
  });

  it('exposes a frozen preview policy and no delete/anchor path', () => {
    const service = createAuditLogService({ backend: new InMemoryAuditLogCasBackend() });
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
    assert.equal(AUDIT_LOG_SERVICE_POLICY.ownerApproved, false);
    assert.equal(AUDIT_LOG_SERVICE_POLICY.externalAnchoringEnabled, false);
    assert.equal(AUDIT_LOG_SERVICE_POLICY.liveBackendWired, false);
    assert.equal(AUDIT_LOG_SERVICE_POLICY.routeWired, false);
    assert.equal(AUDIT_LOG_SERVICE_POLICY.deletionEnabled, false);
    assert.ok(Object.isFrozen(AUDIT_LOG_SERVICE_POLICY));
    for (const name of ['delete', 'remove', 'clear', 'reset', 'anchor', 'publishCheckpoint']) {
      assert.equal(name in service, false, name);
    }
  });
});

describe('audit log service recording', () => {
  it('records via CAS persistence, counts-only frozen output, no actor/secret/hash echoed', async () => {
    const backend = new InMemoryAuditLogCasBackend();
    const service = createAuditLogService({ backend });
    assert.deepEqual(await service.summary(), {
      eventCount: 0,
      byOutcome: { success: 0, denied: 0, failure: 0 },
      chainOk: true,
      deletionPerformed: false,
    });
    const first = await service.recordEvent(input('evt-1'));
    assert.deepEqual(first, {
      outcome: 'recorded',
      seq: 0,
      eventOutcome: 'success',
      eventCount: 1,
      chainOk: true,
      deletionPerformed: false,
    });
    assert.ok(Object.isFrozen(first));
    const second = await service.recordEvent(input('evt-2', { outcome: 'denied' }));
    assert.equal(second.seq, 1);
    assert.equal(second.eventCount, 2);
    const summary = await service.summary();
    assert.deepEqual(summary.byOutcome, { success: 1, denied: 1, failure: 0 });
    assert.ok(Object.isFrozen(summary));
    assert.ok(Object.isFrozen(summary.byOutcome));
    const out = JSON.stringify([first, second, summary]);
    for (const leak of ['actor-secret', 'hunter2', 'evt-1', 'user-42']) {
      assert.ok(!out.includes(leak), leak);
    }
    const raw = JSON.stringify(await backend.read(auditLogChainKey()));
    assert.ok(!raw.includes('actor-secret@example.com'));
    assert.ok(!raw.includes('hunter2'));
    // A fresh service over the same backend sees the persisted chain.
    const restarted = createAuditLogService({ backend });
    assert.equal((await restarted.summary()).eventCount, 2);
    assert.deepEqual(await restarted.verifyChain(), {
      ok: true,
      eventCount: 2,
      failureCount: 0,
      deletionPerformed: false,
    });
  });

  it('concurrent records extend one chain without forking (bounded CAS retry)', async () => {
    const service = createAuditLogService({ backend: new InMemoryAuditLogCasBackend() });
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => service.recordEvent(input(`evt-c${i}`))),
    );
    assert.deepEqual(
      results.map((r) => r.seq).sort((a, b) => a - b),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    assert.equal((await service.verifyChain()).ok, true);
    assert.equal((await service.summary()).eventCount, 8);
  });

  it('caller input errors propagate and write nothing', async () => {
    const service = createAuditLogService({ backend: new InMemoryAuditLogCasBackend() });
    await service.recordEvent(input('evt-1'));
    await assert.rejects(() => service.recordEvent(input('evt-1')), /Duplicate audit eventId/);
    await assert.rejects(
      () => service.recordEvent(input('evt-2', { entityId: 'a@b.example' })),
      /entityId is invalid/,
    );
    await assert.rejects(
      () => service.recordEvent(input('evt-3', { occurredAt: '2026-12-25T00:00:00.000Z' })),
      /backdated/,
    );
    assert.equal((await service.summary()).eventCount, 1);
  });

  it('fails closed on a corrupt stored record and on persistent CAS contention', async () => {
    const backend = new InMemoryAuditLogCasBackend();
    backend.seedRawForTests(auditLogChainKey(), { schemaVersion: 1, bogus: true });
    const corrupt = createAuditLogService({ backend });
    await assert.rejects(() => corrupt.summary(), AuditLogUnavailableError);
    await assert.rejects(() => corrupt.recordEvent(input('evt-1')), AuditLogUnavailableError);

    const inner = new InMemoryAuditLogCasBackend();
    const contended: AuditLogCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    const service = createAuditLogService({ backend: contended, maxAttempts: 2 });
    await assert.rejects(() => service.recordEvent(input('evt-1')), AuditLogUnavailableError);
    assert.equal(await inner.read(auditLogChainKey()), null);
  });

  it('never trusts a fabricating injected store: invalid chain or append result fails closed', async () => {
    const lyingList: AuditLogStore = {
      kind: 'in-memory',
      durable: false,
      append: async () => {
        throw new Error('unreachable');
      },
      list: async () =>
        [
          {
            version: 1, seq: 0, eventId: 'evt-x', occurredAt: T,
            actorFingerprint: 'a'.repeat(64), action: 'admin.role.grant',
            entityType: 'user', entityId: 'user-42', outcome: 'success',
            summary: '', metadata: null,
            prevHash: '0'.repeat(64), entryHash: 'b'.repeat(64),
          },
        ] as never,
      headHash: async () => 'b'.repeat(64),
    };
    const service = new AuditLogService({ store: lyingList });
    await assert.rejects(() => service.summary(), AuditLogUnavailableError);
    await assert.rejects(() => service.verifyChain(), AuditLogUnavailableError);

    const inner = createInMemoryAuditLogStore();
    const lyingAppend: AuditLogStore = {
      kind: 'in-memory',
      durable: false,
      append: async (i) => ({ ...(await inner.append(i)), seq: 99 }),
      list: () => inner.list(),
      headHash: () => inner.headHash(),
    };
    await assert.rejects(
      () => createAuditLogService({ store: lyingAppend }).recordEvent(input('evt-1')),
      AuditLogUnavailableError,
    );
  });

  it('chainId isolates chains and maxEntries cap fails closed', async () => {
    const backend = new InMemoryAuditLogCasBackend();
    const a = createAuditLogService({ backend, chainId: 'chain-a', maxEntries: 1 });
    const b = createAuditLogService({ backend, chainId: 'chain-b' });
    await a.recordEvent(input('evt-1'));
    await assert.rejects(() => a.recordEvent(input('evt-2')), AuditLogUnavailableError);
    assert.equal((await b.summary()).eventCount, 0);
    await b.recordEvent(input('evt-1'));
    assert.equal((await b.summary()).eventCount, 1);
  });
});

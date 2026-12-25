import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasAuditLogStore,
  InMemoryAuditLogCasBackend,
  auditLogChainKey,
  parseAuditLogEnvelope,
  type AuditLogCasBackend,
} from '../../lib/audit-log-persistence.server';
import {
  AUDIT_LOG_GENESIS_HASH,
  AuditLogUnavailableError,
  resolveAuditLogStore,
  verifyAuditChain,
} from '../../lib/audit-log.server';

const T = '2026-12-26T00:00:00.000Z';
const input = (eventId: string, extra: object = {}) => ({
  eventId,
  occurredAt: T,
  actorRef: 'owner-secret@example.com',
  action: 'admin.role.grant',
  entityType: 'user',
  entityId: 'user-42',
  summary: 'granted role, contact owner-secret@example.com token=abc123',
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

async function assertUnavailable(p: Promise<unknown>): Promise<Error> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof AuditLogUnavailableError, `expected unavailable, got ${String(e)}`);
    assert.equal((e as AuditLogUnavailableError).status, 503);
    assert.ok(!e.message.includes('owner-secret'), 'must not echo actor/PII');
    return e;
  }
  assert.fail('expected AuditLogUnavailableError');
}

describe('CAS audit-log persistence', () => {
  it('append round-trips, survives new wrapper, verifies chain, stores no raw actor/secret', async () => {
    const backend = new InMemoryAuditLogCasBackend();
    const store = new CasAuditLogStore(backend);
    assert.equal(await store.headHash(), AUDIT_LOG_GENESIS_HASH);
    assert.deepEqual(await store.list(), []);
    const a = await store.append(input('evt-1'));
    const b = await store.append(input('evt-2'));
    assert.equal(a.seq, 0);
    assert.equal(b.seq, 1);
    assert.equal(b.prevHash, a.entryHash);
    const restarted = new CasAuditLogStore(backend);
    const entries = await restarted.list();
    assert.equal(entries.length, 2);
    assert.equal(verifyAuditChain(entries).ok, true);
    assert.equal(await restarted.headHash(), b.entryHash);
    const raw = JSON.stringify(await backend.read(auditLogChainKey()));
    assert.ok(!raw.includes('owner-secret@example.com'));
    assert.ok(!raw.includes('hunter2'));
    assert.ok(!raw.includes('abc123'));
    const env = parseAuditLogEnvelope(await backend.read(auditLogChainKey()));
    assert.equal(env.version, 2);
    assert.equal(env.headHash, b.entryHash);
    assert.equal(env.entries.length, 2);
  });

  it('durable-declaring backend is accepted by resolveAuditLogStore in production; in-memory refused', async () => {
    const store = new CasAuditLogStore(durable(), { env: { NODE_ENV: 'production' } });
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    assert.equal(resolveAuditLogStore({ env: { NODE_ENV: 'production' }, durableStore: store }), store);
    assert.throws(
      () => new CasAuditLogStore(new InMemoryAuditLogCasBackend(), { env: { NODE_ENV: 'production' } }),
      AuditLogUnavailableError,
    );
    assert.throws(
      () => new CasAuditLogStore({ ...durable(), durable: false } as AuditLogCasBackend),
      AuditLogUnavailableError,
    );
    assert.throws(() => new CasAuditLogStore(undefined as never), AuditLogUnavailableError);
    assert.throws(() => new CasAuditLogStore(durable(), { maxAttempts: 0 }), AuditLogUnavailableError);
    assert.throws(() => new CasAuditLogStore(durable(), { chainId: 'bad id @x' }), AuditLogUnavailableError);
  });

  it('concurrent appends from two wrappers both land via CAS retry, one chain, no fork', async () => {
    const backend = durable();
    const s1 = new CasAuditLogStore(backend);
    const s2 = new CasAuditLogStore(backend);
    const [a, b] = await Promise.all([s1.append(input('evt-a')), s2.append(input('evt-b'))]);
    assert.notEqual(a.seq, b.seq);
    const entries = await s1.list();
    assert.equal(entries.length, 2);
    assert.equal(verifyAuditChain(entries).ok, true);
  });

  it('persistent CAS conflict fails closed after bounded attempts and writes nothing', async () => {
    const inner = new InMemoryAuditLogCasBackend();
    let swaps = 0;
    const conflict: AuditLogCasBackend = {
      kind: 'durable', durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => { swaps += 1; return false; },
    };
    const store = new CasAuditLogStore(conflict, { maxAttempts: 3 });
    await assertUnavailable(store.append(input('evt-1')));
    assert.equal(swaps, 3);
    assert.equal(await inner.read(auditLogChainKey()), null);
  });

  it('corruption fails closed on load/append: bad checksum, unknown field, tampered entry, head mismatch', async () => {
    for (const mutate of [
      (e: any) => { e.checksum = '0'.repeat(64); },
      (e: any) => { e.smuggled = 'x'; },
      (e: any) => { e.entries[0].summary = 'tampered'; },
      (e: any) => { e.headHash = 'f'.repeat(64); },
      (e: any) => { e.entries[0].actorRef = 'raw@example.com'; },
      (e: any) => { e.version = 99; },
      (e: any) => { e.entries = 'nope'; },
    ]) {
      const backend = new InMemoryAuditLogCasBackend();
      const store = new CasAuditLogStore(backend);
      await store.append(input('evt-1'));
      const raw: any = structuredClone(await backend.read(auditLogChainKey()));
      mutate(raw);
      backend.seedRawForTests(auditLogChainKey(), raw);
      await assertUnavailable(store.list());
      await assertUnavailable(store.headHash());
      await assertUnavailable(store.append(input('evt-2')));
    }
  });

  it('backend read/write errors fail closed without echoing backend text', async () => {
    const boom: AuditLogCasBackend = {
      kind: 'durable', durable: true,
      read: async () => { throw new Error('secret backend detail owner-secret'); },
      compareAndSwap: async () => { throw new Error('secret backend detail'); },
    };
    const store = new CasAuditLogStore(boom);
    const err = await assertUnavailable(store.append(input('evt-1')));
    assert.ok(!err.message.includes('secret backend'));
    await assertUnavailable(store.list());
  });

  it('duplicate eventId and backdating are refused, chain unchanged', async () => {
    const store = new CasAuditLogStore(new InMemoryAuditLogCasBackend());
    await store.append(input('evt-1'));
    await assert.rejects(store.append(input('evt-1')), /Duplicate audit eventId/);
    await assert.rejects(
      store.append(input('evt-2', { occurredAt: '2026-12-25T00:00:00.000Z' })),
      /backdated/,
    );
    assert.equal((await store.list()).length, 1);
  });

  it('entry cap fails closed rather than truncating history', async () => {
    const store = new CasAuditLogStore(new InMemoryAuditLogCasBackend(), { maxEntries: 1 });
    await store.append(input('evt-1'));
    await assertUnavailable(store.append(input('evt-2')));
    assert.equal((await store.list()).length, 1);
  });

  it('separate chainIds are isolated records', async () => {
    const backend = new InMemoryAuditLogCasBackend();
    await new CasAuditLogStore(backend, { chainId: 'admin' }).append(input('evt-1'));
    assert.deepEqual(await new CasAuditLogStore(backend, { chainId: 'billing' }).list(), []);
    assert.notEqual(auditLogChainKey('admin'), auditLogChainKey('billing'));
  });
});

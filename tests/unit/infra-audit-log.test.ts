import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_LOG_GENESIS_HASH,
  AUDIT_LOG_POLICY,
  AuditLogUnavailableError,
  appendAuditEntry,
  createAuditChain,
  createAuditCheckpoint,
  createInMemoryAuditLogStore,
  resolveAuditLogStore,
  verifyAuditChain,
  verifyAuditCheckpoint,
  type AuditLogEntry,
} from '../../lib/audit-log.server';

const base = [
  {
    eventId: 'evt-0001',
    occurredAt: '2026-12-25T10:00:00.000Z',
    actorRef: 'owner-uid-secret-value',
    action: 'judgment.publish',
    entityType: 'judgment',
    entityId: 'judgment-001',
    outcome: 'success' as const,
    summary: 'Published after review by owner@example.com',
    metadata: { token: 'sk-abcdefgh12345678', note: 'call 9876543210', count: 2 },
  },
  {
    eventId: 'evt-0002',
    occurredAt: '2026-12-25T10:05:00.000Z',
    actorRef: 'owner-uid-secret-value',
    action: 'admin.grant',
    entityType: 'adminGrant',
    entityId: 'grant-001',
    outcome: 'denied' as const,
    summary: 'Grant denied',
  },
];

describe('tamper-evident audit log hash chain', () => {
  it('builds a deterministic genesis-linked chain and verifies it', () => {
    const a = createAuditChain(base);
    const b = createAuditChain(base);
    assert.deepEqual(a, b);
    assert.equal(a[0].seq, 0);
    assert.equal(a[0].prevHash, AUDIT_LOG_GENESIS_HASH);
    assert.equal(a[1].seq, 1);
    assert.equal(a[1].prevHash, a[0].entryHash);
    assert.match(a[0].entryHash, /^[a-f0-9]{64}$/);
    const result = verifyAuditChain(a);
    assert.equal(result.ok, true);
    assert.equal(result.length, 2);
    assert.equal(result.headHash, a[1].entryHash);
    assert.deepEqual(verifyAuditChain([]), {
      ok: true,
      failures: [],
      length: 0,
      headHash: AUDIT_LOG_GENESIS_HASH,
    });
  });

  it('is privacy-safe: raw actor, email, token and phone never stored', () => {
    const [entry] = createAuditChain(base);
    const serialized = JSON.stringify(entry);
    assert.ok(!serialized.includes('owner-uid-secret-value'));
    assert.ok(!serialized.includes('owner@example.com'));
    assert.ok(!serialized.includes('sk-abcdefgh12345678'));
    assert.ok(!serialized.includes('9876543210'));
    assert.match(entry.actorFingerprint, /^[a-f0-9]{64}$/);
    // Same actor fingerprints identically, so entries stay correlatable.
    const chain = createAuditChain(base);
    assert.equal(chain[0].actorFingerprint, chain[1].actorFingerprint);
  });

  it('detects field tampering, reordering, deletion and insertion', () => {
    const chain = createAuditChain(base);
    const tampered: AuditLogEntry[] = [
      { ...chain[0], summary: 'rewritten history' },
      chain[1],
    ];
    assert.equal(verifyAuditChain(tampered).ok, false);
    assert.match(verifyAuditChain(tampered).failures.join(' '), /hash/i);

    assert.equal(verifyAuditChain([chain[1], chain[0]]).ok, false);
    assert.equal(verifyAuditChain([chain[1]]).ok, false);

    const forged = appendAuditEntry([], { ...base[0], eventId: 'evt-forged' });
    assert.equal(verifyAuditChain([chain[0], forged, chain[1]]).ok, false);
  });

  it('detects tail truncation only against an expected head/checkpoint', () => {
    const chain = createAuditChain(base);
    const checkpoint = createAuditCheckpoint(chain, {
      createdAt: '2026-12-25T11:00:00.000Z',
    });
    assert.equal(checkpoint.length, 2);
    assert.equal(checkpoint.headHash, chain[1].entryHash);
    assert.match(checkpoint.checkpointHash, /^[a-f0-9]{64}$/);
    assert.equal(verifyAuditCheckpoint(chain, checkpoint).ok, true);
    // Truncated chain alone is internally consistent (documented limit),
    // but fails against the anchored checkpoint / expected head.
    assert.equal(verifyAuditChain(chain.slice(0, 1)).ok, true);
    assert.equal(verifyAuditCheckpoint(chain.slice(0, 1), checkpoint).ok, false);
    assert.equal(
      verifyAuditChain(chain.slice(0, 1), { expectedHeadHash: chain[1].entryHash }).ok,
      false,
    );
    assert.equal(
      verifyAuditChain(chain, { expectedLength: 3 }).ok,
      false,
    );
  });

  it('fails closed on duplicate ids, backdating and invalid input', () => {
    const chain = createAuditChain(base);
    assert.throws(
      () => appendAuditEntry(chain, { ...base[1], occurredAt: '2026-12-25T10:06:00.000Z' }),
      /duplicate/i,
    );
    assert.throws(
      () =>
        appendAuditEntry(chain, {
          ...base[1],
          eventId: 'evt-0003',
          occurredAt: '2026-12-25T09:00:00.000Z',
        }),
      /backdat|monotonic|before/i,
    );
    assert.throws(() => appendAuditEntry([], { ...base[0], action: '' }), /action/i);
    assert.throws(
      () => appendAuditEntry([], { ...base[0], entityId: 'person@example.com' }),
      /entity/i,
    );
    assert.throws(
      () => appendAuditEntry([], { ...base[0], occurredAt: 'not-a-date' }),
      /occurredAt|date/i,
    );
    // Appending onto a tampered chain refuses rather than extending it.
    assert.throws(
      () =>
        appendAuditEntry([{ ...chain[0], summary: 'x' }], {
          ...base[1],
          eventId: 'evt-0009',
        }),
      /invalid|tamper|verif/i,
    );
  });

  it('in-memory store serializes concurrent appends without forking', async () => {
    const store = createInMemoryAuditLogStore();
    const entries = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.append({
          eventId: `evt-concurrent-${i}`,
          occurredAt: '2026-12-25T10:00:00.000Z',
          actorRef: 'actor-1',
          action: 'content.update',
          entityType: 'lesson',
          entityId: `lesson-${i}`,
        }),
      ),
    );
    assert.deepEqual(
      entries.map((e) => e.seq).sort((x, y) => x - y),
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    );
    const listed = await store.list();
    assert.equal(verifyAuditChain(listed).ok, true);
    assert.equal(await store.headHash(), listed[listed.length - 1].entryHash);
    // Returned entries are copies: mutating them cannot corrupt the store.
    listed[0].summary = 'mutated';
    assert.equal(verifyAuditChain(await store.list()).ok, true);
  });

  it('production fails closed without an injected durable store; policy is preview', () => {
    assert.equal(AUDIT_LOG_POLICY.mode, 'preview');
    assert.equal(AUDIT_LOG_POLICY.ownerApproved, false);
    assert.equal(AUDIT_LOG_POLICY.externalAnchoringEnabled, false);
    assert.throws(
      () => resolveAuditLogStore({ env: { NODE_ENV: 'production' } }),
      (error: unknown) =>
        error instanceof AuditLogUnavailableError && error.status === 503,
    );
    assert.throws(
      () =>
        resolveAuditLogStore({
          env: { NODE_ENV: 'production' },
          durableStore: createInMemoryAuditLogStore(),
        }),
      /durable/i,
    );
    const dev = resolveAuditLogStore({ env: { NODE_ENV: 'test' } });
    assert.equal(dev.kind, 'in-memory');
    assert.equal(dev.durable, false);
  });
});

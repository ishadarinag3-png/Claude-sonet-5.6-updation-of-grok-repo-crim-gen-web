import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CasOwnerDecisionRegister,
  InMemoryOwnerDecisionCasBackend,
  OWNER_DECISION_PERSISTENCE_SCHEMA,
  OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION,
  OwnerDecisionPersistenceError,
  buildOwnerDecisionEnvelope,
  ownerDecisionRegisterKey,
  parseOwnerDecisionEnvelope,
  type OwnerDecisionCasBackend,
} from '../../lib/owner-decisions-persistence.server';
import {
  createOwnerDecisionRegister,
  recordOwnerDecision,
  type OwnerDecisionRegister,
} from '../../lib/owner-decisions.server';

// Interface-only persistence tests. Every recorded fixture is synthetic:
// no owner decision is claimed to have been made by Babbu, Gate 0 remains
// open, Level A remains 0, payments/external AI remain OFF and Firestore
// rules remain undeployed. The seeded default is all ten pending.

const SECRET_MARKER = 'owner-note-secret-marker';

function recorded(): OwnerDecisionRegister {
  const out = recordOwnerDecision(createOwnerDecisionRegister(), {
    decisionId: 'owner-uid-pin-and-claim',
    optionId: 'uid-pin-and-claim',
    ownerReferenceId: SECRET_MARKER,
    decidedOn: '2026-12-26',
  });
  assert.equal(out.ok, true);
  if (!out.ok) throw new Error('fixture failed');
  return out.register;
}

function durable(
  inner = new InMemoryOwnerDecisionCasBackend(),
): OwnerDecisionCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

async function assertPersistenceError(
  p: Promise<unknown>,
  code: string,
): Promise<OwnerDecisionPersistenceError> {
  try {
    await p;
  } catch (e) {
    assert.ok(
      e instanceof OwnerDecisionPersistenceError,
      `expected persistence error, got ${String(e)}`,
    );
    assert.equal((e as OwnerDecisionPersistenceError).code, code);
    assert.ok(!e.message.includes(SECRET_MARKER), 'must not echo stored values');
    return e as OwnerDecisionPersistenceError;
  }
  assert.fail(`expected OwnerDecisionPersistenceError ${code}`);
}

/** Recompute a valid checksum over tampered fields (checksum is not a signature). */
function resign(fields: Record<string, unknown>): Record<string, unknown> {
  const canonical = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  };
  const { checksum: _dropped, ...rest } = fields;
  const checksum = createHash('sha256')
    .update(`clpa-owner-decision-envelope-v1\n${canonical(rest)}`, 'utf8')
    .digest('hex');
  return { ...rest, checksum };
}

describe('CAS owner-decision register persistence', () => {
  it('defaults to the ten seeded decisions, all pending, nothing fabricated', async () => {
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    const loaded = await store.loadState();
    assert.equal(loaded.version, null);
    assert.equal(loaded.register.entries.length, 10);
    assert.ok(loaded.register.entries.every((e) => e.status === 'pending' && e.record === null));
    assert.equal(loaded.register.launchGateClosed, false);
    assert.deepEqual(loaded.summary.byStatus, { pending: 10, decided: 0, deferred: 0 });
    assert.equal(loaded.summary.total, 10);
    assert.equal(loaded.summary.launchGateClosed, false);
    assert.deepEqual(await store.summary(), loaded.summary);
    assert.ok(Object.isFrozen(loaded));
    assert.ok(Object.isFrozen(loaded.register));
    assert.ok(Object.isFrozen(loaded.register.entries));
    assert.ok(Object.isFrozen(loaded.register.entries[0]));
    assert.ok(Object.isFrozen(loaded.summary));
    assert.ok(Object.isFrozen(loaded.summary.byStatus));
  });

  it('save/load round-trips; save result is counts only, gate never closed', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const store = new CasOwnerDecisionRegister(backend);
    const result = await store.save(recorded(), null);
    assert.equal(result.status, 'saved');
    assert.equal(result.version, 1);
    assert.equal(result.deletionPerformed, false);
    assert.equal(result.launchGateClosed, false);
    assert.deepEqual(result.summary.byStatus, { pending: 9, decided: 1, deferred: 0 });
    assert.ok(!JSON.stringify(result).includes(SECRET_MARKER), 'save result must not carry references');
    assert.ok(!JSON.stringify(result).includes('owner-uid-pin'), 'save result must not carry ids');
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.summary));

    const restarted = new CasOwnerDecisionRegister(backend);
    const loaded = await restarted.loadState();
    assert.equal(loaded.version, 1);
    assert.deepEqual(loaded.register, recorded());
    assert.equal(loaded.register.launchGateClosed, false);
    assert.ok(Object.isFrozen(loaded.register.entries[4]?.record));

    const envelope = parseOwnerDecisionEnvelope(
      await backend.read(ownerDecisionRegisterKey()),
    );
    assert.equal(envelope.schema, OWNER_DECISION_PERSISTENCE_SCHEMA);
    assert.equal(envelope.schemaVersion, OWNER_DECISION_PERSISTENCE_SCHEMA_VERSION);
    assert.deepEqual(
      Object.keys(envelope).sort(),
      ['checksum', 'entries', 'registerId', 'schema', 'schemaVersion', 'version'],
    );
  });

  it('version CAS: stale or wrong expected version fails closed and writes nothing', async () => {
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    await assertPersistenceError(store.save(createOwnerDecisionRegister(), 1), 'VERSION_CONFLICT');
    assert.equal((await store.loadState()).version, null);

    await store.save(createOwnerDecisionRegister(), null);
    await assertPersistenceError(store.save(recorded(), null), 'VERSION_CONFLICT');
    await assertPersistenceError(store.save(recorded(), 7), 'VERSION_CONFLICT');
    await assertPersistenceError(store.save(recorded(), 'one' as never), 'INVALID_INPUT');
    assert.equal((await store.loadState()).version, 1);
    assert.deepEqual((await store.summary()).byStatus, { pending: 10, decided: 0, deferred: 0 });

    const next = await store.save(recorded(), 1);
    assert.equal(next.version, 2);
    assert.deepEqual(next.summary.byStatus, { pending: 9, decided: 1, deferred: 0 });
  });

  it('backend CAS losing a race fails closed without overwriting', async () => {
    const inner = new InMemoryOwnerDecisionCasBackend();
    const winner = new CasOwnerDecisionRegister(inner);
    await winner.save(createOwnerDecisionRegister(), null);
    const racing: OwnerDecisionCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    await assertPersistenceError(
      new CasOwnerDecisionRegister(racing).save(recorded(), 1),
      'VERSION_CONFLICT',
    );
    assert.deepEqual((await winner.summary()).byStatus, { pending: 10, decided: 0, deferred: 0 });
  });

  it('checksum tampering or corruption on load fails closed', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const store = new CasOwnerDecisionRegister(backend);
    await store.save(createOwnerDecisionRegister(), null);
    const key = ownerDecisionRegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;

    const tampered = structuredClone(raw) as { entries: { status: string }[] };
    tampered.entries[0].status = 'decided';
    backend.seedRawForTests(key, tampered);
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    await assertPersistenceError(store.summary(), 'CORRUPT_RECORD');

    backend.seedRawForTests(key, { ...raw, checksum: 'f'.repeat(64) });
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    backend.seedRawForTests(key, { ...raw, checksum: 'not-hex' });
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    backend.seedRawForTests(key, 'garbage');
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    backend.seedRawForTests(key, null);
    // A stored null is indistinguishable from absence at the backend
    // boundary and yields the seeded pending default, never a decision.
    assert.deepEqual((await store.summary()).byStatus, { pending: 10, decided: 0, deferred: 0 });
  });

  it('schema tag/version, unknown fields and register identity are validated', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const store = new CasOwnerDecisionRegister(backend, { registerId: 'owner-register-a' });
    await store.save(createOwnerDecisionRegister(), null);
    const key = ownerDecisionRegisterKey('owner-register-a');
    const raw = (await backend.read(key)) as Record<string, unknown>;

    for (const bad of [
      resign({ ...raw, schema: 'other-register' }),
      resign({ ...raw, schemaVersion: 2 }),
      resign({ ...raw, registerId: 'someone-else' }),
      resign({ ...raw, version: 0 }),
      resign({ ...raw, version: 1.5 }),
      resign({ ...raw, entries: 'nope' }),
      resign({ ...raw, launchGateClosed: true }),
      { ...raw, extraField: true },
    ]) {
      backend.seedRawForTests(key, bad);
      await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    }
    assert.throws(
      () => parseOwnerDecisionEnvelope(raw, 'different-register'),
      OwnerDecisionPersistenceError,
    );
  });

  it('malformed stored entries fail closed even with a recomputed checksum', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const store = new CasOwnerDecisionRegister(backend);
    await store.save(recorded(), null);
    const key = ownerDecisionRegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;
    const entries = () =>
      structuredClone(raw.entries) as Record<string, unknown>[];

    const mutations: ((e: Record<string, unknown>[]) => unknown)[] = [
      (e) => e.slice(0, 9), // missing decision
      (e) => [...e, e[0]], // duplicate / extra decision
      (e) => e.map((x, i) => (i === 0 ? { ...x, decisionId: 'unknown-decision' } : x)),
      (e) => e.map((x, i) => (i === 0 ? { ...x, category: 'other' } : x)),
      (e) => e.map((x, i) => (i === 0 ? { ...x, blockingRefs: [] } : x)),
      (e) => e.map((x, i) => (i === 0 ? { ...x, status: 'approved' } : x)),
      // pending carrying a record
      (e) =>
        e.map((x, i) =>
          i === 0
            ? {
                ...x,
                record: {
                  optionId: 'independent-counsel-review',
                  ownerReferenceId: SECRET_MARKER,
                  decidedOn: '2026-12-26',
                },
              }
            : x,
        ),
      // decided with no record
      (e) => e.map((x) => (x.status === 'decided' ? { ...x, record: null } : x)),
      // decided via a deferred-disposition option
      (e) =>
        e.map((x, i) =>
          i === 0
            ? {
                ...x,
                status: 'decided',
                record: {
                  optionId: 'defer-infrastructure-only',
                  ownerReferenceId: SECRET_MARKER,
                  decidedOn: '2026-12-26',
                },
              }
            : x,
        ),
      // unknown option / bad reference / impossible date / extra fields
      (e) =>
        e.map((x) =>
          x.record
            ? { ...x, record: { ...(x.record as object), optionId: 'nope' } }
            : x,
        ),
      (e) =>
        e.map((x) =>
          x.record
            ? { ...x, record: { ...(x.record as object), ownerReferenceId: 'has spaces' } }
            : x,
        ),
      (e) =>
        e.map((x) =>
          x.record
            ? { ...x, record: { ...(x.record as object), decidedOn: '2026-02-30' } }
            : x,
        ),
      (e) => e.map((x, i) => (i === 0 ? { ...x, note: SECRET_MARKER } : x)),
      (e) =>
        e.map((x) =>
          x.record ? { ...x, record: { ...(x.record as object), note: SECRET_MARKER } } : x,
        ),
      (e) => e.map((x, i) => (i === 0 ? { ...x, supersededCount: -1 } : x)),
      (e) => e.map((x, i) => (i === 0 ? { ...x, supersededCount: 1 } : x)),
    ];
    for (const mutate of mutations) {
      backend.seedRawForTests(key, resign({ ...raw, entries: mutate(entries()) }));
      await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    }
  });

  it('invalid save input fails closed and writes nothing', async () => {
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    const seeded = createOwnerDecisionRegister();
    for (const bad of [
      null,
      'nope',
      { ...seeded, launchGateClosed: true },
      { ...seeded, note: SECRET_MARKER },
      { entries: seeded.entries.slice(0, 9), launchGateClosed: false },
      {
        entries: seeded.entries.map((e, i) => (i === 0 ? { ...e, email: 'a@example.com' } : e)),
        launchGateClosed: false,
      },
    ]) {
      await assertPersistenceError(store.save(bad as never, null), 'INVALID_INPUT');
    }
    assert.equal((await store.loadState()).version, null);
  });

  it('recorded decisions are preserved: no revert to pending, supersede must count', async () => {
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    await store.save(recorded(), null);

    // Reverting the recorded decision to pending is refused.
    await assertPersistenceError(store.save(createOwnerDecisionRegister(), 1), 'INVALID_INPUT');
    assert.equal((await store.loadState()).version, 1);

    // Changing the record without a supersededCount increment is refused.
    const silentChange = structuredClone(recorded()) as unknown as {
      entries: { record: { ownerReferenceId: string } | null }[];
      launchGateClosed: false;
    };
    for (const entry of silentChange.entries) {
      if (entry.record) entry.record.ownerReferenceId = 'owner-note-other';
    }
    await assertPersistenceError(store.save(silentChange as never, 1), 'INVALID_INPUT');

    // A proper supersede through the domain module is accepted.
    const superseded = recordOwnerDecision(recorded(), {
      decisionId: 'owner-uid-pin-and-claim',
      optionId: 'uid-pin',
      ownerReferenceId: 'owner-note-second',
      decidedOn: '2026-12-27',
      supersedesReferenceId: SECRET_MARKER,
    });
    assert.equal(superseded.ok, true);
    if (!superseded.ok) return;
    const result = await store.save(superseded.register, 1);
    assert.equal(result.version, 2);

    // Rolling supersededCount back is refused.
    await assertPersistenceError(store.save(recorded(), 2), 'INVALID_INPUT');
    assert.equal((await store.loadState()).version, 2);
  });

  it('deferred decisions also cannot revert to pending', async () => {
    const deferred = recordOwnerDecision(createOwnerDecisionRegister(), {
      decisionId: 'gate0-counsel-route',
      optionId: 'defer-infrastructure-only',
      ownerReferenceId: 'owner-note-defer',
      decidedOn: '2026-12-26',
    });
    assert.equal(deferred.ok, true);
    if (!deferred.ok) return;
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    const result = await store.save(deferred.register, null);
    assert.deepEqual(result.summary.byStatus, { pending: 9, decided: 0, deferred: 1 });
    assert.equal(result.launchGateClosed, false);
    await assertPersistenceError(store.save(createOwnerDecisionRegister(), 1), 'INVALID_INPUT');
  });

  it('backend read/write errors fail closed without echoing backend text', async () => {
    const failing: OwnerDecisionCasBackend = {
      kind: 'durable',
      durable: true,
      read: async () => {
        throw new Error(`secret backend detail ${SECRET_MARKER}`);
      },
      compareAndSwap: async () => {
        throw new Error('secret backend detail');
      },
    };
    const err = await assertPersistenceError(
      new CasOwnerDecisionRegister(failing).loadState(),
      'UNAVAILABLE',
    );
    assert.ok(!err.message.includes('secret backend detail'));

    const inner = new InMemoryOwnerDecisionCasBackend();
    const writeFails: OwnerDecisionCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => {
        throw new Error('secret backend detail');
      },
    };
    const err2 = await assertPersistenceError(
      new CasOwnerDecisionRegister(writeFails).save(createOwnerDecisionRegister(), null),
      'UNAVAILABLE',
    );
    assert.ok(!err2.message.includes('secret backend detail'));
  });

  it('configuration fails closed: missing/mismatched backend, requireDurable, bad id', () => {
    assert.throws(
      () => new CasOwnerDecisionRegister(undefined as never),
      OwnerDecisionPersistenceError,
    );
    assert.throws(
      () => new CasOwnerDecisionRegister({ ...durable(), durable: false }),
      OwnerDecisionPersistenceError,
    );
    assert.throws(
      () =>
        new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend(), {
          requireDurable: true,
        }),
      OwnerDecisionPersistenceError,
    );
    const ok = new CasOwnerDecisionRegister(durable(), { requireDurable: true });
    assert.equal(ok.kind, 'durable');
    assert.equal(ok.durable, true);
    assert.throws(
      () => new CasOwnerDecisionRegister(durable(), { registerId: 'bad id @x' }),
      OwnerDecisionPersistenceError,
    );
    assert.throws(() => ownerDecisionRegisterKey('bad/key'), OwnerDecisionPersistenceError);
  });

  it('checksum is deterministic regardless of input entry order', () => {
    const entries = createOwnerDecisionRegister().entries;
    const a = buildOwnerDecisionEnvelope('default', 1, entries);
    const b = buildOwnerDecisionEnvelope('default', 1, [...entries].reverse());
    assert.equal(a.checksum, b.checksum);
    assert.deepEqual(a, b);
    assert.match(a.checksum, /^[a-f0-9]{64}$/);
    assert.ok(Object.isFrozen(a));
    assert.ok(Object.isFrozen(a.entries));
  });

  it('no delete/remove surface exists on store or in-memory backend', () => {
    const store = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    const backend = new InMemoryOwnerDecisionCasBackend();
    for (const obj of [store, backend]) {
      const proto = Object.getPrototypeOf(obj) as object;
      for (const name of ['delete', 'remove', 'truncate', 'clear', 'destroy']) {
        assert.equal((obj as unknown as Record<string, unknown>)[name], undefined, name);
        assert.equal((proto as Record<string, unknown>)[name], undefined, name);
      }
    }
    assert.equal(store.kind, 'in-memory');
    assert.equal(store.durable, false);
  });
});

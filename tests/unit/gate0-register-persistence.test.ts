import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CasGate0Register,
  GATE0_REGISTER_PERSISTENCE_SCHEMA,
  GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION,
  Gate0RegisterPersistenceError,
  InMemoryGate0RegisterCasBackend,
  buildGate0RegisterEnvelope,
  gate0RegisterKey,
  parseGate0RegisterEnvelope,
  type Gate0RegisterCasBackend,
  type Gate0RegisterRecord,
} from '../../lib/gate0-register-persistence.server';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';

// Interface-only persistence tests. Every fixture is synthetic with opaque
// source ids: no real source is named, persistence creates no clearance
// and clears no source, Gate 0 remains open, Level A remains 0,
// payments/external AI remain OFF and Firestore rules remain undeployed.
// A stored `Cleared` entry is only a claim that round-trips after the
// register validator's shape/consistency checks; gate0Closed and
// launchReady stay literally false in every output.

const SECRET_MARKER = 'counsel-secret-ref-marker';
const SHA = 'a'.repeat(64);

function completeEvidence(): Record<string, unknown> {
  return {
    termsCaptureRef: 'evidence/opaque-1/terms-capture',
    termsSha256: SHA,
    robotsTxtPosition: 'recorded: no disallow for the permitted method',
    capturedAt: '2026-12-26T02:40:00Z',
    capturedByRef: 'capturer-ref-1',
    simReviewRef: 'sim-review-ref-1',
    permittedMethod: 'manual',
    rateLimit: 'recorded: manual capture only, no automated rate',
    redistributionPosition: 'recorded position text',
    privacyDuties: 'recorded anonymisation duties text',
    writtenPermission: { required: true, reference: 'permission-ref-1' },
  };
}

function blockedRecord(): Gate0RegisterRecord {
  return {
    sources: [
      { sourceId: 'G0-SRC-002', status: 'Deferred' },
      { sourceId: 'G0-SRC-001', status: 'Blocked pending terms/reuse review' },
    ],
  } as Gate0RegisterRecord;
}

function clearedRecord(): Gate0RegisterRecord {
  return {
    sources: [
      {
        sourceId: 'G0-SRC-001',
        status: GATE0_CLEARED_STATUS,
        evidence: completeEvidence(),
        counselSignOffRef: SECRET_MARKER,
        ownerSignOffRef: 'owner-signoff-ref-1',
      },
      { sourceId: 'G0-SRC-002', status: 'Deferred' },
    ],
  } as unknown as Gate0RegisterRecord;
}

function durable(
  inner = new InMemoryGate0RegisterCasBackend(),
): Gate0RegisterCasBackend {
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
): Promise<Gate0RegisterPersistenceError> {
  try {
    await p;
  } catch (e) {
    assert.ok(
      e instanceof Gate0RegisterPersistenceError,
      `expected persistence error, got ${String(e)}`,
    );
    assert.equal((e as Gate0RegisterPersistenceError).code, code);
    assert.ok(!e.message.includes(SECRET_MARKER), 'must not echo stored values');
    assert.ok(!e.message.includes('G0-SRC'), 'must not echo source ids');
    return e as Gate0RegisterPersistenceError;
  }
  assert.fail(`expected Gate0RegisterPersistenceError ${code}`);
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
    .update(`clpa-gate0-register-envelope-v1\n${canonical(rest)}`, 'utf8')
    .digest('hex');
  return { ...rest, checksum };
}

describe('CAS Gate 0 source-register persistence', () => {
  it('absent record loads as null with zero counts; nothing is fabricated or cleared', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    assert.equal(await store.loadState(), null);
    const summary = await store.summary();
    assert.equal(summary.total, 0);
    assert.equal(summary.clearedClaimed, 0);
    assert.equal(summary.withCompleteEvidence, 0);
    assert.equal(summary.withCounselSignOff, 0);
    assert.equal(summary.byStatus[GATE0_CLEARED_STATUS], 0);
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchReady, false);
    assert.ok(Object.isFrozen(summary));
    assert.ok(Object.isFrozen(summary.byStatus));
  });

  it('save/load round-trips sorted by source id; save result is counts/status only', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const store = new CasGate0Register(backend);
    const result = await store.save(blockedRecord(), null);
    assert.equal(result.status, 'saved');
    assert.equal(result.version, 1);
    assert.equal(result.deletionPerformed, false);
    assert.equal(result.gate0Closed, false);
    assert.equal(result.launchReady, false);
    assert.equal(result.summary.total, 2);
    assert.equal(result.summary.byStatus['Blocked pending terms/reuse review'], 1);
    assert.equal(result.summary.byStatus.Deferred, 1);
    assert.equal(result.summary.clearedClaimed, 0);
    assert.ok(!JSON.stringify(result).includes('G0-SRC'), 'save result must not carry source ids');
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.summary));

    const restarted = new CasGate0Register(backend);
    const loaded = await restarted.loadState();
    assert.ok(loaded);
    assert.equal(loaded.version, 1);
    assert.deepEqual(
      loaded.record.sources.map((s) => s.sourceId),
      ['G0-SRC-001', 'G0-SRC-002'],
    );
    assert.equal(loaded.gate0Closed, false);
    assert.equal(loaded.launchReady, false);
    assert.deepEqual(loaded.summary, result.summary);
    assert.ok(Object.isFrozen(loaded));
    assert.ok(Object.isFrozen(loaded.record));
    assert.ok(Object.isFrozen(loaded.record.sources));
    assert.ok(Object.isFrozen(loaded.record.sources[0]));

    const envelope = parseGate0RegisterEnvelope(await backend.read(gate0RegisterKey()));
    assert.equal(envelope.schema, GATE0_REGISTER_PERSISTENCE_SCHEMA);
    assert.equal(envelope.schemaVersion, GATE0_REGISTER_PERSISTENCE_SCHEMA_VERSION);
    assert.deepEqual(
      Object.keys(envelope).sort(),
      ['checksum', 'registerId', 'schema', 'schemaVersion', 'sources', 'version'],
    );
    assert.match(envelope.checksum, /^[a-f0-9]{64}$/);
  });

  it('a Cleared claim round-trips only fully evidenced; Gate 0 never closes', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const store = new CasGate0Register(backend);
    const result = await store.save(clearedRecord(), null);
    assert.equal(result.summary.clearedClaimed, 1);
    assert.equal(result.summary.withCompleteEvidence, 1);
    assert.equal(result.summary.withCounselSignOff, 1);
    assert.equal(result.gate0Closed, false);
    assert.equal(result.launchReady, false);
    assert.equal(result.summary.gate0Closed, false);
    assert.equal(result.summary.launchReady, false);
    assert.ok(!JSON.stringify(result).includes(SECRET_MARKER), 'save result must not carry refs');
    assert.ok(!JSON.stringify(result).includes(SHA), 'save result must not carry hashes');

    const loaded = await new CasGate0Register(backend).loadState();
    assert.ok(loaded);
    assert.deepEqual(loaded.record, clearedRecord());
    assert.equal(loaded.gate0Closed, false);
    assert.equal(loaded.launchReady, false);
    const cleared = loaded.record.sources[0];
    assert.ok(cleared.evidence);
    assert.ok(Object.isFrozen(cleared.evidence));
    assert.ok(Object.isFrozen(cleared.evidence.writtenPermission));
  });

  it('Cleared without evidence or sign-offs cannot be saved; nothing is written', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const variants: Record<string, unknown>[] = [];
    const noEvidence = clearedRecord() as unknown as { sources: Record<string, unknown>[] };
    delete noEvidence.sources[0].evidence;
    variants.push(noEvidence);
    const noCounsel = clearedRecord() as unknown as { sources: Record<string, unknown>[] };
    delete noCounsel.sources[0].counselSignOffRef;
    variants.push(noCounsel);
    const noOwner = clearedRecord() as unknown as { sources: Record<string, unknown>[] };
    delete noOwner.sources[0].ownerSignOffRef;
    variants.push(noOwner);
    const tbd = clearedRecord() as unknown as {
      sources: { evidence: Record<string, unknown> }[];
    };
    tbd.sources[0].evidence.robotsTxtPosition = 'TBD';
    variants.push(tbd);
    for (const bad of variants) {
      await assertPersistenceError(store.save(bad as never, null), 'INVALID_INPUT');
    }
    assert.equal(await store.loadState(), null);
    assert.equal((await store.summary()).clearedClaimed, 0);
  });

  it('version CAS: stale or wrong expected version fails closed and writes nothing', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    await assertPersistenceError(store.save(blockedRecord(), 1), 'VERSION_CONFLICT');
    assert.equal(await store.loadState(), null);

    await store.save(blockedRecord(), null);
    await assertPersistenceError(store.save(blockedRecord(), null), 'VERSION_CONFLICT');
    await assertPersistenceError(store.save(blockedRecord(), 7), 'VERSION_CONFLICT');
    await assertPersistenceError(store.save(blockedRecord(), 'one' as never), 'INVALID_INPUT');
    assert.equal((await store.loadState())?.version, 1);

    const next = await store.save(
      {
        sources: [
          { sourceId: 'G0-SRC-001', status: 'Blocked pending terms review' },
          { sourceId: 'G0-SRC-002', status: 'Deferred' },
        ],
      } as Gate0RegisterRecord,
      1,
    );
    assert.equal(next.version, 2);
  });

  it('backend CAS losing a race fails closed without overwriting', async () => {
    const inner = new InMemoryGate0RegisterCasBackend();
    const winner = new CasGate0Register(inner);
    await winner.save(blockedRecord(), null);
    const racing: Gate0RegisterCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    await assertPersistenceError(
      new CasGate0Register(racing).save(clearedRecord(), 1),
      'VERSION_CONFLICT',
    );
    assert.equal((await winner.summary()).clearedClaimed, 0);
    assert.equal((await winner.loadState())?.version, 1);
  });

  it('checksum tampering or corruption on load fails closed, never reset to empty', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const store = new CasGate0Register(backend);
    await store.save(blockedRecord(), null);
    const key = gate0RegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;

    const tampered = structuredClone(raw) as { sources: { status: string }[] };
    tampered.sources[0].status = GATE0_CLEARED_STATUS;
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
    // boundary and yields no record, never a cleared register.
    assert.equal(await store.loadState(), null);
    assert.equal((await store.summary()).total, 0);
  });

  it('schema tag/version, unknown fields and register identity are validated', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const store = new CasGate0Register(backend, { registerId: 'gate0-register-a' });
    await store.save(blockedRecord(), null);
    const key = gate0RegisterKey('gate0-register-a');
    const raw = (await backend.read(key)) as Record<string, unknown>;

    for (const bad of [
      resign({ ...raw, schema: 'other-register' }),
      resign({ ...raw, schemaVersion: 2 }),
      resign({ ...raw, registerId: 'someone-else' }),
      resign({ ...raw, version: 0 }),
      resign({ ...raw, version: 1.5 }),
      resign({ ...raw, sources: 'nope' }),
      resign({ ...raw, gate0Closed: true }),
      { ...raw, extraField: true },
    ]) {
      backend.seedRawForTests(key, bad);
      await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    }
    assert.throws(
      () => parseGate0RegisterEnvelope(raw, 'different-register'),
      Gate0RegisterPersistenceError,
    );
  });

  it('malformed stored sources fail closed even with a recomputed checksum', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const store = new CasGate0Register(backend);
    await store.save(clearedRecord(), null);
    const key = gate0RegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;
    const sources = () => structuredClone(raw.sources) as Record<string, unknown>[];

    const mutations: ((s: Record<string, unknown>[]) => unknown)[] = [
      () => [], // empty register proves nothing
      (s) => [...s, s[0]], // duplicate source id
      (s) => s.map((x, i) => (i === 0 ? { ...x, sourceId: 'has space' } : x)),
      (s) => s.map((x, i) => (i === 0 ? { ...x, status: 'Approved' } : x)),
      (s) => s.map((x, i) => (i === 0 ? { ...x, status: 'cleared' } : x)),
      // Cleared claim stripped of evidence / sign-offs
      (s) => s.map((x, i) => (i === 0 ? { sourceId: x.sourceId, status: x.status } : x)),
      (s) =>
        s.map((x, i) => {
          if (i !== 0) return x;
          const { counselSignOffRef: _dropped, ...rest } = x;
          return rest;
        }),
      // TBD / partial evidence, unknown fields at source and evidence level
      (s) =>
        s.map((x, i) =>
          i === 0
            ? { ...x, evidence: { ...(x.evidence as object), rateLimit: 'TBD' } }
            : x,
        ),
      (s) => s.map((x, i) => (i === 0 ? { ...x, evidence: { termsCaptureRef: 'x' } } : x)),
      (s) => s.map((x, i) => (i === 0 ? { ...x, secretNote: SECRET_MARKER } : x)),
      (s) =>
        s.map((x, i) =>
          i === 0 ? { ...x, evidence: { ...(x.evidence as object), extra: 'x' } } : x,
        ),
      (s) =>
        s.map((x, i) =>
          i === 0
            ? { ...x, evidence: { ...(x.evidence as object), termsSha256: 'not-a-sha' } }
            : x,
        ),
    ];
    for (const mutate of mutations) {
      backend.seedRawForTests(key, resign({ ...raw, sources: mutate(sources()) }));
      await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    }
  });

  it('invalid save input fails closed and writes nothing', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    for (const bad of [
      null,
      'nope',
      { sources: [] },
      { sources: blockedRecord().sources, gate0Closed: true },
      { sources: blockedRecord().sources, launchReady: true },
      {
        sources: [
          { sourceId: 'G0-SRC-001', status: 'Deferred' },
          { sourceId: 'G0-SRC-001', status: 'Deferred' },
        ],
      },
      { sources: [{ sourceId: 'G0-SRC-001', status: 'Deferred', email: 'a@example.com' }] },
      {
        sources: [
          {
            sourceId: 'G0-SRC-001',
            status: 'Blocked pending terms review',
            evidence: { termsCaptureRef: 'evidence/x' },
          },
        ],
      },
    ]) {
      await assertPersistenceError(store.save(bad as never, null), 'INVALID_INPUT');
    }
    assert.equal(await store.loadState(), null);
  });

  it('monotonic: existing sources cannot be deleted and Cleared cannot regress', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    await store.save(clearedRecord(), null);

    const variants: unknown[] = [
      // delete the Cleared-claimed source
      { sources: [{ sourceId: 'G0-SRC-002', status: 'Deferred' }] },
      // delete the other existing source
      { sources: [clearedRecord().sources[0]] },
      // Cleared regresses to a blocked status (evidence/sign-offs kept)
      {
        sources: [
          { ...clearedRecord().sources[0], status: 'Blocked pending terms review' },
          { sourceId: 'G0-SRC-002', status: 'Deferred' },
        ],
      },
      // Cleared evidence silently swapped for different complete evidence
      {
        sources: [
          {
            ...clearedRecord().sources[0],
            evidence: { ...completeEvidence(), termsSha256: 'b'.repeat(64) },
          },
          { sourceId: 'G0-SRC-002', status: 'Deferred' },
        ],
      },
      // Cleared counsel sign-off silently swapped
      {
        sources: [
          { ...clearedRecord().sources[0], counselSignOffRef: 'counsel-other-ref' },
          { sourceId: 'G0-SRC-002', status: 'Deferred' },
        ],
      },
      // Cleared owner sign-off silently swapped
      {
        sources: [
          { ...clearedRecord().sources[0], ownerSignOffRef: 'owner-other-ref' },
          { sourceId: 'G0-SRC-002', status: 'Deferred' },
        ],
      },
    ];
    for (const bad of variants) {
      await assertPersistenceError(store.save(bad as never, 1), 'INVALID_INPUT');
    }
    const loaded = await store.loadState();
    assert.equal(loaded?.version, 1);
    assert.equal(loaded?.summary.clearedClaimed, 1);
  });

  it('monotonic: recorded evidence/sign-offs on a blocked source cannot be dropped or swapped', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const withEvidence = {
      sources: [
        {
          sourceId: 'G0-SRC-001',
          status: 'Blocked pending terms/reuse review',
          evidence: completeEvidence(),
          counselSignOffRef: SECRET_MARKER,
        },
      ],
    };
    await store.save(withEvidence as never, null);

    await assertPersistenceError(
      store.save(
        {
          sources: [
            { sourceId: 'G0-SRC-001', status: 'Blocked pending terms/reuse review' },
          ],
        } as never,
        1,
      ),
      'INVALID_INPUT',
    );
    await assertPersistenceError(
      store.save(
        {
          sources: [
            {
              ...withEvidence.sources[0],
              evidence: { ...completeEvidence(), simReviewRef: 'sim-review-other' },
            },
          ],
        } as never,
        1,
      ),
      'INVALID_INPUT',
    );
    assert.equal((await store.loadState())?.version, 1);
  });

  it('progression is allowed: add evidence/sign-offs, add a source, claim Cleared', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    await store.save(blockedRecord(), null);

    const progressed = {
      sources: [
        {
          sourceId: 'G0-SRC-001',
          status: GATE0_CLEARED_STATUS,
          evidence: completeEvidence(),
          counselSignOffRef: SECRET_MARKER,
          ownerSignOffRef: 'owner-signoff-ref-1',
        },
        { sourceId: 'G0-SRC-002', status: 'Deferred' },
        { sourceId: 'G0-SRC-003', status: 'Not started' },
      ],
    };
    const result = await store.save(progressed as never, 1);
    assert.equal(result.version, 2);
    assert.equal(result.summary.total, 3);
    assert.equal(result.summary.clearedClaimed, 1);
    // Progression through persistence still closes nothing.
    assert.equal(result.gate0Closed, false);
    assert.equal(result.launchReady, false);
  });

  it('mutating the input after save does not alter the stored register', async () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const input = clearedRecord() as unknown as {
      sources: { status: string; evidence?: Record<string, unknown> }[];
    };
    await store.save(input as never, null);
    input.sources[0].status = 'Deferred';
    if (input.sources[0].evidence) input.sources[0].evidence.termsSha256 = 'c'.repeat(64);
    const loaded = await store.loadState();
    assert.equal(loaded?.summary.clearedClaimed, 1);
    assert.deepEqual(loaded?.record, clearedRecord());
  });

  it('backend read/write errors fail closed without echoing backend text', async () => {
    const failing: Gate0RegisterCasBackend = {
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
      new CasGate0Register(failing).loadState(),
      'UNAVAILABLE',
    );
    assert.ok(!err.message.includes('secret backend detail'));

    const inner = new InMemoryGate0RegisterCasBackend();
    const writeFails: Gate0RegisterCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => {
        throw new Error('secret backend detail');
      },
    };
    const err2 = await assertPersistenceError(
      new CasGate0Register(writeFails).save(blockedRecord(), null),
      'UNAVAILABLE',
    );
    assert.ok(!err2.message.includes('secret backend detail'));
    assert.equal(await new CasGate0Register(inner).loadState(), null);
  });

  it('configuration fails closed: missing/mismatched backend, requireDurable, bad id', () => {
    assert.throws(() => new CasGate0Register(undefined as never), Gate0RegisterPersistenceError);
    assert.throws(
      () => new CasGate0Register({ ...durable(), durable: false }),
      Gate0RegisterPersistenceError,
    );
    assert.throws(
      () => new CasGate0Register(new InMemoryGate0RegisterCasBackend(), { requireDurable: true }),
      Gate0RegisterPersistenceError,
    );
    const ok = new CasGate0Register(durable(), { requireDurable: true });
    assert.equal(ok.kind, 'durable');
    assert.equal(ok.durable, true);
    assert.throws(
      () => new CasGate0Register(durable(), { registerId: 'bad id @x' }),
      Gate0RegisterPersistenceError,
    );
    assert.throws(() => gate0RegisterKey('bad/key'), Gate0RegisterPersistenceError);
  });

  it('separate register ids are isolated on one backend', async () => {
    const backend = new InMemoryGate0RegisterCasBackend();
    const a = new CasGate0Register(backend, { registerId: 'gate0-a' });
    const b = new CasGate0Register(backend, { registerId: 'gate0-b' });
    await a.save(blockedRecord(), null);
    assert.equal(await b.loadState(), null);
    assert.equal((await a.loadState())?.version, 1);
  });

  it('checksum is deterministic regardless of input source order', () => {
    const sources = blockedRecord().sources;
    const a = buildGate0RegisterEnvelope('default', 1, sources);
    const b = buildGate0RegisterEnvelope('default', 1, [...sources].reverse());
    assert.equal(a.checksum, b.checksum);
    assert.deepEqual(a, b);
    assert.ok(Object.isFrozen(a));
    assert.ok(Object.isFrozen(a.sources));
    assert.ok(Object.isFrozen(a.sources[0]));
  });

  it('no delete/remove surface exists on store or in-memory backend', () => {
    const store = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const backend = new InMemoryGate0RegisterCasBackend();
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

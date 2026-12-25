import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CasPrivacyDispositionRegister,
  InMemoryPrivacyDispositionCasBackend,
  PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA,
  PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION,
  PrivacyDispositionPersistenceError,
  buildPrivacyDispositionEnvelope,
  parsePrivacyDispositionEnvelope,
  privacyDispositionRegisterKey,
  type PrivacyDispositionCasBackend,
} from '../../lib/privacy-disposition-persistence.server';
import {
  createQuarantinedDisposition,
  dispositionEligibility,
  transitionPrivacyDisposition,
  type PrivacyDispositionEntry,
} from '../../lib/privacy-disposition.server';

const T0 = '2026-12-26T00:00:00.000Z';
const T1 = '2026-12-26T01:00:00.000Z';
const T2 = '2026-12-26T02:00:00.000Z';
const T3 = '2026-12-26T03:00:00.000Z';

function quarantined(id = 'holdout-001'): PrivacyDispositionEntry {
  return createQuarantinedDisposition({
    itemId: id,
    reviewerId: 'rev-intake',
    reviewerRole: 'privacy-reviewer',
    reasonCode: 'privacy-holdout-flagged',
    at: T0,
  });
}

function cleared(id = 'holdout-002'): PrivacyDispositionEntry {
  const review = transitionPrivacyDisposition(quarantined(id), {
    action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
    reasonCode: 'review-started', at: T1,
  });
  const approved = transitionPrivacyDisposition(review, {
    action: 'approve-clearance', reviewerId: 'rev-senior-a',
    reviewerRole: 'senior-privacy-reviewer', reasonCode: 'no-personal-data-found', at: T2,
  });
  return transitionPrivacyDisposition(approved, {
    action: 'clear-for-level-b', reviewerId: 'rev-dpo-b',
    reviewerRole: 'data-protection-officer', reasonCode: 'redaction-verified', at: T3,
  });
}

function durable(inner = new InMemoryPrivacyDispositionCasBackend()): PrivacyDispositionCasBackend {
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
): Promise<PrivacyDispositionPersistenceError> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof PrivacyDispositionPersistenceError, `expected persistence error, got ${String(e)}`);
    assert.equal((e as PrivacyDispositionPersistenceError).code, code);
    assert.ok(!e.message.includes('holdout-'), 'must not echo item ids');
    return e as PrivacyDispositionPersistenceError;
  }
  assert.fail(`expected PrivacyDispositionPersistenceError ${code}`);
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
    .update(`clpa-privacy-disposition-envelope-v1\n${canonical(rest)}`, 'utf8')
    .digest('hex');
  return { ...rest, checksum };
}

describe('CAS privacy-disposition register persistence', () => {
  it('save/load round-trips across wrappers; result is counts/status only, Level B cap kept', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend);
    assert.equal(await store.loadState(), null);
    assert.equal((await store.summary()).total, 0);

    const result = await store.save([cleared(), quarantined()], null);
    assert.equal(result.status, 'saved');
    assert.equal(result.version, 1);
    assert.equal(result.deletionPerformed, false);
    assert.equal(result.summary.total, 2);
    assert.equal(result.summary.quarantined, 1);
    assert.equal(result.summary.clearedForLevelB, 1);
    assert.equal(result.summary.levelA, 0);
    assert.equal(result.summary.officialVerified, 0);
    assert.equal(result.summary.gate0, 'open');
    assert.ok(!JSON.stringify(result).includes('holdout-'), 'save result must not carry ids');

    const restarted = new CasPrivacyDispositionRegister(backend);
    const loaded = await restarted.loadState();
    assert.ok(loaded);
    assert.equal(loaded.version, 1);
    // Entries are stored sorted by opaque item id (canonical order).
    assert.deepEqual(loaded.entries.map((e) => e.itemId), ['holdout-001', 'holdout-002']);
    assert.deepEqual(loaded.entries[1], cleared());
    const eligibility = dispositionEligibility(loaded.entries[1]);
    assert.equal(eligibility.maxLevel, 'B');
    assert.equal(eligibility.levelA, false);
    assert.equal(eligibility.officialVerified, false);

    const envelope = parsePrivacyDispositionEnvelope(
      await backend.read(privacyDispositionRegisterKey()),
    );
    assert.equal(envelope.schema, PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA);
    assert.equal(envelope.schemaVersion, PRIVACY_DISPOSITION_PERSISTENCE_SCHEMA_VERSION);
    assert.deepEqual(
      Object.keys(envelope).sort(),
      ['checksum', 'entries', 'registerId', 'schema', 'schemaVersion', 'version'],
    );
  });

  it('version CAS: stale or wrong expected version fails closed and writes nothing', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend);
    await assertPersistenceError(store.save([quarantined()], 1), 'VERSION_CONFLICT');
    assert.equal(await store.loadState(), null);

    await store.save([quarantined()], null);
    await assertPersistenceError(store.save([quarantined()], null), 'VERSION_CONFLICT');
    await assertPersistenceError(store.save([quarantined()], 7), 'VERSION_CONFLICT');
    await assertPersistenceError(
      store.save([quarantined()], 'one' as never),
      'INVALID_INPUT',
    );
    const loaded = await store.loadState();
    assert.equal(loaded?.version, 1);

    const next = await store.save([quarantined(), quarantined('holdout-003')], 1);
    assert.equal(next.version, 2);
    assert.equal(next.summary.total, 2);
  });

  it('backend CAS losing a race fails closed without overwriting', async () => {
    const inner = new InMemoryPrivacyDispositionCasBackend();
    const winner = new CasPrivacyDispositionRegister(inner);
    await winner.save([quarantined()], null);
    const racing: PrivacyDispositionCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    const loser = new CasPrivacyDispositionRegister(racing);
    await assertPersistenceError(
      loser.save([quarantined(), quarantined('holdout-009')], 1),
      'VERSION_CONFLICT',
    );
    assert.equal((await winner.loadState())?.entries.length, 1);
  });

  it('checksum tampering or corruption on load fails closed', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend);
    await store.save([quarantined()], null);
    const key = privacyDispositionRegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;

    const tampered = structuredClone(raw) as { entries: { state: string }[] };
    tampered.entries[0].state = 'cleared-for-level-b';
    backend.seedRawForTests(key, tampered);
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    await assertPersistenceError(store.summary(), 'CORRUPT_RECORD');

    backend.seedRawForTests(key, { ...raw, checksum: 'f'.repeat(64) });
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    backend.seedRawForTests(key, { ...raw, checksum: 'not-hex' });
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    backend.seedRawForTests(key, 'garbage');
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
  });

  it('schema tag/version, unknown fields and register identity are validated', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend, { registerId: 'pilot-holdouts' });
    await store.save([quarantined()], null);
    const key = privacyDispositionRegisterKey('pilot-holdouts');
    const raw = (await backend.read(key)) as Record<string, unknown>;

    for (const bad of [
      resign({ ...raw, schema: 'other-register' }),
      resign({ ...raw, schemaVersion: 2 }),
      resign({ ...raw, registerId: 'someone-else' }),
      resign({ ...raw, version: 0 }),
      resign({ ...raw, version: 1.5 }),
      resign({ ...raw, entries: 'nope' }),
      { ...resign({ ...raw, extraField: true }) },
    ]) {
      backend.seedRawForTests(key, bad);
      await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
    }
    assert.throws(
      () => parsePrivacyDispositionEnvelope(raw, 'different-register'),
      PrivacyDispositionPersistenceError,
    );
  });

  it('forged cleared entry fails closed even with a recomputed checksum', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend);
    await store.save([quarantined()], null);
    const key = privacyDispositionRegisterKey();
    const raw = (await backend.read(key)) as Record<string, unknown>;
    const forged = structuredClone(raw) as { entries: Record<string, unknown>[] };
    // Claim clearance without the four-eyes history; checksum re-signed.
    forged.entries[0] = { ...forged.entries[0], state: 'cleared-for-level-b' };
    backend.seedRawForTests(key, resign(forged as Record<string, unknown>));
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
  });

  it('opaque ids only: personal-data fields and PII-shaped ids are rejected, nothing written', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend);
    const withEmail = { ...quarantined(), email: 'person@example.com' };
    const withName = { ...quarantined(), name: 'A Person' };
    const withLevel = { ...cleared(), level: 'A' };
    for (const bad of [withEmail, withName, withLevel]) {
      await assertPersistenceError(store.save([bad as never], null), 'INVALID_INPUT');
    }
    await assertPersistenceError(
      store.save([{ ...quarantined(), itemId: 'person@example.com' }], null),
      'INVALID_INPUT',
    );
    const badReviewer = structuredClone(quarantined()) as unknown as {
      history: { reviewerId: string }[];
    };
    badReviewer.history[0].reviewerId = 'Real Name';
    await assertPersistenceError(store.save([badReviewer as never], null), 'INVALID_INPUT');
    assert.equal(await store.loadState(), null);
  });

  it('duplicate item ids and malformed entry lists are rejected', async () => {
    const store = new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend());
    await assertPersistenceError(
      store.save([quarantined(), quarantined()], null),
      'INVALID_INPUT',
    );
    await assertPersistenceError(store.save('nope' as never, null), 'INVALID_INPUT');
    await assertPersistenceError(store.save([null as never], null), 'INVALID_INPUT');
    assert.equal(await store.loadState(), null);
  });

  it('no deletion: removing an item or rolling back history fails closed', async () => {
    const store = new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend());
    const review = transitionPrivacyDisposition(quarantined(), {
      action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'review-started', at: T1,
    });
    await store.save([review, quarantined('holdout-003')], null);
    await assertPersistenceError(store.save([review], 1), 'INVALID_INPUT');
    await assertPersistenceError(
      store.save([quarantined(), quarantined('holdout-003')], 1),
      'INVALID_INPUT',
    );
    await assertPersistenceError(store.save([], 1), 'INVALID_INPUT');
    const loaded = await store.loadState();
    assert.equal(loaded?.version, 1);
    assert.equal(loaded?.entries.length, 2);
    // Forward transition of an existing item is allowed.
    const excluded = transitionPrivacyDisposition(review, {
      action: 'permanently-exclude', reviewerId: 'rev-senior-a',
      reviewerRole: 'senior-privacy-reviewer', reasonCode: 'personal-data-present', at: T2,
    });
    const result = await store.save([excluded, quarantined('holdout-003')], 1);
    assert.equal(result.version, 2);
    assert.equal(result.summary.permanentlyExcluded, 1);
    assert.equal(result.deletionPerformed, false);
  });

  it('backend read/write errors fail closed without echoing backend text', async () => {
    const failing: PrivacyDispositionCasBackend = {
      kind: 'durable',
      durable: true,
      read: async () => { throw new Error('secret backend detail holdout-001'); },
      compareAndSwap: async () => { throw new Error('secret backend detail'); },
    };
    const store = new CasPrivacyDispositionRegister(failing);
    const err = await assertPersistenceError(store.loadState(), 'UNAVAILABLE');
    assert.ok(!err.message.includes('secret backend detail'));

    const inner = new InMemoryPrivacyDispositionCasBackend();
    const writeFails: PrivacyDispositionCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => { throw new Error('secret backend detail'); },
    };
    const err2 = await assertPersistenceError(
      new CasPrivacyDispositionRegister(writeFails).save([quarantined()], null),
      'UNAVAILABLE',
    );
    assert.ok(!err2.message.includes('secret backend detail'));
  });

  it('configuration fails closed: missing/mismatched backend, requireDurable, bad options', () => {
    assert.throws(
      () => new CasPrivacyDispositionRegister(undefined as never),
      PrivacyDispositionPersistenceError,
    );
    assert.throws(
      () => new CasPrivacyDispositionRegister({ ...durable(), durable: false }),
      PrivacyDispositionPersistenceError,
    );
    assert.throws(
      () => new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend(), {
        requireDurable: true,
      }),
      PrivacyDispositionPersistenceError,
    );
    const ok = new CasPrivacyDispositionRegister(durable(), { requireDurable: true });
    assert.equal(ok.kind, 'durable');
    assert.equal(ok.durable, true);
    assert.throws(
      () => new CasPrivacyDispositionRegister(durable(), { registerId: 'bad id @x' }),
      PrivacyDispositionPersistenceError,
    );
    assert.throws(
      () => new CasPrivacyDispositionRegister(durable(), { maxEntries: 0 }),
      PrivacyDispositionPersistenceError,
    );
    assert.throws(
      () => privacyDispositionRegisterKey('bad/key'),
      PrivacyDispositionPersistenceError,
    );
  });

  it('entry cap fails closed on save and on load', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const store = new CasPrivacyDispositionRegister(backend, { maxEntries: 1 });
    await assertPersistenceError(
      store.save([quarantined(), quarantined('holdout-003')], null),
      'INVALID_INPUT',
    );
    const big = new CasPrivacyDispositionRegister(backend);
    await big.save([quarantined(), quarantined('holdout-003')], null);
    await assertPersistenceError(store.loadState(), 'CORRUPT_RECORD');
  });

  it('checksum is deterministic regardless of input entry order', () => {
    const a = buildPrivacyDispositionEnvelope('default', 1, [cleared(), quarantined()]);
    const b = buildPrivacyDispositionEnvelope('default', 1, [quarantined(), cleared()]);
    assert.equal(a.checksum, b.checksum);
    assert.deepEqual(a, b);
    assert.match(a.checksum, /^[a-f0-9]{64}$/);
  });

  it('no delete/remove surface exists on store or in-memory backend', () => {
    const store = new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend());
    const backend = new InMemoryPrivacyDispositionCasBackend();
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

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasConsentRetentionLedger,
  InMemoryConsentCasBackend,
  buildConsentLedgerEnvelope,
  consentLedgerKey,
  parseConsentLedgerEnvelope,
  resolveCasConsentRetentionLedger,
  type ConsentCasBackend,
} from '../../lib/consent-retention-persistence.server';
import {
  CONSENT_LEDGER_GENESIS_HASH,
  ConsentRetentionRequestError,
  ConsentRetentionUnavailableError,
  verifyConsentChain,
} from '../../lib/consent-retention.server';

const T = '2026-12-26T00:00:00.000Z';
const grant = (eventId: string, extra: object = {}) => ({
  eventId,
  uid: 'user-42',
  purpose: 'analytics',
  action: 'grant' as const,
  occurredAt: T,
  noticeVersion: '2026-12-25',
  ...extra,
});

function durable(inner = new InMemoryConsentCasBackend()): ConsentCasBackend {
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
    assert.ok(e instanceof ConsentRetentionUnavailableError, `expected unavailable, got ${String(e)}`);
    assert.equal((e as ConsentRetentionUnavailableError).status, 503);
    assert.ok(!e.message.includes('user-42'), 'must not echo uid');
    return e;
  }
  assert.fail('expected ConsentRetentionUnavailableError');
}

describe('CAS consent-retention persistence', () => {
  it('append round-trips, survives new wrapper, verifies chain, consent resolution works', async () => {
    const backend = new InMemoryConsentCasBackend();
    const ledger = new CasConsentRetentionLedger(backend);
    assert.equal(await ledger.headHash(), CONSENT_LEDGER_GENESIS_HASH);
    assert.deepEqual(await ledger.list(), []);
    assert.equal(await ledger.canProcess('user-42', 'analytics'), false);
    const a = await ledger.append(grant('evt-1'));
    const b = await ledger.append(grant('evt-2', { action: 'withdraw' }));
    assert.equal(a.seq, 0);
    assert.equal(b.seq, 1);
    assert.equal(b.prevHash, a.eventHash);
    const restarted = new CasConsentRetentionLedger(backend);
    const events = await restarted.list();
    assert.equal(events.length, 2);
    assert.equal(verifyConsentChain(events).ok, true);
    assert.equal((await restarted.verifyChain()).ok, true);
    assert.equal(await restarted.headHash(), b.eventHash);
    assert.equal((await restarted.currentConsent('user-42', 'analytics')).status, 'withdrawn');
    assert.equal(await restarted.canProcess('user-42', 'analytics'), false);
    assert.equal((await restarted.currentConsent('user-42', 'nope')).status, 'unknown_purpose');
    const env = parseConsentLedgerEnvelope(await backend.read(consentLedgerKey()));
    assert.equal(env.version, 2);
    assert.equal(env.headHash, b.eventHash);
    assert.deepEqual(
      Object.keys(env.events[0]).sort(),
      ['action', 'eventHash', 'eventId', 'noticeVersion', 'occurredAt', 'prevHash', 'purpose', 'seq', 'uid', 'version'],
    );
  });

  it('production refuses non-durable/missing backend; durable accepted via resolver', async () => {
    const store = resolveCasConsentRetentionLedger({
      backend: durable(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    assert.throws(
      () => new CasConsentRetentionLedger(new InMemoryConsentCasBackend(), { env: { NODE_ENV: 'production' } }),
      ConsentRetentionUnavailableError,
    );
    assert.throws(
      () => resolveCasConsentRetentionLedger({ env: { NODE_ENV: 'production' } }),
      ConsentRetentionUnavailableError,
    );
    assert.throws(
      () => new CasConsentRetentionLedger({ ...durable(), durable: false } as ConsentCasBackend),
      ConsentRetentionUnavailableError,
    );
    assert.throws(() => new CasConsentRetentionLedger(undefined as never), ConsentRetentionUnavailableError);
    assert.throws(() => new CasConsentRetentionLedger(durable(), { maxAttempts: 0 }), ConsentRetentionUnavailableError);
    assert.throws(() => new CasConsentRetentionLedger(durable(), { maxEvents: 10_001 }), ConsentRetentionUnavailableError);
    assert.throws(() => new CasConsentRetentionLedger(durable(), { ledgerId: 'bad id @x' }), ConsentRetentionUnavailableError);
    assert.throws(
      () => resolveCasConsentRetentionLedger({ env: { NODE_ENV: 'development' } }),
      ConsentRetentionUnavailableError,
    );
    const dev = resolveCasConsentRetentionLedger({
      backend: new InMemoryConsentCasBackend(),
      env: { NODE_ENV: 'development' },
    });
    assert.equal(dev.kind, 'in-memory');
    assert.equal(dev.durable, false);
  });

  it('concurrent appends from two wrappers both land via CAS retry, no fork', async () => {
    const backend = durable();
    const s1 = new CasConsentRetentionLedger(backend);
    const s2 = new CasConsentRetentionLedger(backend);
    const [a, b] = await Promise.all([s1.append(grant('evt-a')), s2.append(grant('evt-b'))]);
    assert.notEqual(a.seq, b.seq);
    const events = await s1.list();
    assert.equal(events.length, 2);
    assert.equal(verifyConsentChain(events).ok, true);
  });

  it('persistent CAS conflict fails closed after bounded attempts, writes nothing', async () => {
    const inner = new InMemoryConsentCasBackend();
    let swaps = 0;
    const conflict: ConsentCasBackend = {
      kind: 'durable', durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => { swaps += 1; return false; },
    };
    const ledger = new CasConsentRetentionLedger(conflict, { maxAttempts: 3 });
    await assertUnavailable(ledger.append(grant('evt-1')));
    assert.equal(swaps, 3);
    assert.equal(await inner.read(consentLedgerKey()), null);
  });

  it('corruption fails closed: bad checksum, unknown field, tampered event, head/version mismatch, smuggled PII field', async () => {
    const backend = new InMemoryConsentCasBackend();
    const ledger = new CasConsentRetentionLedger(backend);
    await ledger.append(grant('evt-1'));
    const good = (await backend.read(consentLedgerKey())) as Record<string, unknown>;

    const cases: unknown[] = [
      { ...good, checksum: 'f'.repeat(64) },
      { ...good, extra: 'x' },
      { ...good, headHash: 'e'.repeat(64) },
      { ...good, version: 99 },
      { ...good, ledgerId: 'other' },
      { ...good, schemaVersion: 2 },
      'not-a-record',
      { ...good, events: [{ ...(good.events as object[])[0], email: 'user-42@example.com' }] },
      { ...good, events: [{ ...(good.events as object[])[0], action: 'withdraw' }] },
      { ...good, events: [{ ...(good.events as object[])[0], uid: 'user-42@example.com' }] },
    ];
    for (const raw of cases) {
      backend.seedRawForTests(consentLedgerKey(), raw);
      await assertUnavailable(ledger.list());
      await assertUnavailable(ledger.append(grant('evt-2')));
    }
    // Untouched good record still loads.
    backend.seedRawForTests(consentLedgerKey(), good);
    assert.equal((await ledger.list()).length, 1);
  });

  it('backend read/write errors fail closed without echoing backend text', async () => {
    const readFail: ConsentCasBackend = {
      kind: 'durable', durable: true,
      read: async () => { throw new Error('secret-backend-detail user-42'); },
      compareAndSwap: async () => true,
    };
    const err = await assertUnavailable(new CasConsentRetentionLedger(readFail).list());
    assert.ok(!err.message.includes('secret-backend-detail'));
    const writeFail: ConsentCasBackend = {
      kind: 'durable', durable: true,
      read: async () => null,
      compareAndSwap: async () => { throw new Error('secret-backend-detail'); },
    };
    const err2 = await assertUnavailable(new CasConsentRetentionLedger(writeFail).append(grant('evt-1')));
    assert.ok(!err2.message.includes('secret-backend-detail'));
  });

  it('invalid/duplicate appends are caller errors and write nothing; cap fails closed', async () => {
    const backend = new InMemoryConsentCasBackend();
    const ledger = new CasConsentRetentionLedger(backend, { maxEvents: 2 });
    await assert.rejects(ledger.append(grant('evt-x', { purpose: 'unknown-purpose' })), ConsentRetentionRequestError);
    await assert.rejects(ledger.append(grant('evt-x', { uid: 'user-42@example.com' })), ConsentRetentionRequestError);
    assert.equal(await backend.read(consentLedgerKey()), null);
    await ledger.append(grant('evt-1'));
    await assert.rejects(ledger.append(grant('evt-1')), ConsentRetentionRequestError);
    await ledger.append(grant('evt-2'));
    await assertUnavailable(ledger.append(grant('evt-3')));
    assert.equal((await ledger.list()).length, 2);
  });

  it('deletion is never performed: no delete API, eligibility dry-run only', async () => {
    const ledger = new CasConsentRetentionLedger(new InMemoryConsentCasBackend());
    const anyLedger = ledger as unknown as Record<string, unknown>;
    for (const name of ['delete', 'remove', 'purge', 'erase', 'truncate', 'clear']) {
      assert.equal(anyLedger[name], undefined, `must not expose ${name}`);
    }
    const eligible = ledger.evaluateDeletionEligibility({
      category: 'analytics_events',
      createdAt: '2020-01-01T00:00:00.000Z',
      now: T,
    });
    assert.equal(eligible.eligible, true);
    assert.equal(eligible.dryRun, true);
    assert.equal(eligible.deletionPerformed, false);
    const held = ledger.evaluateDeletionEligibility({
      category: 'consent_records',
      createdAt: '2020-01-01T00:00:00.000Z',
      now: T,
    });
    assert.equal(held.eligible, false);
    assert.equal(held.deletionPerformed, false);
  });

  it('envelope builder/parser round-trip and separate ledgerIds are isolated', async () => {
    const backend = new InMemoryConsentCasBackend();
    const a = new CasConsentRetentionLedger(backend, { ledgerId: 'alpha' });
    const b = new CasConsentRetentionLedger(backend, { ledgerId: 'beta' });
    const evt = await a.append(grant('evt-1'));
    assert.deepEqual(await b.list(), []);
    const env = buildConsentLedgerEnvelope('alpha', [evt]);
    assert.equal(parseConsentLedgerEnvelope(env, 'alpha').headHash, evt.eventHash);
    assert.throws(() => parseConsentLedgerEnvelope(env, 'beta'), ConsentRetentionUnavailableError);
    assert.notEqual(consentLedgerKey('alpha'), consentLedgerKey('beta'));
  });
});

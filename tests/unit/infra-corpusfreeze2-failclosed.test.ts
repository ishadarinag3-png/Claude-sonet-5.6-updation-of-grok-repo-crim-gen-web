import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildCorpusFreeze, checkQuarantineLeak, createReadOnlyCorpusView,
  hashCorpusText, reconcileCorpusFreeze, verifyCorpusFreeze,
} from '../../lib/corpus-freeze.server';
import { verifyCorpusReconciliation } from '../../lib/corpus-reconciliation.server';
import {
  CasGate0Register, Gate0RegisterPersistenceError, InMemoryGate0RegisterCasBackend,
  buildGate0RegisterEnvelope, gate0RegisterKey, parseGate0RegisterEnvelope,
} from '../../lib/gate0-register-persistence.server';
import {
  CasOwnerDecisionRegister, InMemoryOwnerDecisionCasBackend,
  OwnerDecisionPersistenceError, buildOwnerDecisionEnvelope,
  ownerDecisionRegisterKey, parseOwnerDecisionEnvelope,
} from '../../lib/owner-decisions-persistence.server';
import {
  CasPrivacyDispositionRegister, InMemoryPrivacyDispositionCasBackend,
  PrivacyDispositionPersistenceError, buildPrivacyDispositionEnvelope,
  parsePrivacyDispositionEnvelope, privacyDispositionRegisterKey,
} from '../../lib/privacy-disposition-persistence.server';
import {
  CONSENT_VOCABULARY_MAPPING, CONSENT_VOCABULARY_POLICY, buildMappingAuditRecord,
  computeMappingFingerprint, evaluateMappedDeletionEligibility, mapConsentPurpose,
  validateConsentVocabularyMapping,
} from '../../lib/consent-vocabulary.server';
import { createOwnerDecisionRegister, recordOwnerDecision } from '../../lib/owner-decisions.server';
import { createQuarantinedDisposition } from '../../lib/privacy-disposition.server';

// Fail-closed residuals: bogus declarations, NaN/string counts/checksums,
// truthy-string flags, flipping getters. Gate 0 stays open, Level A 0,
// no deployment, payments/external AI OFF. Synthetic fixtures only.
const any = (v: unknown) => v as never;
const H = (c: string) => c.repeat(64);
const flipping = <T,>(first: T, rest: T) => {
  let n = 0;
  return () => (++n === 1 ? first : rest);
};

const freezeRecords = [
  { id: 'syn-b-1', level: 'B' as const, text: 'Synthetic B.', chunkCount: 2 },
  { id: 'syn-d-1', level: 'D' as const, text: 'Synthetic D.', chunkCount: 1 },
];
const freeze = () => buildCorpusFreeze({
  corpusId: 'synthetic-v1', frozenAt: '2026-12-26T00:00:00.000Z', records: freezeRecords,
});

describe('corpus-freeze fail-closed residuals', () => {
  it('malformed build input throws CorpusFreezeError, never TypeError/success', () => {
    for (const bad of [
      null, undefined, 'x', 42,
      { corpusId: 42, frozenAt: '2026-12-26T00:00:00.000Z', records: [] },
      { corpusId: ' padded ', frozenAt: '2026-12-26T00:00:00.000Z', records: [] },
      { corpusId: 'x'.repeat(300), frozenAt: '2026-12-26T00:00:00.000Z', records: [] },
      { corpusId: 'x', frozenAt: 20261226, records: [] },
      { corpusId: 'x', frozenAt: '2026-13-40T99:99:99Z', records: [] },
      { corpusId: 'x', frozenAt: '2026-12-26', records: [] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: 'nope' },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z' },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [null] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: ' padded ', level: 'B', text: 't' }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 't', chunkCount: '2' }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 't', chunkCount: NaN }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 't', chunkCount: 2 ** 53 }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 42 }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', sha256: H('A') }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 't', quarantineReason: 42 }] },
      { corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [{ id: 'a', level: 'B', text: 't', officialVerified: true }] },
    ]) {
      assert.throws(() => buildCorpusFreeze(any(bad)), /./, JSON.stringify(bad));
      try { buildCorpusFreeze(any(bad)); } catch (e) {
        assert.equal((e as Error).name, 'CorpusFreezeError', String(e));
      }
    }
    assert.throws(() => hashCorpusText(any(42)), /./);
    try { hashCorpusText(any(null)); } catch (e) {
      assert.equal((e as Error).name, 'CorpusFreezeError');
    }
  });

  it('flipping record getters cannot relabel level/id after checks', () => {
    const record = { id: 'syn-1', text: 't', chunkCount: 1 } as Record<string, unknown>;
    Object.defineProperty(record, 'level', { enumerable: true, get: flipping('B', 'A') });
    const m = buildCorpusFreeze(any({
      corpusId: 'x', frozenAt: '2026-12-26T00:00:00.000Z', records: [record],
    }));
    // Snapshot-once: whichever single value was read is used consistently.
    assert.equal(m.entries[0].level, 'B');
    assert.equal(m.counts.levelA, 0);
    assert.equal(verifyCorpusFreeze(m).ok, true);
  });

  it('verify returns ok:false (never throws, never ok) on malformed manifests', () => {
    const m = freeze();
    const crafted = (over: Record<string, unknown>) => any({ ...m, ...over });
    for (const bad of [
      null, undefined, 'x', 42, [], {},
      crafted({ entries: 'nope' }),
      crafted({ entries: {} }),
      crafted({ entries: [null] }),
      crafted({ entries: [{ ...m.entries[0], chunkCount: '2' }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], chunkCount: NaN }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], chunkCount: -1 }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], chunkCount: 1.5 }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], id: '' }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], id: 42 }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[0], quarantined: 'false' }, m.entries[1]] }),
      crafted({ entries: [{ ...m.entries[1], quarantined: false }, m.entries[0]] }),
      crafted({ entries: m.entries.map((e) => ({ ...e, officialVerified: true })) }),
      crafted({ counts: null }),
      crafted({ counts: { ...m.counts, chunks: '3' } }),
      crafted({ counts: { ...m.counts, levelA: NaN } }),
      crafted({ counts: { ...m.counts, extra: 0 } }),
      crafted({ corpusId: '' }),
      crafted({ corpusId: 42 }),
      crafted({ frozenAt: 'not-a-date' }),
      crafted({ frozenAt: 42 }),
      crafted({ manifestHash: H('A') }),
      crafted({ manifestHash: 42 }),
      crafted({ synthetic: 'true' }),
      crafted({ gate0: 'closed' }),
      crafted({ commercialUse: 'false' }),
      crafted({ officialVerifiedBadgeAllowed: 'false' }),
      crafted({ extraClaim: 'officially verified' }),
    ]) {
      const r = verifyCorpusFreeze(any(bad));
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.ok(r.errors.length > 0);
    }
    // Self-consistent crafted hash cannot launder a string chunkCount.
    const entries = [{ ...m.entries[0], chunkCount: '2' }, m.entries[1]];
    const counts = { ...m.counts, chunks: '02', searchableChunks: '02' };
    const payload = JSON.stringify({
      version: 1, corpusId: m.corpusId, frozenAt: m.frozenAt, counts, entries,
    });
    const hash = createHash('sha256').update(payload, 'utf8').digest('hex');
    assert.equal(verifyCorpusFreeze(any({ ...m, entries, counts, manifestHash: hash })).ok, false);
  });

  it('flipping manifest getters cannot pass verify then serve another corpus', () => {
    const m = freeze();
    const evil = { ...m } as Record<string, unknown>;
    Object.defineProperty(evil, 'entries', {
      enumerable: true,
      get: flipping(m.entries, m.entries.map((e) => ({ ...e, level: 'A', quarantined: false }))),
    });
    // Either verification fails or reconciliation/view uses the verified set.
    const view = createReadOnlyCorpusView(any(evil), freezeRecords);
    assert.deepEqual(view.listSearchableIds(), ['syn-b-1']);
    assert.equal(view.getSearchable('syn-d-1'), null);
    assert.equal(view.gate0, 'open');
    assert.equal(view.officialVerifiedBadgeAllowed, false);
  });

  it('quarantine leak oracle fails closed on malformed manifest/candidates', () => {
    const m = freeze();
    for (const bad of [null, undefined, {}, { entries: 'x' }, { entries: [null] }]) {
      assert.equal(checkQuarantineLeak(any(bad), []).ok, false, JSON.stringify(bad));
    }
    // Level D with quarantined flag flipped off is still quarantined.
    const tampered = { ...m, entries: m.entries.map((e) => ({ ...e, quarantined: false })) };
    const leak = checkQuarantineLeak(any(tampered), ['syn-d-1']);
    assert.equal(leak.ok, false);
    assert.deepEqual(leak.leakIds, ['syn-d-1']);
    for (const badIds of [null, undefined, 42, 'syn-d-1', [42], [null]]) {
      assert.equal(checkQuarantineLeak(m, any(badIds)).ok, false, JSON.stringify(badIds));
    }
    assert.equal(checkQuarantineLeak(m, ['syn-b-1']).ok, true);
  });

  it('reconcile/view reject malformed actual records', () => {
    const m = freeze();
    for (const bad of [null, undefined, 'x', [null], [{ id: 'syn-b-1', level: 'Z', text: 't' }]]) {
      assert.throws(() => reconcileCorpusFreeze(m, any(bad)));
      assert.throws(() => createReadOnlyCorpusView(m, any(bad)));
    }
  });
});

describe('corpus-reconciliation fail-closed residuals', () => {
  const base = [
    { id: 'syn-1', caseId: 'CASE-1', disposition: 'extracted', level: 'B', canonicalTextHash: H('a'), textLength: 10, chunks: [{ id: 'c1', start: 0, end: 10 }] },
    { id: 'syn-2', caseId: 'CASE-2', disposition: 'quarantined', level: 'D', canonicalTextHash: H('d') },
  ];
  const input = (over: Record<string, unknown> = {}) => any({
    synthetic: true, fetchedCount: 2, records: base, publishableIds: ['syn-1'], ...over,
  });

  it('bogus declarations fail closed', () => {
    assert.equal(verifyCorpusReconciliation(input()).ok, true);
    for (const bad of [
      input({ synthetic: 'true' }),
      input({ fetchedCount: '2' }),
      input({ fetchedCount: NaN }),
      input({ requireNonOverlappingChunks: 'false' }),
      input({ publishableIds: 'syn-1' }),
      input({ publishableIds: [42] }),
      input({ records: [{ ...base[0], publishable: 'false' }, base[1]] }),
      input({ records: [base[0], { ...base[1], publishable: 'true' }] }),
      input({ records: [{ ...base[0], textLength: '10' }, base[1]] }),
      input({ records: [{ ...base[0], textLength: NaN, chunks: [] }, base[1]] }),
      input({ records: [{ ...base[0], chunks: [{ id: 42, start: 0, end: 5 }] }, base[1]] }),
      input({ records: [{ ...base[0], chunks: [{ id: '', start: 0, end: 5 }] }, base[1]] }),
      input({ records: [{ ...base[0], id: ' padded ' }, base[1]] }),
      input({ records: [{ ...base[0], caseId: 'CASE\n1' }, base[1]] }),
      input({ records: [{ ...base[0], officialMatchEvidence: 42 }, base[1]] }),
      input({ records: [{ ...base[0], level: 'A', officialMatchEvidence: '  ' }, base[1]] }),
      input({ records: [{ ...base[0], disposition: 'published' }, base[1]] }),
      input({ records: [{ ...base[0], variant: 'original' }, base[1]] }),
      null, undefined, 'x', { synthetic: true, fetchedCount: 0, records: 'x' },
    ]) {
      const r = verifyCorpusReconciliation(any(bad));
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.equal(r.gate0, 'open');
      assert.equal(r.officialVerifiedBadgeAllowed, false);
    }
  });

  it('flipping getters cannot turn quarantined into publishable extracted', () => {
    const record = { ...base[1] } as Record<string, unknown>;
    Object.defineProperty(record, 'disposition', { enumerable: true, get: flipping('quarantined', 'extracted') });
    Object.defineProperty(record, 'level', { enumerable: true, get: flipping('D', 'B') });
    const r = verifyCorpusReconciliation(input({
      records: [base[0], record], publishableIds: ['syn-1', 'syn-2'],
    }));
    assert.equal(r.ok, false);
    assert.ok(r.failures.some((f) => f.code === 'QUARANTINE_LEAK'));
  });
});

// --- CAS persistence common residuals -------------------------------------
const gate0Sources = [
  { sourceId: 'G0-SRC-001', status: 'Deferred' },
  { sourceId: 'G0-SRC-002', status: 'Blocked pending terms/reuse review' },
];
const privacyEntry = () => createQuarantinedDisposition({
  itemId: 'holdout-001', reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
  reasonCode: 'privacy-holdout-flagged', at: '2026-12-26T00:00:00.000Z',
});
const ownerRegister = () => createOwnerDecisionRegister();

describe('CAS persistence bogus kind/durable/options (all three registers)', () => {
  const makers = [
    (b: unknown, o?: unknown) => new CasGate0Register(any(b), any(o)),
    (b: unknown, o?: unknown) => new CasOwnerDecisionRegister(any(b), any(o)),
    (b: unknown, o?: unknown) => new CasPrivacyDispositionRegister(any(b), any(o)),
  ];
  const backend = (over: Record<string, unknown> = {}) => ({
    kind: 'in-memory', durable: false,
    read: async () => null, compareAndSwap: async () => true, ...over,
  });
  it('bogus kind / truthy-string durable / flipping kind refused', () => {
    for (const make of makers) {
      for (const bad of [
        backend({ kind: 'bogus' }),
        backend({ kind: undefined }),
        backend({ kind: 'durable', durable: 'true' }),
        backend({ durable: 'false' }),
        backend({ durable: 0 }),
        backend({ kind: 'in-memory', durable: 'true' }), // requireDurable bypass below
        null, undefined, 'x', {},
        backend({ read: 'x' }),
        backend({ compareAndSwap: null }),
      ]) {
        assert.throws(() => make(bad), /./, JSON.stringify(bad));
      }
      // Truthy-string durable must not satisfy requireDurable.
      assert.throws(() => make(backend({ durable: 'true' }), { requireDurable: true }));
      // Truthy-string requireDurable must not be silently ignored.
      assert.throws(() => make(backend(), { requireDurable: 'true' }));
      assert.throws(() => make(backend(), { requireDurable: 1 }));
      assert.throws(() => make(backend(), null));
      assert.throws(() => make(backend(), 'x'));
      assert.throws(() => make(backend(), { registerId: 42 }));
      assert.throws(() => make(backend(), { unknownOption: true }));
      const flip = backend();
      Object.defineProperty(flip, 'kind', { enumerable: true, get: flipping('in-memory', 'durable') });
      Object.defineProperty(flip, 'durable', { enumerable: true, get: flipping(false, true) });
      const reg = make(flip) as { kind: string; durable: boolean };
      assert.equal(reg.kind, 'in-memory');
      assert.equal(reg.durable, false);
    }
  });

  it('backend read returning undefined / bogus CAS result fails closed', async () => {
    const undef = backend({ read: async () => undefined });
    await assert.rejects(() => new CasGate0Register(any(undef)).loadState(), Gate0RegisterPersistenceError);
    await assert.rejects(() => new CasOwnerDecisionRegister(any(undef)).loadState(), OwnerDecisionPersistenceError);
    await assert.rejects(() => new CasPrivacyDispositionRegister(any(undef)).loadState(), PrivacyDispositionPersistenceError);
    const truthyCas = backend({ compareAndSwap: async () => 'true' });
    await assert.rejects(
      () => new CasGate0Register(any(truthyCas)).save(any({ sources: gate0Sources }), null),
      Gate0RegisterPersistenceError,
    );
  });

  it('flipping backend methods are snapshotted once', async () => {
    const inner = new InMemoryGate0RegisterCasBackend();
    let reads = 0;
    const evil = { kind: 'in-memory', durable: false, compareAndSwap: inner.compareAndSwap.bind(inner) } as Record<string, unknown>;
    Object.defineProperty(evil, 'read', {
      enumerable: true,
      get: () => (++reads === 1 ? inner.read.bind(inner) : async () => { throw new Error('flipped'); }),
    });
    const reg = new CasGate0Register(any(evil));
    assert.equal(await reg.loadState(), null);
    assert.equal((await reg.summary()).gate0Closed, false);
  });
});

describe('gate0 persistence residuals (Gate 0 must stay open)', () => {
  it('flipping status getter cannot persist Cleared without evidence', async () => {
    const source = { sourceId: 'G0-SRC-001' } as Record<string, unknown>;
    // Validator reads status several times; flip late so copy stage sees Cleared.
    let n = 0;
    Object.defineProperty(source, 'status', {
      enumerable: true, get: () => (++n <= 4 ? 'Deferred' : 'Cleared'),
    });
    const reg = new CasGate0Register(new InMemoryGate0RegisterCasBackend());
    const result = await reg.save(any({ sources: [source] }), null);
    assert.equal(result.summary.clearedClaimed, 0);
    assert.equal(result.gate0Closed, false);
    const loaded = await reg.loadState();
    assert.equal(loaded?.summary.clearedClaimed, 0);
    assert.equal(loaded?.gate0Closed, false);
    assert.equal(loaded?.record.sources[0].status, 'Deferred');
    const fresh = { sourceId: 'G0-SRC-001' } as Record<string, unknown>;
    Object.defineProperty(fresh, 'status', { enumerable: true, get: flipping('Deferred', 'Cleared') });
    const env = buildGate0RegisterEnvelope('default', 1, any([fresh]));
    assert.equal(env.sources[0].status, 'Deferred');
  });

  it('malformed envelopes / versions / checksums refused, never gate-closed', () => {
    const env = buildGate0RegisterEnvelope('default', 1, any(gate0Sources));
    assert.equal(parseGate0RegisterEnvelope(env, 'default').version, 1);
    for (const bad of [
      null, 'x', [], { ...env, version: '1' }, { ...env, version: NaN },
      { ...env, version: 1.5 }, { ...env, checksum: H('A') },
      { ...env, checksum: 42 }, { ...env, gate0Closed: true },
      { ...env, sources: 'x' }, { ...env, registerId: 42 },
    ]) {
      assert.throws(() => parseGate0RegisterEnvelope(any(bad), 'default'), Gate0RegisterPersistenceError);
    }
    assert.throws(() => parseGate0RegisterEnvelope(env, any(42)), Gate0RegisterPersistenceError);
    assert.throws(() => buildGate0RegisterEnvelope(any(42), 1, any(gate0Sources)));
    assert.throws(() => buildGate0RegisterEnvelope('default', any('1'), any(gate0Sources)));
    assert.throws(() => gate0RegisterKey(any(null)));
  });

  it('flipping envelope checksum/sources getters cannot launder corrupt record', () => {
    const env = buildGate0RegisterEnvelope('default', 1, any(gate0Sources));
    const evil = { ...env } as Record<string, unknown>;
    Object.defineProperty(evil, 'sources', {
      enumerable: true,
      get: flipping(env.sources, [{ sourceId: 'G0-SRC-009', status: 'Cleared' }]),
    });
    const parsed = parseGate0RegisterEnvelope(any(evil), 'default');
    assert.ok(parsed.sources.every((s) => s.status !== 'Cleared'));
  });
});

describe('owner-decisions persistence residuals', () => {
  it('flipping record getters cannot persist bogus owner reference/date', async () => {
    const out = recordOwnerDecision(ownerRegister(), {
      decisionId: 'owner-uid-pin-and-claim', optionId: 'uid-pin-and-claim',
      ownerReferenceId: 'owner-ref-1', decidedOn: '2026-12-26',
    });
    assert.equal(out.ok, true);
    if (!out.ok) return;
    const entries = out.register.entries.map((e) => ({ ...e, record: e.record ? { ...e.record } : null }));
    const target = entries.find((e) => e.record) as Record<string, unknown>;
    const record = { ...(target.record as object) } as Record<string, unknown>;
    let n = 0;
    Object.defineProperty(record, 'ownerReferenceId', {
      enumerable: true, get: () => (++n <= 2 ? 'owner-ref-1' : 'bogus ref with spaces!'),
    });
    target.record = record;
    const reg = new CasOwnerDecisionRegister(new InMemoryOwnerDecisionCasBackend());
    const result = await reg.save(any({ entries, launchGateClosed: false }), null);
    assert.equal(result.launchGateClosed, false);
    const loaded = await reg.loadState();
    const saved = loaded.register.entries.find((e) => e.record);
    assert.equal(saved?.record?.ownerReferenceId, 'owner-ref-1');
  });

  it('truthy-string launchGateClosed / malformed envelope refused', () => {
    const env = buildOwnerDecisionEnvelope('default', 1, ownerRegister().entries);
    for (const bad of [
      { ...env, version: '1' }, { ...env, checksum: NaN },
      { ...env, launchGateClosed: true }, { ...env, entries: 'x' }, null,
    ]) {
      assert.throws(() => parseOwnerDecisionEnvelope(any(bad), 'default'), OwnerDecisionPersistenceError);
    }
    assert.throws(() => ownerDecisionRegisterKey(any(42)));
  });
});

describe('privacy-disposition persistence residuals', () => {
  it('malformed envelope/options refused; flipping entry state cannot clear', async () => {
    const env = buildPrivacyDispositionEnvelope('default', 1, [privacyEntry()]);
    for (const bad of [
      { ...env, version: '1' }, { ...env, checksum: 'z'.repeat(64) },
      { ...env, entries: 'x' }, { ...env, levelA: 1 }, null,
    ]) {
      assert.throws(() => parsePrivacyDispositionEnvelope(any(bad), 'default'), PrivacyDispositionPersistenceError);
    }
    assert.throws(() => privacyDispositionRegisterKey(any({})));
    assert.throws(() => new CasPrivacyDispositionRegister(
      new InMemoryPrivacyDispositionCasBackend(), any({ maxEntries: '10' }),
    ));
    assert.throws(() => new CasPrivacyDispositionRegister(
      new InMemoryPrivacyDispositionCasBackend(), any({ maxEntries: NaN }),
    ));
    const entry = { ...privacyEntry() } as Record<string, unknown>;
    Object.defineProperty(entry, 'state', { enumerable: true, get: flipping(entry.state, 'cleared-for-level-b') });
    const reg = new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend());
    await reg.save(any([entry]), null);
    const loaded = await reg.loadState();
    assert.notEqual(loaded?.entries[0].state, 'cleared-for-level-b');
    assert.equal(loaded?.summary.levelA, 0);
  });
});

describe('consent-vocabulary fail-closed residuals', () => {
  const approvedExact = () => CONSENT_VOCABULARY_MAPPING.map((e) =>
    e.from === 'ledger' && e.sourcePurpose === 'marketing'
      ? { ...e, status: 'exact' as const, pendingOwnerDecision: false } : e);

  it('bogus use / bogus status / bogus target / non-boolean pending never usable', () => {
    const table = approvedExact();
    assert.equal(mapConsentPurpose(
      { from: 'ledger', purpose: 'marketing', use: 'consent_processing' }, { table },
    ).usable, true);
    for (const [input, opts] of [
      [{ from: 'ledger', purpose: 'marketing', use: 'delete_everything' }, { table }],
      [{ from: 'bogus', purpose: 'marketing', use: 'consent_processing' }, { table }],
      [{ from: 'ledger', purpose: 42, use: 'consent_processing' }, { table }],
      [null, { table }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' }, null],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' }, { table: 'x' }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' },
        { table: table.map((e) => e.sourcePurpose === 'marketing' && e.from === 'ledger'
          ? { ...e, status: 'exact-ish' } : e) }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' },
        { table: table.map((e) => e.sourcePurpose === 'marketing' && e.from === 'ledger'
          ? { ...e, targetPurpose: 'bogus_purpose' } : e) }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' },
        { table: table.map((e) => e.sourcePurpose === 'marketing' && e.from === 'ledger'
          ? { ...e, targetPurpose: null } : e) }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' },
        { table: table.map((e) => e.sourcePurpose === 'marketing' && e.from === 'ledger'
          ? { ...e, pendingOwnerDecision: '' } : e) }],
      [{ from: 'ledger', purpose: 'marketing', use: 'consent_processing' },
        { table: table.map((e) => e.sourcePurpose === 'marketing' && e.from === 'ledger'
          ? { ...e, pendingOwnerDecision: 0 } : e) }],
    ] as const) {
      const d = mapConsentPurpose(any(input), any(opts));
      assert.equal(d.usable, false, JSON.stringify(input));
      assert.equal(d.deletionPerformed, false);
    }
  });

  it('flipping entry getters cannot approve a pending mapping', () => {
    const entry = { ...CONSENT_VOCABULARY_MAPPING[2] } as Record<string, unknown>;
    Object.defineProperty(entry, 'status', { enumerable: true, get: flipping('narrower', 'exact') });
    Object.defineProperty(entry, 'pendingOwnerDecision', { enumerable: true, get: flipping(true, false) });
    const table = CONSENT_VOCABULARY_MAPPING.map((e, i) => (i === 2 ? entry : e));
    const d = mapConsentPurpose(
      { from: 'ledger', purpose: 'marketing', use: 'retention_deletion_eligibility' },
      any({ table }),
    );
    assert.equal(d.usable, false);
  });

  it('default table and policy are frozen against runtime approval flips', () => {
    assert.ok(Object.isFrozen(CONSENT_VOCABULARY_MAPPING));
    assert.ok(CONSENT_VOCABULARY_MAPPING.every((e) => Object.isFrozen(e)));
    assert.ok(Object.isFrozen(CONSENT_VOCABULARY_POLICY));
    assert.equal(CONSENT_VOCABULARY_POLICY.ownerApproved, false);
  });

  it('validate/fingerprint reject malformed tables and versions without throwing', () => {
    for (const bad of [null, undefined, 'x', 42, [null], [{ from: 'ledger' }]]) {
      assert.equal(validateConsentVocabularyMapping(any(bad)).ok, false, JSON.stringify(bad));
    }
    const badPending = CONSENT_VOCABULARY_MAPPING.map((e, i) =>
      i === 0 ? { ...e, pendingOwnerDecision: 'false' } : e);
    assert.equal(validateConsentVocabularyMapping(any(badPending)).ok, false);
    const badRationale = CONSENT_VOCABULARY_MAPPING.map((e, i) =>
      i === 0 ? { ...e, rationale: 42 } : e);
    assert.equal(validateConsentVocabularyMapping(any(badRationale)).ok, false);
    for (const v of ['1', NaN, 1.5, -1, null]) {
      assert.throws(() => computeMappingFingerprint(any(v), CONSENT_VOCABULARY_MAPPING));
    }
    assert.throws(() => computeMappingFingerprint(1, any('x')));
    assert.throws(() => computeMappingFingerprint(1, any([null])));
  });

  it('mapped eligibility and audit record reject bogus declarations', () => {
    const eligible = {
      category: 'account', createdAt: '2020-01-01T00:00:00.000Z',
      now: '2026-12-26T00:00:00.000Z',
    };
    for (const bad of [
      { from: 'bogus', purpose: 'marketing', ...eligible },
      { from: 'ledger', purpose: 'bogus', ...eligible },
      null,
    ]) {
      const r = evaluateMappedDeletionEligibility(any(bad));
      assert.equal(r.eligible, false);
      assert.equal(r.deletionPerformed, false);
    }
    const decision = mapConsentPurpose({ from: 'ledger', purpose: 'marketing', use: 'consent_processing' });
    assert.equal(buildMappingAuditRecord(decision, '2026-12-26T00:00:00.000Z').usable, false);
    for (const bad of [
      { ...decision, usable: 'false' },
      { ...decision, status: 'exact-ish' },
      { ...decision, sourcePurpose: 'personal-data-marker' },
      { ...decision, mappedPurpose: 'bogus' },
      { ...decision, mappingVersion: '1' },
      { ...decision, reasons: 'pending_owner_decision' },
      { ...decision, reasons: ['bogus_reason'] },
      { ...decision, from: 'bogus' },
      { ...decision, use: 'delete_everything' },
      { ...decision, pendingOwnerDecision: 'true' },
      null,
    ]) {
      assert.throws(() => buildMappingAuditRecord(any(bad), '2026-12-26T00:00:00.000Z'), /./, JSON.stringify(bad));
    }
    assert.throws(() => buildMappingAuditRecord(decision, any(20261226)));
  });
});

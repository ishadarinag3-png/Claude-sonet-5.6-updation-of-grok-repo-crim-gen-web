import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createQuarantinedDisposition,
  transitionPrivacyDisposition,
  InMemoryPrivacyDispositionStore,
  PrivacyDispositionRegister,
  type PrivacyDispositionEntry,
} from '../../lib/privacy-disposition.server';
import {
  computeIngestionIdempotencyKey,
  IndexIngestionError,
  type IndexManifestEntry,
} from '../../lib/search/index-ingestion.server';
import {
  planIndexIngestionWithPrivacyDisposition,
  type PrivacyAwareIndexIngestionRecord,
} from '../../lib/search/index-privacy-ingestion.server';

// Synthetic fixtures only. Gate 0 open, Level A 0, indexing OFF,
// dry-run only: this composition must never write anywhere.

const T0 = '2026-12-26T00:00:00.000Z';
const T1 = '2026-12-26T01:00:00.000Z';
const T2 = '2026-12-26T02:00:00.000Z';
const T3 = '2026-12-26T03:00:00.000Z';

function record(
  overrides: Partial<PrivacyAwareIndexIngestionRecord> = {},
): PrivacyAwareIndexIngestionRecord {
  return {
    judgmentId: 'SYN-J-1',
    chunkId: 'SYN-C-1',
    level: 'B',
    quarantine: false,
    privacyHoldout: false,
    textHash: 'syn-hash-1',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function manifestEntry(
  overrides: Partial<IndexManifestEntry> = {},
): IndexManifestEntry {
  const base = record();
  return {
    judgmentId: base.judgmentId,
    chunkId: base.chunkId,
    level: 'B',
    idempotencyKey: computeIngestionIdempotencyKey(base),
    updatedAt: base.updatedAt,
    ...overrides,
  };
}

function quarantined(id: string): PrivacyDispositionEntry {
  return createQuarantinedDisposition({
    itemId: id, reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
    reasonCode: 'privacy-holdout-flagged', at: T0,
  });
}
function underReview(id: string): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(quarantined(id), {
    action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
    reasonCode: 'review-started', at: T1,
  });
}
function cleared(id: string): PrivacyDispositionEntry {
  const approved = transitionPrivacyDisposition(underReview(id), {
    action: 'approve-clearance', reviewerId: 'rev-senior-a',
    reviewerRole: 'senior-privacy-reviewer', reasonCode: 'no-personal-data-found', at: T2,
  });
  return transitionPrivacyDisposition(approved, {
    action: 'clear-for-level-b', reviewerId: 'rev-dpo-b',
    reviewerRole: 'data-protection-officer', reasonCode: 'redaction-verified', at: T3,
  });
}
function excluded(id: string): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(underReview(id), {
    action: 'permanently-exclude', reviewerId: 'rev-counsel', reviewerRole: 'counsel',
    reasonCode: 'sensitive-data-present', at: T2,
  });
}
function escalated(id: string): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(quarantined(id), {
    action: 'escalate-to-counsel', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
    reasonCode: 'legal-uncertainty', at: T1,
  });
}

function lookupFrom(entries: Record<string, unknown>) {
  const calls: string[] = [];
  const lookup = async (id: string) => {
    calls.push(id);
    return entries[id] ?? null;
  };
  return { lookup, calls };
}

describe('planIndexIngestionWithPrivacyDisposition (dry-run, indexing OFF)', () => {
  it('cleared item is capped at Level B: A downgrades, never official-verified, Gate 0 open', async () => {
    const { lookup } = lookupFrom({ 'holdout-a': cleared('holdout-a') });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ level: 'A', privacyItemId: 'holdout-a' })], [], { lookup },
    );
    assert.equal(result.dryRun, true);
    assert.equal(result.indexingEnabled, false);
    assert.equal(result.gate0, 'open');
    assert.equal(result.writes, 0);
    assert.equal(result.plan.dryRun, true);
    assert.equal(result.plan.upserts.length, 1);
    assert.equal(result.plan.upserts[0]?.level, 'B');
    assert.equal(result.plan.upserts[0]?.officialVerifiedBadge, false);
    assert.equal(result.privacy.checked, 1);
    assert.equal(result.privacy.eligible, 1);
    assert.equal(result.privacy.ineligible, 0);
    assert.equal(result.privacy.cappedToLevelB, 1);
    // Privacy item id never enters the plan/result.
    assert.ok(!JSON.stringify(result).includes('holdout-a'));
  });

  it('cleared B stays B and cleared C is not upgraded; cleared D is still level_d rejected', async () => {
    const { lookup } = lookupFrom({
      'h-b': cleared('h-b'), 'h-c': cleared('h-c'), 'h-d': cleared('h-d'),
    });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [
        record({ chunkId: 'SYN-C-B', level: 'B', privacyItemId: 'h-b' }),
        record({ chunkId: 'SYN-C-C', level: 'C', privacyItemId: 'h-c' }),
        record({ chunkId: 'SYN-C-D', level: 'D', privacyItemId: 'h-d' }),
      ], [], { lookup },
    );
    assert.deepEqual(
      result.plan.upserts.map((u) => [u.chunkId, u.level, u.officialVerifiedBadge]),
      [['SYN-C-B', 'B', false], ['SYN-C-C', 'C', false]],
    );
    assert.deepEqual(result.plan.rejected, [{ chunkId: 'SYN-C-D', reason: 'level_d' }]);
    assert.equal(result.privacy.cappedToLevelB, 0);
  });

  it('quarantined/under-review/excluded/escalated/unknown are rejected with counts-only reasons', async () => {
    const { lookup } = lookupFrom({
      'h-q': quarantined('h-q'),
      'h-u': underReview('h-u'),
      'h-x': excluded('h-x'),
      'h-e': escalated('h-e'),
      // h-unknown deliberately absent -> lookup returns null
    });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [
        record({ chunkId: 'SYN-C-Q', privacyItemId: 'h-q' }),
        record({ chunkId: 'SYN-C-U', privacyItemId: 'h-u' }),
        record({ chunkId: 'SYN-C-X', privacyItemId: 'h-x' }),
        record({ chunkId: 'SYN-C-E', privacyItemId: 'h-e' }),
        record({ chunkId: 'SYN-C-N', privacyItemId: 'h-unknown' }),
      ], [], { lookup },
    );
    assert.equal(result.plan.upserts.length, 0);
    assert.deepEqual(
      result.plan.rejected.map((r) => [r.chunkId, r.reason]),
      [
        ['SYN-C-E', 'privacy_holdout'],
        ['SYN-C-N', 'privacy_holdout'],
        ['SYN-C-Q', 'privacy_holdout'],
        ['SYN-C-U', 'privacy_holdout'],
        ['SYN-C-X', 'privacy_holdout'],
      ],
    );
    assert.equal(result.privacy.checked, 5);
    assert.equal(result.privacy.eligible, 0);
    assert.equal(result.privacy.ineligible, 5);
    assert.equal(result.privacy.rejectedByPrivacy, 5);
    assert.equal(result.privacy.tombstonedByPrivacy, 0);
    assert.deepEqual(result.privacy.reasons, {
      unknown: 1,
      quarantined: 1,
      underReview: 1,
      permanentlyExcluded: 1,
      escalatedToCounsel: 1,
      corruptOrLookupFailed: 0,
      invalidPrivacyId: 0,
      lookupUnavailable: 0,
    });
    for (const id of ['h-q', 'h-u', 'h-x', 'h-e', 'h-unknown']) {
      assert.ok(!JSON.stringify(result).includes(id), id);
    }
  });

  it('ineligible item already in manifest is tombstoned (eviction), even if stale', async () => {
    const { lookup } = lookupFrom({ 'h-e': escalated('h-e') });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ privacyItemId: 'h-e', updatedAt: '2026-12-20T10:00:00.000Z' })],
      [manifestEntry()], { lookup },
    );
    assert.equal(result.plan.upserts.length, 0);
    assert.equal(result.plan.rejected.length, 0);
    assert.deepEqual(
      result.plan.tombstones.map((t) => [t.chunkId, t.reason]),
      [['SYN-C-1', 'privacy_holdout']],
    );
    assert.equal(result.privacy.tombstonedByPrivacy, 1);
    assert.equal(result.privacy.rejectedByPrivacy, 0);
  });

  it('fails closed when lookup throws, record is corrupt/forged, or itemId mismatches', async () => {
    const throwing = async () => { throw new Error('store exploded for holdout-secret'); };
    const forged = { ...quarantined('h-f'), state: 'cleared-for-level-b' };
    const mismatched = cleared('h-other');
    for (const [lookup, id] of [
      [throwing, 'holdout-secret'],
      [async () => forged, 'h-f'],
      [async () => mismatched, 'h-m'],
      [async () => 'cleared-for-level-b', 'h-s'],
    ] as const) {
      const result = await planIndexIngestionWithPrivacyDisposition(
        [record({ privacyItemId: id })], [manifestEntry()], { lookup },
      );
      assert.equal(result.plan.upserts.length, 0, id);
      assert.deepEqual(
        result.plan.tombstones.map((t) => t.reason), ['privacy_holdout'], id,
      );
      assert.equal(result.privacy.reasons.corruptOrLookupFailed, 1, id);
      assert.ok(!JSON.stringify(result).includes('exploded'));
      assert.ok(!JSON.stringify(result).includes(id), id);
    }
  });

  it('no lookup supplied for an item carrying a privacy id fails closed', async () => {
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ privacyItemId: 'h-q' })], [], {},
    );
    assert.equal(result.plan.upserts.length, 0);
    assert.deepEqual(result.plan.rejected, [{ chunkId: 'SYN-C-1', reason: 'privacy_holdout' }]);
    assert.equal(result.privacy.reasons.lookupUnavailable, 1);
  });

  it('invalid (non-opaque) privacy id is rejected without calling lookup', async () => {
    const { lookup, calls } = lookupFrom({});
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ privacyItemId: 'person@example.com' })], [], { lookup },
    );
    assert.deepEqual(calls, []);
    assert.equal(result.plan.upserts.length, 0);
    assert.deepEqual(result.plan.rejected, [{ chunkId: 'SYN-C-1', reason: 'privacy_holdout' }]);
    assert.equal(result.privacy.reasons.invalidPrivacyId, 1);
    assert.ok(!JSON.stringify(result).includes('person@example.com'));
  });

  it('items without a privacy id follow existing planner behaviour, counted explicitly', async () => {
    const { lookup, calls } = lookupFrom({});
    const result = await planIndexIngestionWithPrivacyDisposition(
      [
        record({ chunkId: 'SYN-C-A', level: 'A' }),
        record({ chunkId: 'SYN-C-B', level: 'B' }),
        record({ chunkId: 'SYN-C-D', level: 'D' }),
        record({ chunkId: 'SYN-C-H', privacyHoldout: true }),
      ], [], { lookup },
    );
    assert.deepEqual(calls, []);
    // Existing behaviour: A may plan as A but badge stays false while
    // Level A count is 0; D/holdout still excluded by the planner.
    assert.deepEqual(
      result.plan.upserts.map((u) => [u.chunkId, u.level, u.officialVerifiedBadge]),
      [['SYN-C-A', 'A', false], ['SYN-C-B', 'B', false]],
    );
    assert.equal(result.privacy.checked, 0);
    assert.equal(result.privacy.withoutPrivacyId, 4);
    assert.equal(result.gate0, 'open');
    assert.equal(result.indexingEnabled, false);
  });

  it('clearance does not override quarantine/privacyHoldout flags on the record', async () => {
    const { lookup } = lookupFrom({ 'h-a': cleared('h-a'), 'h-b': cleared('h-b') });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [
        record({ chunkId: 'SYN-C-Q', quarantine: true, privacyItemId: 'h-a' }),
        record({ chunkId: 'SYN-C-H', privacyHoldout: true, privacyItemId: 'h-b' }),
      ], [], { lookup },
    );
    assert.equal(result.plan.upserts.length, 0);
    assert.deepEqual(
      result.plan.rejected.map((r) => [r.chunkId, r.reason]),
      [['SYN-C-H', 'privacy_holdout'], ['SYN-C-Q', 'quarantined']],
    );
    assert.equal(result.privacy.eligible, 2);
  });

  it('capped cleared chunk matching a Level B manifest entry is a no-op', async () => {
    const { lookup } = lookupFrom({ 'h-a': cleared('h-a') });
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ level: 'A', privacyItemId: 'h-a' })], [manifestEntry()], { lookup },
    );
    assert.deepEqual(result.plan.noops, ['SYN-C-1']);
    assert.equal(result.plan.upserts.length, 0);
  });

  it('duplicate chunkIds / malformed manifest fail closed before any lookup', async () => {
    const { lookup, calls } = lookupFrom({ 'h-a': cleared('h-a') });
    await assert.rejects(
      planIndexIngestionWithPrivacyDisposition(
        [record({ privacyItemId: 'h-a' }), record({ privacyItemId: 'h-a' })], [], { lookup },
      ),
      (err: unknown) => err instanceof IndexIngestionError && err.code === 'DUPLICATE_CHUNK_ID',
    );
    await assert.rejects(
      planIndexIngestionWithPrivacyDisposition(
        [record({ privacyItemId: 'h-a' })],
        [manifestEntry(), manifestEntry()], { lookup },
      ),
      (err: unknown) =>
        err instanceof IndexIngestionError && err.code === 'DUPLICATE_MANIFEST_CHUNK_ID',
    );
    assert.deepEqual(calls, []);
  });

  it('one lookup per distinct privacy id, inputs unmutated, zero writes via register', async () => {
    const store = new InMemoryPrivacyDispositionStore();
    const register = new PrivacyDispositionRegister(store);
    await store.compareAndSwap('h-a', null, cleared('h-a'));
    let casCalls = 0;
    const originalCas = store.compareAndSwap.bind(store);
    store.compareAndSwap = async (...args) => { casCalls += 1; return originalCas(...args); };

    const batch = [
      record({ chunkId: 'SYN-C-1', privacyItemId: 'h-a' }),
      record({ chunkId: 'SYN-C-2', privacyItemId: 'h-a' }),
    ];
    const snapshot = JSON.stringify(batch);
    const result = await planIndexIngestionWithPrivacyDisposition(batch, [], { register });
    assert.equal(result.plan.upserts.length, 2);
    assert.equal(result.privacy.checked, 2);
    assert.equal(casCalls, 0);
    assert.equal(JSON.stringify(batch), snapshot);
    assert.equal((await register.get('h-a'))?.version, 4);
  });

  it('register with corrupt stored record fails closed', async () => {
    const store = new InMemoryPrivacyDispositionStore();
    const register = new PrivacyDispositionRegister(store);
    await store.compareAndSwap('h-c', null, { state: 'cleared-for-level-b' } as never);
    const result = await planIndexIngestionWithPrivacyDisposition(
      [record({ privacyItemId: 'h-c' })], [], { register },
    );
    assert.equal(result.plan.upserts.length, 0);
    assert.equal(result.privacy.reasons.corruptOrLookupFailed, 1);
  });
});

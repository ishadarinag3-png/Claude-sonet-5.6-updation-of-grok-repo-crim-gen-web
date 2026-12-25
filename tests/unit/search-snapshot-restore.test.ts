import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndexSnapshotManifest,
  type IndexSnapshotEntryInput,
  type IndexSnapshotManifest,
} from '../../lib/search/index-snapshot.server';
import { planIndexSnapshotRestoreDryRun } from '../../lib/search/index-snapshot-restore.server';

// Synthetic fixtures only: hashes and counts, no judgment text, ids or
// PII. Gate 0 open, Level A 0, indexing OFF. The planner is dry-run
// only: it never restores, rolls back, or touches a live index.

const H = (c: string) => c.repeat(64);
function entry(over: Partial<IndexSnapshotEntryInput> = {}): IndexSnapshotEntryInput {
  return { level: 'B', chunkCount: 3, contentHash: H('a'), indexed: true, ...over };
}
interface Side {
  manifest: IndexSnapshotManifest;
  entries: IndexSnapshotEntryInput[];
}
function side(
  entries: IndexSnapshotEntryInput[],
  over: Partial<Parameters<typeof buildIndexSnapshotManifest>[0]> = {},
): Side {
  return {
    entries,
    manifest: buildIndexSnapshotManifest({
      corpusVersion: 'synthetic-corpus-v2',
      createdAt: '2026-12-20T10:00:00.000Z',
      entries,
      ...over,
    }),
  };
}
const CURRENT_AT = '2026-12-24T10:00:00.000Z';
function currentSide(entries: IndexSnapshotEntryInput[]): Side {
  return side(entries, { createdAt: CURRENT_AT });
}
// keep a(B3)+b(C2), level-change d(B4->C4), remove c(B1), add e(B5)+f(C1)
function happyCurrent(): Side {
  return currentSide([
    entry(),
    entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
    entry({ chunkCount: 1, contentHash: H('c') }),
    entry({ chunkCount: 4, contentHash: H('d') }),
  ]);
}
function happyTarget(): Side {
  return side([
    entry(),
    entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
    entry({ level: 'C', chunkCount: 4, contentHash: H('d') }),
    entry({ chunkCount: 5, contentHash: H('e') }),
    entry({ level: 'C', chunkCount: 1, contentHash: H('f') }),
  ]);
}
function plan(over: Record<string, unknown> = {}) {
  return planIndexSnapshotRestoreDryRun({
    mode: 'dry_run',
    current: happyCurrent(),
    target: happyTarget(),
    expectedCorpusVersion: 'synthetic-corpus-v2',
    currentSchemaVersion: 1,
    now: '2026-12-25T10:00:00.000Z',
    maxAgeMs: 30 * 24 * 3600 * 1000,
    batchSize: 2,
    maxBatches: 10,
    ...over,
  });
}

describe('snapshot restore dry-run planner', () => {
  it('plans add/remove/keep/level-change counts and bounded batches, performing nothing', () => {
    const r = plan();
    assert.equal(r.status, 'planned_dry_run');
    assert.equal(r.allowed, true);
    assert.deepEqual(r.reasons, []);
    assert.equal(r.mode, 'dry_run');
    assert.equal(r.dryRun, true);
    assert.equal(r.restorePerformed, false);
    assert.equal(r.rollbackPerformed, false);
    assert.equal(r.indexingEnabled, false);
    assert.equal(r.provider, 'off');
    assert.equal(r.liveIndexTouched, false);
    assert.equal(r.gate0, 'open');
    assert.equal(r.rollbackDecision, 'allow_dry_run');
    assert.deepEqual(r.rollbackReasons, []);
    assert.deepEqual(r.counts, {
      currentRecords: 4,
      currentChunks: 10,
      targetRecords: 5,
      targetChunks: 15,
      addRecords: 2,
      addChunks: 6,
      removeRecords: 1,
      removeChunks: 1,
      keepRecords: 2,
      keepChunks: 5,
      levelChangeRecords: 1,
      levelChangeChunks: 4,
      quarantinedAbsentRecords: 0,
      operations: 4,
      addByLevel: { A: 0, B: 1, C: 1, D: 0 },
      removeByLevel: { A: 0, B: 1, C: 0, D: 0 },
      keepByLevel: { A: 0, B: 1, C: 1, D: 0 },
      levelChangeByTargetLevel: { A: 0, B: 0, C: 1, D: 0 },
    });
    assert.deepEqual(r.batch, { batchSize: 2, maxBatches: 10, batchCount: 2, withinBound: true });
    const json = JSON.stringify(r);
    for (const c of 'abcdef') assert.ok(!json.includes(H(c)), 'no entry hash echoed');
    assert.ok(!json.includes('synthetic-corpus'), 'no corpus identifier echoed');
  });

  it('identical entry sets keep everything with zero operations and zero batches', () => {
    const entries = [entry(), entry({ level: 'C', chunkCount: 2, contentHash: H('b') })];
    const r = plan({ current: currentSide(entries), target: side(entries) });
    assert.equal(r.status, 'planned_dry_run');
    assert.equal(r.counts?.keepRecords, 2);
    assert.equal(r.counts?.operations, 0);
    assert.equal(r.batch?.batchCount, 0);
  });

  it('is order-independent and does not mutate frozen inputs', () => {
    const cur = happyCurrent();
    const tgt = happyTarget();
    const shuffled = {
      mode: 'dry_run',
      current: { manifest: cur.manifest, entries: [...cur.entries].reverse() },
      target: { manifest: tgt.manifest, entries: [...tgt.entries].reverse() },
      expectedCorpusVersion: 'synthetic-corpus-v2',
      currentSchemaVersion: 1,
      now: '2026-12-25T10:00:00.000Z',
      maxAgeMs: 30 * 24 * 3600 * 1000,
      batchSize: 2,
      maxBatches: 10,
    };
    const before = JSON.stringify(shuffled);
    const frozen = Object.freeze({
      ...shuffled,
      current: Object.freeze({
        manifest: Object.freeze(cur.manifest),
        entries: Object.freeze(shuffled.current.entries.map((e) => Object.freeze(e))),
      }),
      target: Object.freeze({
        manifest: Object.freeze(tgt.manifest),
        entries: Object.freeze(shuffled.target.entries.map((e) => Object.freeze(e))),
      }),
    });
    const r = planIndexSnapshotRestoreDryRun(frozen);
    assert.equal(r.status, 'planned_dry_run');
    assert.equal(r.counts?.operations, 4);
    assert.equal(JSON.stringify(shuffled), before);
  });

  it('batch count rounds up and respects the caller-injected bound exactly', () => {
    assert.equal(plan({ batchSize: 4 }).batch?.batchCount, 1);
    assert.equal(plan({ batchSize: 3 }).batch?.batchCount, 2);
    assert.equal(plan({ batchSize: 1, maxBatches: 4 }).status, 'planned_dry_run');
    const over = plan({ batchSize: 1, maxBatches: 3 });
    assert.equal(over.status, 'refused');
    assert.ok(over.reasons.includes('batch_bound_exceeded'));
    assert.equal(over.batch?.batchCount, 4);
    assert.equal(over.batch?.withinBound, false);
    assert.equal(over.counts?.operations, 4); // counts shown, plan not authorised
    assert.equal(over.restorePerformed, false);
  });

  it('refuses live or missing mode before planning', () => {
    for (const mode of ['live', 'apply', '', undefined, null, 1]) {
      const r = plan({ mode });
      assert.equal(r.status, 'refused');
      assert.equal(r.counts, null);
      assert.equal(r.restorePerformed, false);
      assert.equal(r.rollbackPerformed, false);
    }
    assert.ok(plan({ mode: 'live' }).reasons.includes('live_mode_refused'));
  });

  it('invents no policy defaults: every policy field is required and bounded', () => {
    for (const key of [
      'expectedCorpusVersion', 'currentSchemaVersion', 'now',
      'maxAgeMs', 'batchSize', 'maxBatches',
    ]) {
      const input: Record<string, unknown> = {
        mode: 'dry_run', current: happyCurrent(), target: happyTarget(),
        expectedCorpusVersion: 'synthetic-corpus-v2', currentSchemaVersion: 1,
        now: '2026-12-25T10:00:00.000Z', maxAgeMs: 30 * 24 * 3600 * 1000,
        batchSize: 2, maxBatches: 10,
      };
      delete input[key];
      const r = planIndexSnapshotRestoreDryRun(input);
      assert.equal(r.status, 'refused', key);
      assert.ok(r.reasons.includes('invalid_policy'), key);
      assert.equal(r.counts, null, key);
    }
    for (const over of [
      { batchSize: 0 }, { batchSize: -1 }, { batchSize: 1.5 },
      { batchSize: Number.MAX_SAFE_INTEGER }, { maxBatches: 0 },
      { maxAgeMs: 0 }, { maxAgeMs: Number.NaN }, { now: 'junk' },
      { currentSchemaVersion: 0 }, { expectedCorpusVersion: '' },
      { expectedCorpusVersion: 'has spaces!' },
    ]) {
      const r = plan(over);
      assert.equal(r.status, 'refused', JSON.stringify(over));
      assert.ok(r.reasons.includes('invalid_policy'), JSON.stringify(over));
    }
  });

  it('fails closed on any Level D or quarantined entry in the target', () => {
    const withD = side([
      entry(),
      entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: false }),
    ]);
    const r = plan({ target: withD });
    assert.equal(r.status, 'refused');
    assert.ok(r.reasons.includes('target_level_d_present'));
    assert.equal(r.counts, null); // never a plan that adds quarantined records
    // Rollback decision alone would allow a non-leaking D snapshot;
    // the restore planner is stricter.
    assert.equal(r.rollbackDecision, 'allow_dry_run');

    const leakingD = side([
      entry(),
      entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: true }),
    ]);
    const leak = plan({ target: leakingD });
    assert.equal(leak.status, 'refused');
    assert.ok(leak.reasons.includes('target_level_d_present'));
    assert.ok(leak.rollbackReasons.includes('level_d_leakage'));

    for (const flag of [{ quarantine: true }, { privacyHoldout: true }]) {
      const q = side([entry(), entry({ contentHash: H('e'), ...flag })]);
      const qr = plan({ target: q });
      assert.equal(qr.status, 'refused');
      assert.ok(qr.reasons.includes('target_quarantined_present'));
    }
  });

  it('plans removal of current quarantined records but never their promotion', () => {
    const cur = currentSide([
      entry(),
      entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: true }),
      entry({ level: 'D', chunkCount: 2, contentHash: H('d'), indexed: false }),
    ]);
    const r = plan({ current: cur, target: side([entry()]) });
    assert.equal(r.status, 'planned_dry_run');
    assert.equal(r.counts?.removeRecords, 1); // indexed D removed
    assert.equal(r.counts?.removeByLevel.D, 1);
    assert.equal(r.counts?.quarantinedAbsentRecords, 1); // not in index: no operation
    assert.equal(r.counts?.operations, 1);

    // Same hash quarantined in current, clean in target: promotion refused.
    const promoted = plan({
      current: currentSide([
        entry(),
        entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: false }),
      ]),
      target: side([entry(), entry({ chunkCount: 5, contentHash: H('c') })]),
    });
    assert.equal(promoted.status, 'refused');
    assert.ok(promoted.reasons.includes('quarantined_promotion_refused'));

    const flagPromoted = plan({
      current: currentSide([entry({ quarantine: true })]),
      target: side([entry()]),
    });
    assert.equal(flagPromoted.status, 'refused');
    assert.ok(flagPromoted.reasons.includes('quarantined_promotion_refused'));
  });

  it('fails closed on hash and level conflicts', () => {
    // Duplicate hash, differing level within target.
    const dupLevel = side([entry(), entry({ level: 'C' })]);
    assert.ok(plan({ target: dupLevel }).reasons.includes('hash_conflict'));
    // Exact duplicate hash within current.
    const dupExact = currentSide([entry(), entry()]);
    assert.ok(plan({ current: dupExact }).reasons.includes('duplicate_entry_hash'));
    // Same hash both sides, chunk count differs: content identity conflict.
    const chunkConflict = plan({
      current: currentSide([entry({ chunkCount: 3 })]),
      target: side([entry({ chunkCount: 4 })]),
    });
    assert.equal(chunkConflict.status, 'refused');
    assert.ok(chunkConflict.reasons.includes('hash_conflict'));
    assert.equal(chunkConflict.counts, null);
  });

  it('refuses Level A entries while the real Level A count is 0', () => {
    const targetA = side([entry({ level: 'A' })]);
    const r = plan({ target: targetA });
    assert.equal(r.status, 'refused');
    assert.ok(r.reasons.includes('level_a_present_while_level_a_zero'));
    const currentA = currentSide([entry({ level: 'A' })]);
    assert.ok(
      plan({ current: currentA, target: side([entry({ level: 'B' })]) })
        .reasons.includes('level_a_present_while_level_a_zero'),
    );
  });

  it('refuses non-indexed searchable entries on either side', () => {
    const targetNotIndexed = side([entry({ indexed: false })]);
    assert.ok(plan({ target: targetNotIndexed }).reasons.includes('target_entry_not_indexed'));
    const currentNotIndexed = currentSide([entry({ indexed: false })]);
    assert.ok(
      plan({ current: currentNotIndexed, target: side([entry()]) })
        .reasons.includes('current_entry_not_indexed'),
    );
  });

  it('composes manifest verification: tampering and entry mismatch refuse', () => {
    const tgt = happyTarget();
    const tampered = { ...tgt, manifest: { ...tgt.manifest, totalRecords: 99 } };
    const r = plan({ target: tampered });
    assert.equal(r.status, 'refused');
    assert.ok(r.reasons.includes('target_manifest_invalid'));
    assert.ok(r.targetSnapshotReasons.includes('count_mismatch'));

    // Entries that do not reproduce the manifest fingerprint refuse,
    // even when counts happen to agree.
    const swapped = {
      manifest: tgt.manifest,
      entries: tgt.entries.map((e, i) => (i === 0 ? { ...e, contentHash: H('9') } : e)),
    };
    const s = plan({ target: swapped });
    assert.equal(s.status, 'refused');
    assert.ok(s.reasons.includes('target_manifest_entries_mismatch'));
    assert.ok(!JSON.stringify(s).includes(H('9')));

    const cur = happyCurrent();
    const curTampered = { ...cur, manifest: { ...cur.manifest, manifestHash: H('f') } };
    const c = plan({ current: curTampered });
    assert.ok(c.reasons.includes('current_manifest_invalid'));
    assert.ok(c.currentSnapshotReasons.includes('hash_mismatch'));
  });

  it('composes the rollback decision: foreign, stale, future, not-older, schema', () => {
    const foreign = side([entry()], { corpusVersion: 'other-corpus' });
    const f = plan({ target: foreign });
    assert.equal(f.status, 'refused');
    assert.ok(f.rollbackReasons.includes('foreign_corpus'));
    assert.ok(f.reasons.includes('rollback_refused'));

    assert.ok(plan({ maxAgeMs: 1000 }).rollbackReasons.includes('stale_snapshot'));
    const future = side([entry()], { createdAt: '2027-01-01T00:00:00.000Z' });
    assert.ok(plan({ target: future }).rollbackReasons.includes('future_snapshot'));
    // Target newer than current is not a rollback/restore-to-older.
    const newer = side([entry()], { createdAt: '2026-12-24T11:00:00.000Z' });
    assert.ok(plan({ target: newer }).rollbackReasons.includes('not_older_than_current'));
    assert.ok(plan({ currentSchemaVersion: 2 }).rollbackReasons.includes('schema_downgrade'));
    const futureSchema = side([entry()], { schemaVersion: 6 });
    assert.ok(plan({ target: futureSchema }).rollbackReasons.includes('schema_unsupported'));

    // Current snapshot from a different corpus than expected refuses too.
    const foreignCurrent = side([entry()], {
      corpusVersion: 'other-corpus', createdAt: CURRENT_AT,
    });
    assert.ok(plan({ current: foreignCurrent }).reasons.includes('corpus_mismatch'));
  });

  it('refuses an official-verified claim on either manifest', () => {
    const tgt = happyTarget();
    const claimed = { ...tgt, manifest: { ...tgt.manifest, officialVerifiedClaim: true } };
    const r = plan({ target: claimed });
    assert.equal(r.status, 'refused');
    assert.ok(r.rollbackReasons.includes('official_verified_claim_while_level_a_zero'));
  });

  it('validates unknown input strictly without echoing ids or text', () => {
    const secret = 'SECRET-JUDGMENT-TEXT-12345';
    const bad: unknown[] = [
      null, undefined, 'dry_run', 42, [],
      { mode: 'dry_run' },
      { ...planInput(), extra: secret },
      { ...planInput(), current: { manifest: happyCurrent().manifest } },
      { ...planInput(), target: { entries: happyTarget().entries } },
      { ...planInput(), target: { ...happyTarget(), note: secret } },
      {
        ...planInput(),
        target: {
          manifest: happyTarget().manifest,
          entries: [{ ...entry(), id: secret, text: secret }],
        },
      },
      {
        ...planInput(),
        target: { manifest: happyTarget().manifest, entries: [entry({ level: 'E' as never })] },
      },
      {
        ...planInput(),
        target: { manifest: happyTarget().manifest, entries: [entry({ chunkCount: 0 })] },
      },
      {
        ...planInput(),
        target: {
          manifest: happyTarget().manifest,
          entries: [entry({ contentHash: secret })],
        },
      },
      { ...planInput(), target: { manifest: happyTarget().manifest, entries: [] } },
      { ...planInput(), target: { manifest: happyTarget().manifest, entries: 'nope' } },
      { ...planInput(), current: null },
    ];
    for (const input of bad) {
      const r = planIndexSnapshotRestoreDryRun(input);
      assert.equal(r.status, 'refused');
      assert.equal(r.counts, null);
      assert.equal(r.restorePerformed, false);
      assert.ok(!JSON.stringify(r).includes(secret), 'secret never echoed');
    }
  });

  it('collects multiple independent defects in one refusal', () => {
    const tgt = side([
      entry({ level: 'D', chunkCount: 1, contentHash: H('c'), indexed: false }),
      entry({ level: 'A', contentHash: H('e') }),
    ]);
    const r = plan({ target: tgt, batchSize: 0 });
    assert.equal(r.status, 'refused');
    assert.ok(r.reasons.includes('target_level_d_present'));
    assert.ok(r.reasons.includes('level_a_present_while_level_a_zero'));
    assert.ok(r.reasons.includes('invalid_policy'));
  });
});

function planInput(): Record<string, unknown> {
  return {
    mode: 'dry_run',
    current: happyCurrent(),
    target: happyTarget(),
    expectedCorpusVersion: 'synthetic-corpus-v2',
    currentSchemaVersion: 1,
    now: '2026-12-25T10:00:00.000Z',
    maxAgeMs: 30 * 24 * 3600 * 1000,
    batchSize: 2,
    maxBatches: 10,
  };
}

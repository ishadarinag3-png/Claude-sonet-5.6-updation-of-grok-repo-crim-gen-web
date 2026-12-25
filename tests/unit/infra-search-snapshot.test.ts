import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndexSnapshotManifest,
  verifyIndexSnapshotManifest,
  decideIndexSnapshotRollback,
  IndexSnapshotError,
  INDEX_SNAPSHOT_SCHEMA_VERSION,
  MAX_INDEX_SNAPSHOT_MANIFEST_BYTES,
  type IndexSnapshotEntryInput,
  type IndexSnapshotManifest,
} from '../../lib/search/index-snapshot.server';

// Synthetic fixtures only: hashes and counts, no judgment text or PII.
// Gate 0 open, Level A 0, pilot unintegrated. Rollback here is a
// decision/dry-run only — nothing mutates any live index.

const H = (c: string) => c.repeat(64);
function entry(over: Partial<IndexSnapshotEntryInput> = {}): IndexSnapshotEntryInput {
  return { level: 'B', chunkCount: 3, contentHash: H('a'), indexed: true, ...over };
}
function manifest(over: Partial<Parameters<typeof buildIndexSnapshotManifest>[0]> = {}): IndexSnapshotManifest {
  return buildIndexSnapshotManifest({
    corpusVersion: 'synthetic-corpus-v2',
    createdAt: '2026-12-20T10:00:00.000Z',
    entries: [
      entry(),
      entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
      entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: false }),
    ],
    ...over,
  });
}
const NOW = '2026-12-25T10:00:00.000Z';
function decide(target: unknown, over: Record<string, unknown> = {}) {
  return decideIndexSnapshotRollback({
    target: target as IndexSnapshotManifest,
    expectedCorpusVersion: 'synthetic-corpus-v2',
    currentSchemaVersion: INDEX_SNAPSHOT_SCHEMA_VERSION,
    currentCreatedAt: '2026-12-24T10:00:00.000Z',
    now: NOW,
    maxAgeMs: 30 * 24 * 3600 * 1000,
    ...over,
  } as never);
}

describe('index snapshot manifest', () => {
  it('builds counts-only manifest by level with fingerprint and integrity hash', () => {
    const m = manifest();
    assert.equal(m.schemaVersion, INDEX_SNAPSHOT_SCHEMA_VERSION);
    assert.equal(m.corpusVersion, 'synthetic-corpus-v2');
    assert.equal(m.createdAt, '2026-12-20T10:00:00.000Z');
    assert.deepEqual(m.recordCountsByLevel, { A: 0, B: 1, C: 1, D: 1 });
    assert.deepEqual(m.chunkCountsByLevel, { A: 0, B: 3, C: 2, D: 5 });
    assert.equal(m.totalRecords, 3);
    assert.equal(m.totalChunks, 10);
    assert.equal(m.searchableRecords, 2); // A+B+C, D excluded
    assert.equal(m.searchableChunks, 5);
    assert.equal(m.quarantinedRecords, 1);
    assert.equal(m.levelDInSearchableIndex, 0);
    assert.equal(m.quarantinedInSearchableIndex, 0);
    assert.equal(m.officialVerifiedClaim, false);
    assert.match(m.contentFingerprint, /^[a-f0-9]{64}$/);
    assert.match(m.manifestHash, /^[a-f0-9]{64}$/);
    assert.deepEqual(verifyIndexSnapshotManifest(m), { ok: true, reasons: [] });
    // Counts only: no entry ids/hashes/text survive into the manifest.
    const json = JSON.stringify(m);
    assert.ok(!json.includes(H('a')) && !json.includes('contentHash') && !json.includes('text'));
    assert.ok(Buffer.byteLength(json, 'utf8') <= MAX_INDEX_SNAPSHOT_MANIFEST_BYTES);
  });

  it('fingerprint is order-independent but changes with content/counts', () => {
    const a = manifest();
    const reordered = manifest({
      entries: [
        entry({ level: 'D', chunkCount: 5, contentHash: H('c'), indexed: false }),
        entry({ level: 'C', chunkCount: 2, contentHash: H('b') }),
        entry(),
      ],
    });
    assert.equal(reordered.contentFingerprint, a.contentFingerprint);
    assert.equal(reordered.manifestHash, a.manifestHash);
    const changed = manifest({
      entries: [entry({ contentHash: H('d') }), entry({ level: 'C', chunkCount: 2, contentHash: H('b') })],
    });
    assert.notEqual(changed.contentFingerprint, a.contentFingerprint);
  });

  it('rejects invalid builder input fail-closed without echoing values', () => {
    const bad: unknown[] = [
      { corpusVersion: '', createdAt: NOW, entries: [entry()] },
      { corpusVersion: 'x'.repeat(65), createdAt: NOW, entries: [entry()] },
      { corpusVersion: 'v1', createdAt: 'not-a-date', entries: [entry()] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [entry({ contentHash: 'secret-text' })] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [entry({ chunkCount: 0 })] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [entry({ chunkCount: 1.5 })] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [{ ...entry(), text: 'judgment text' }] },
      { corpusVersion: 'v1', createdAt: NOW, entries: [entry()], officialVerifiedClaim: true },
    ];
    for (const input of bad) {
      assert.throws(
        () => buildIndexSnapshotManifest(input as never),
        (e: unknown) => e instanceof IndexSnapshotError && !String((e as Error).message).includes('secret'),
      );
    }
  });

  it('records Level D / quarantined leakage faithfully for the decision to refuse', () => {
    const m = manifest({
      entries: [
        entry(),
        entry({ level: 'D', chunkCount: 1, contentHash: H('c'), indexed: true }),
        entry({ level: 'B', chunkCount: 1, contentHash: H('d'), quarantine: true }),
      ],
    });
    assert.equal(m.levelDInSearchableIndex, 1);
    assert.equal(m.quarantinedInSearchableIndex, 2);
    assert.equal(verifyIndexSnapshotManifest(m).ok, true); // integrity ok, policy is decision's job
  });

  it('verify detects tampered counts, hash, extra fields and oversize', () => {
    const m = manifest();
    assert.ok(verifyIndexSnapshotManifest({ ...m, totalRecords: 99 }).reasons.includes('count_mismatch'));
    assert.ok(verifyIndexSnapshotManifest({ ...m, contentFingerprint: H('f') }).reasons.includes('hash_mismatch'));
    assert.ok(verifyIndexSnapshotManifest({ ...m, manifestHash: H('f') }).reasons.includes('hash_mismatch'));
    assert.ok(
      verifyIndexSnapshotManifest({ ...m, text: 'leak' } as never).reasons.includes('unexpected_fields'),
    );
    assert.ok(
      verifyIndexSnapshotManifest({ ...m, corpusVersion: 'v'.repeat(5000) }).reasons.includes('manifest_too_large'),
    );
    assert.equal(verifyIndexSnapshotManifest(null as never).ok, false);
    assert.equal(verifyIndexSnapshotManifest({} as never).ok, false);
  });
});

describe('rollback decision (dry-run only)', () => {
  it('allows a clean older same-corpus snapshot, performing nothing', () => {
    const d = decide(manifest());
    assert.equal(d.allowed, true);
    assert.equal(d.decision, 'allow_dry_run');
    assert.equal(d.dryRun, true);
    assert.equal(d.rollbackPerformed, false);
    assert.deepEqual(d.reasons, []);
    assert.equal(d.target?.totalRecords, 3);
  });

  it('refuses Level D leakage and quarantined leakage', () => {
    const m = manifest({
      entries: [entry(), entry({ level: 'D', chunkCount: 1, contentHash: H('c'), indexed: true })],
    });
    const d = decide(m);
    assert.equal(d.allowed, false);
    assert.ok(d.reasons.includes('level_d_leakage'));
    assert.equal(d.rollbackPerformed, false);
  });

  it('refuses officialVerified claim while Level A is 0', () => {
    const d = decide({ ...manifest(), officialVerifiedClaim: true });
    assert.equal(d.allowed, false);
    assert.ok(d.reasons.includes('official_verified_claim_while_level_a_zero'));
  });

  it('refuses schema downgrade and unsupported future schema', () => {
    const old = manifest({ schemaVersion: INDEX_SNAPSHOT_SCHEMA_VERSION });
    assert.ok(decide(old, { currentSchemaVersion: INDEX_SNAPSHOT_SCHEMA_VERSION + 1 }).reasons.includes('schema_downgrade'));
    const future = manifest({ schemaVersion: INDEX_SNAPSHOT_SCHEMA_VERSION + 5 });
    assert.ok(decide(future).reasons.includes('schema_unsupported'));
  });

  it('refuses count/hash mismatch (tampered manifest)', () => {
    assert.ok(decide({ ...manifest(), searchableRecords: 3 }).reasons.includes('count_mismatch'));
    assert.ok(decide({ ...manifest(), manifestHash: H('f') }).reasons.includes('hash_mismatch'));
  });

  it('refuses foreign corpus, stale, future and not-older snapshots', () => {
    assert.ok(decide(manifest({ corpusVersion: 'other-corpus' })).reasons.includes('foreign_corpus'));
    assert.ok(decide(manifest(), { maxAgeMs: 1000 }).reasons.includes('stale_snapshot'));
    assert.ok(
      decide(manifest({ createdAt: '2027-01-01T00:00:00.000Z' })).reasons.includes('future_snapshot'),
    );
    assert.ok(
      decide(manifest(), { currentCreatedAt: '2026-12-19T10:00:00.000Z' }).reasons.includes('not_older_than_current'),
    );
  });

  it('refuses empty searchable snapshot and invalid decision context', () => {
    const onlyD = manifest({
      entries: [entry({ level: 'D', chunkCount: 1, contentHash: H('c'), indexed: false })],
    });
    assert.ok(decide(onlyD).reasons.includes('empty_snapshot'));
    assert.equal(decide(manifest(), { now: 'junk' }).allowed, false);
    assert.ok(decide(manifest(), { expectedCorpusVersion: '' }).reasons.includes('invalid_decision_context'));
    assert.equal(decide(null).allowed, false);
  });

  it('decision output is counts-only and inputs are not mutated', () => {
    const m = manifest();
    const before = JSON.stringify(m);
    const d = decide(m);
    assert.equal(JSON.stringify(m), before);
    assert.ok(!JSON.stringify(d).includes(H('a')));
  });
});

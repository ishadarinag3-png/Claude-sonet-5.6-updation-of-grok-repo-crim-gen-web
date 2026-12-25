import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackupManifest,
  verifyBackupManifest,
  selectBackupsForRetention,
  runSyntheticRestoreDrill,
  BACKUP_POLICY,
} from '../../lib/backup-restore.server';

const files = [
  { path: 'data/judgments.json', content: '{"synthetic":true}' },
  { path: 'config/plans.json', content: '{"plan":"preview"}' },
];

describe('backup manifest and checksum', () => {
  it('creates deterministic manifest with sha256 and totals', () => {
    const a = createBackupManifest(files, { createdAt: '2026-12-25T00:00:00.000Z', label: 'synthetic-drill' });
    const b = createBackupManifest([...files].reverse(), { createdAt: '2026-12-25T00:00:00.000Z', label: 'synthetic-drill' });
    assert.deepEqual(a, b);
    assert.equal(a.entryCount, 2);
    assert.match(a.entries[0].sha256, /^[a-f0-9]{64}$/);
    assert.match(a.manifestSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(verifyBackupManifest(a, files), { ok: true, failures: [] });
  });
  it('tamper, missing and extra files fail verification', () => {
    const m = createBackupManifest(files, { createdAt: '2026-12-25T00:00:00.000Z' });
    assert.equal(verifyBackupManifest(m, [{ path: files[0].path, content: 'tampered' }, files[1]]).ok, false);
    assert.match(verifyBackupManifest(m, [files[0]]).failures.join(' '), /missing/);
    assert.match(
      verifyBackupManifest(m, [...files, { path: 'extra.txt', content: 'x' }]).failures.join(' '),
      /extra/,
    );
  });
  it('rejects traversal, absolute, duplicate and secret-shaped paths', () => {
    for (const path of ['../etc/passwd', '/etc/passwd', 'a/../../b', '.env', 'keys/service-account.json', 'x/private-key.pem']) {
      assert.throws(() => createBackupManifest([{ path, content: 'x' }]));
    }
    assert.throws(() => createBackupManifest([files[0], files[0]]), /duplicate/i);
    assert.throws(() => createBackupManifest([]), /empty/i);
  });
});

describe('retention', () => {
  it('keeps newest N and never expires newest; policy is preview', () => {
    assert.equal(BACKUP_POLICY.ownerApproved, false);
    const backups = Array.from({ length: 10 }, (_, i) => ({
      id: `b${i}`,
      createdAt: new Date(Date.UTC(2026, 11, 25 - i)).toISOString(),
    }));
    const r = selectBackupsForRetention(backups, { keepLatest: 3 });
    assert.deepEqual(r.keep.map((b) => b.id), ['b0', 'b1', 'b2']);
    assert.deepEqual(r.expire.map((b) => b.id), ['b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9']);
    assert.equal(selectBackupsForRetention(backups, { keepLatest: 0 }).keep.length, 1);
    assert.ok(selectBackupsForRetention(backups, { keepLatest: Number.NaN }).keep.length >= 1);
  });
});

describe('synthetic restore drill', () => {
  it('restores byte-identical synthetic files and reports evidence', () => {
    const drill = runSyntheticRestoreDrill(files);
    assert.equal(drill.ok, true);
    assert.deepEqual(drill.restored, Object.fromEntries(files.map((f) => [f.path, f.content])));
    assert.equal(drill.evidence.syntheticOnly, true);
    assert.equal(drill.evidence.liveDataTouched, false);
  });
  it('drill fails closed on tampered bundle', () => {
    const drill = runSyntheticRestoreDrill(files, { tamperPath: files[0].path });
    assert.equal(drill.ok, false);
    assert.deepEqual(drill.restored, {});
  });
});

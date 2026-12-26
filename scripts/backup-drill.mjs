#!/usr/bin/env node
/**
 * Synthetic backup/restore drill CLI. Generates in-memory synthetic files,
 * builds a SHA-256 manifest, verifies it, runs a tamper check and a
 * retention-selection preview, and prints JSON evidence.
 * Touches no live data, no Firebase, no secrets, deletes nothing.
 * Run: bun scripts/backup-drill.mjs
 */
import { createHash } from 'node:crypto';
import { assertNoArgs } from './script-guards.mjs';

try {
  assertNoArgs(process.argv.slice(2), 'bun scripts/backup-drill.mjs');
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const files = [
  { path: 'data/synthetic-judgments.json', content: JSON.stringify({ synthetic: true, count: 0 }) },
  { path: 'config/synthetic-plans.json', content: JSON.stringify({ plan: 'preview', live: false }) },
  { path: 'reports/synthetic-health.json', content: JSON.stringify({ gate0: 'open', levelA: 0 }) },
];
const entries = files
  .map((f) => ({ path: f.path, bytes: Buffer.byteLength(f.content), sha256: sha256(f.content) }))
  .sort((a, b) => a.path.localeCompare(b.path));
const manifestSha256 = sha256(JSON.stringify(entries));
const verify = (bundle) =>
  bundle.every((f) => entries.find((e) => e.path === f.path)?.sha256 === sha256(f.content)) &&
  bundle.length === entries.length;
const tampered = files.map((f, i) => (i === 0 ? { ...f, content: `${f.content} TAMPERED` } : f));

console.log(JSON.stringify({
  drill: 'synthetic-backup-restore',
  syntheticOnly: true,
  liveDataTouched: false,
  deletionsPerformed: false,
  entryCount: entries.length,
  manifestSha256,
  verifyCleanBundle: verify(files),
  verifyTamperedBundle: verify(tampered),
  retentionPreview: 'keep-latest selection only; expiry deletion requires owner decision',
}, null, 2));
if (!verify(files) || verify(tampered)) process.exit(1);

# Backup / Restore & Disaster-Recovery Runbook (preview)

Status: infrastructure mechanics implemented and synthetic-drill tested.
No live backup exists yet; no schedule, storage bucket, encryption key or
retention period is owner-approved. Payments/external AI OFF, Gate 0 open,
Level A 0, Firestore rules undeployed, phases 0/65 verified.

## What exists

- `lib/backup-restore.server.ts` — deterministic SHA-256 manifest creation,
  bundle verification (tamper/missing/extra detection), retention selection
  (keep-latest, newest always kept, invalid config falls back instead of
  expiring everything), synthetic restore drill that fails closed and
  restores nothing from a tampered bundle.
- Safety rails: path traversal, absolute paths, duplicates and secret-shaped
  paths (`.env`, keys, credentials, tokens) are refused in manifests;
  entry/size caps bound bundles.
- `scripts/backup-drill.mjs` — synthetic CLI drill printing JSON evidence;
  touches no live data and deletes nothing.

## Restore procedure (once owner approves live backups)

1. Select backup by manifest; verify manifest checksum before any restore.
2. Verify every entry checksum; abort on any mismatch — never partial-restore.
3. Restore into an isolated staging target first; run health endpoint and
   unit/security suites against restored data.
4. Owner approves promotion to production; record drill evidence (date,
   manifest hash, entry count, verifier, outcome).

## Owner decisions required before live use

- Backup schedule/frequency and storage location (paid infrastructure).
- Encryption at rest/in transit and key custody.
- Retention periods and who may authorise expiry deletion.
- RPO/RTO targets and drill cadence.
- Which collections/data classes are in scope (privacy review).

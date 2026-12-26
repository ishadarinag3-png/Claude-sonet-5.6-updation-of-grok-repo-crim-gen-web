import { createHash } from 'node:crypto';

/**
 * Backup / restore disaster-recovery infrastructure (synthetic-drill grade).
 *
 * This module proves manifest, checksum, retention-selection and restore
 * mechanics on in-memory synthetic data only. It does not read live data,
 * touch Firebase, hold secrets, schedule backups, or delete anything.
 * Retention numbers are preview policy, NOT owner-approved: actual backup
 * scheduling, storage location, encryption keys, retention periods and any
 * deletion of expired backups remain owner decisions.
 *
 * Fail-closed declarations: every caller-supplied field is snapshotted
 * exactly once (flipping getters cannot pass validation with one value
 * and be used with another) and type/shape checked before use. A
 * manifest verifies only when version, counts, totals, per-entry
 * checksums and the manifest checksum all agree with the bundle;
 * malformed manifests/bundles verify as failures, never throw, and
 * never report success. Retention refuses malformed records outright
 * rather than letting them displace valid backups into the expire list.
 */
export const BACKUP_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  keepLatestDefault: 7,
  maxEntries: 10_000,
  maxTotalBytes: 512 * 1024 * 1024,
} as const;

export interface BackupFileInput {
  path: string;
  content: string;
}

export interface BackupManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BackupManifest {
  version: 1;
  label: string;
  createdAt: string;
  entryCount: number;
  totalBytes: number;
  entries: BackupManifestEntry[];
  manifestSha256: string;
}

const SECRET_PATH =
  /(^|\/)(\.env(\..*)?|\.envrc|\.npmrc|\.ssh\/.*|id_(rsa|dsa|ecdsa|ed25519)(\..*)?|.*\.(pem|key|p12|pfx|keystore|jks)|.*(secret|credential|private[-_]?key|service[-_]?account|adminsdk|api[-_]?key|password|token).*)$/i;
const SHA256_RE = /^[0-9a-f]{64}$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

function sha256(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Strict ISO-8601 with a real calendar date (2026-02-30 is refused). */
function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, s] = m;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  // Round-trip the calendar fields in UTC for Z timestamps; offset
  // timestamps are checked against their own wall-clock components.
  const offset = m[8];
  if (offset === 'Z') {
    const dt = new Date(ms);
    return (
      dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() + 1 === Number(mo) &&
      dt.getUTCDate() === Number(d) && dt.getUTCHours() === Number(h) &&
      dt.getUTCMinutes() === Number(mi) && dt.getUTCSeconds() === Number(s)
    );
  }
  const sign = offset.startsWith('-') ? -1 : 1;
  const offMin = sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
  const dt = new Date(ms + offMin * 60_000);
  return (
    dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() + 1 === Number(mo) &&
    dt.getUTCDate() === Number(d) && dt.getUTCHours() === Number(h) &&
    dt.getUTCMinutes() === Number(mi) && dt.getUTCSeconds() === Number(s)
  );
}

function validatePath(path: unknown): asserts path is string {
  if (
    typeof path !== 'string' || !path || path.length > 1024 ||
    path.startsWith('/') || path.includes('\\') || CONTROL_RE.test(path) ||
    /^[A-Za-z]:/.test(path)
  ) {
    throw new Error(`invalid backup path: ${typeof path === 'string' ? path.slice(0, 128) : typeof path}`);
  }
  const segments = path.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`path traversal rejected: ${path.slice(0, 128)}`);
  }
  if (SECRET_PATH.test(path)) {
    throw new Error(`secret-shaped path refused in backup manifest: ${path.slice(0, 128)}`);
  }
}

function validateLabel(label: unknown): asserts label is string {
  if (typeof label !== 'string' || !label.trim() || CONTROL_RE.test(label)) {
    throw new Error('invalid backup label');
  }
}

/** Snapshot each file's path/content exactly once, fully validated. */
function snapshotFiles(files: unknown): BackupFileInput[] {
  if (!Array.isArray(files)) throw new Error('backup files must be an array');
  if (!files.length) throw new Error('empty backup refused');
  if (files.length > BACKUP_POLICY.maxEntries) throw new Error('backup entry cap exceeded');
  const seen = new Set<string>();
  return files.map((file) => {
    if (!isRecord(file)) throw new Error('malformed backup file entry');
    const path: unknown = file.path;
    const content: unknown = file.content;
    validatePath(path);
    if (typeof content !== 'string') throw new Error(`backup content must be a string: ${path.slice(0, 128)}`);
    if (seen.has(path)) throw new Error(`duplicate backup path: ${path.slice(0, 128)}`);
    seen.add(path);
    return { path, content };
  });
}

export function createBackupManifest(
  files: BackupFileInput[],
  options: { createdAt?: string; label?: string } = {},
): BackupManifest {
  const snapshot = snapshotFiles(files);
  if (!isRecord(options)) throw new Error('malformed backup options');
  const createdAtRaw: unknown = options.createdAt;
  const labelRaw: unknown = options.label;
  const createdAt = createdAtRaw === undefined ? new Date().toISOString() : createdAtRaw;
  if (!isValidIsoTimestamp(createdAt)) throw new Error('invalid createdAt');
  const labelFull = labelRaw === undefined ? 'backup' : labelRaw;
  validateLabel(labelFull);
  const label = labelFull.slice(0, 80);
  let totalBytes = 0;
  const entries = snapshot
    .map((file) => {
      const bytes = Buffer.byteLength(file.content, 'utf8');
      totalBytes += bytes;
      return { path: file.path, bytes, sha256: sha256(file.content) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  if (totalBytes > BACKUP_POLICY.maxTotalBytes) throw new Error('backup size cap exceeded');
  const manifestSha256 = sha256(
    JSON.stringify({ version: 1, label, createdAt, entries }),
  );
  return {
    version: 1,
    label,
    createdAt,
    entryCount: entries.length,
    totalBytes,
    entries,
    manifestSha256,
  };
}

export function verifyBackupManifest(
  manifest: BackupManifest,
  files: BackupFileInput[],
): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  try {
    if (!isRecord(manifest)) return { ok: false, failures: ['manifest-malformed'] };
    // Snapshot every declared field exactly once.
    const version: unknown = manifest.version;
    const label: unknown = manifest.label;
    const createdAt: unknown = manifest.createdAt;
    const entryCount: unknown = manifest.entryCount;
    const totalBytes: unknown = manifest.totalBytes;
    const entriesRaw: unknown = manifest.entries;
    const manifestSha256: unknown = manifest.manifestSha256;

    if (version !== 1) failures.push('manifest-version-unsupported');
    try { validateLabel(label); if ((label as string).length > 80) failures.push('manifest-label-malformed'); } catch { failures.push('manifest-label-malformed'); }
    if (!isValidIsoTimestamp(createdAt)) failures.push('manifest-created-at-malformed');
    if (typeof manifestSha256 !== 'string' || !SHA256_RE.test(manifestSha256)) {
      failures.push('manifest-checksum-malformed');
    }
    const entries: BackupManifestEntry[] = [];
    if (!Array.isArray(entriesRaw)) {
      failures.push('manifest-entries-malformed');
    } else {
      const seen = new Set<string>();
      for (const entry of entriesRaw) {
        if (!isRecord(entry)) { failures.push('manifest-entry-malformed'); continue; }
        const path: unknown = entry.path;
        const bytes: unknown = entry.bytes;
        const entrySha: unknown = entry.sha256;
        try { validatePath(path); } catch { failures.push('manifest-entry-path-malformed'); continue; }
        if (seen.has(path)) { failures.push(`manifest-entry-duplicate: ${path.slice(0, 128)}`); continue; }
        seen.add(path);
        if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) {
          failures.push(`manifest-entry-bytes-malformed: ${path.slice(0, 128)}`); continue;
        }
        if (typeof entrySha !== 'string' || !SHA256_RE.test(entrySha)) {
          failures.push(`manifest-entry-checksum-malformed: ${path.slice(0, 128)}`); continue;
        }
        entries.push({ path, bytes, sha256: entrySha });
      }
    }
    if (typeof entryCount !== 'number' || !Number.isSafeInteger(entryCount) ||
        entryCount !== entries.length || entryCount !== (Array.isArray(entriesRaw) ? entriesRaw.length : -1)) {
      failures.push('manifest-entry-count-mismatch');
    }
    const declaredTotal = entries.reduce((sum, e) => sum + e.bytes, 0);
    if (typeof totalBytes !== 'number' || !Number.isSafeInteger(totalBytes) || totalBytes !== declaredTotal) {
      failures.push('manifest-total-bytes-mismatch');
    }
    if (failures.length > 0) return { ok: false, failures };

    let rebuilt: BackupManifest;
    try {
      rebuilt = createBackupManifest(files, {
        createdAt: createdAt as string,
        label: label as string,
      });
    } catch (error) {
      return { ok: false, failures: [error instanceof Error ? error.message : 'invalid bundle'] };
    }
    const expected = new Map(entries.map((e) => [e.path, e]));
    const actual = new Map(rebuilt.entries.map((e) => [e.path, e]));
    for (const [path, entry] of expected) {
      const got = actual.get(path);
      if (!got) failures.push(`missing: ${path.slice(0, 128)}`);
      else if (got.sha256 !== entry.sha256 || got.bytes !== entry.bytes) {
        failures.push(`checksum mismatch: ${path.slice(0, 128)}`);
      }
    }
    for (const path of actual.keys()) {
      if (!expected.has(path)) failures.push(`extra: ${path.slice(0, 128)}`);
    }
    if (rebuilt.manifestSha256 !== manifestSha256) {
      failures.push('manifest checksum mismatch');
    }
    return { ok: failures.length === 0, failures };
  } catch {
    return { ok: false, failures: ['manifest-malformed'] };
  }
}

export interface BackupRecord {
  id: string;
  createdAt: string;
}

/**
 * Retention selection only — returns keep/expire lists, deletes nothing.
 * The newest backup is always kept; invalid keepLatest falls back to the
 * preview default instead of expiring everything. Malformed records
 * (bogus id/timestamp, duplicates) refuse the whole selection: a NaN
 * timestamp must never sort a valid backup into the expire list.
 */
export function selectBackupsForRetention<T extends BackupRecord>(
  backups: T[],
  options: { keepLatest?: number } = {},
): { keep: T[]; expire: T[] } {
  if (!Array.isArray(backups)) throw new Error('backups must be an array');
  if (!isRecord(options)) throw new Error('malformed retention options');
  const seen = new Set<string>();
  const snapshot = backups.map((backup) => {
    if (!isRecord(backup)) throw new Error('malformed backup record');
    const id: unknown = backup.id;
    const createdAt: unknown = backup.createdAt;
    if (typeof id !== 'string' || !id.trim() || CONTROL_RE.test(id)) {
      throw new Error('malformed backup record id');
    }
    if (!isValidIsoTimestamp(createdAt)) throw new Error('malformed backup record createdAt');
    if (seen.has(id)) throw new Error(`duplicate backup record id: ${id.slice(0, 128)}`);
    seen.add(id);
    return { backup, id, createdMs: Date.parse(createdAt) };
  });
  const sorted = [...snapshot].sort(
    (a, b) => b.createdMs - a.createdMs || a.id.localeCompare(b.id),
  );
  const raw: unknown = options.keepLatest;
  const keepLatest =
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.max(1, Math.floor(raw))
      : BACKUP_POLICY.keepLatestDefault;
  return {
    keep: sorted.slice(0, keepLatest).map((s) => s.backup),
    expire: sorted.slice(keepLatest).map((s) => s.backup),
  };
}

export function runSyntheticRestoreDrill(
  files: BackupFileInput[],
  options: { tamperPath?: string } = {},
): {
  ok: boolean;
  restored: Record<string, string>;
  failures: string[];
  evidence: {
    syntheticOnly: true;
    liveDataTouched: false;
    entryCount: number;
    manifestSha256: string;
  };
} {
  const snapshot = snapshotFiles(files);
  const manifest = createBackupManifest(snapshot, { label: 'synthetic-restore-drill' });
  const evidence = {
    syntheticOnly: true as const,
    liveDataTouched: false as const,
    entryCount: manifest.entryCount,
    manifestSha256: manifest.manifestSha256,
  };
  if (!isRecord(options)) {
    return { ok: false, restored: {}, failures: ['malformed drill options'], evidence };
  }
  const tamperPath: unknown = options.tamperPath;
  if (tamperPath !== undefined &&
      (typeof tamperPath !== 'string' || !snapshot.some((f) => f.path === tamperPath))) {
    // A declared tamper that cannot be applied must not report a
    // successful drill: the tamper-evidence check never actually ran.
    return { ok: false, restored: {}, failures: ['tamper-path-unknown'], evidence };
  }
  const bundle = snapshot.map((file) =>
    file.path === tamperPath ? { ...file, content: `${file.content} TAMPERED` } : file,
  );
  const verification = verifyBackupManifest(manifest, bundle);
  if (!verification.ok) {
    // Fail closed: a tampered bundle restores nothing.
    return { ok: false, restored: {}, failures: verification.failures, evidence };
  }
  return {
    ok: true,
    restored: Object.fromEntries(bundle.map((f) => [f.path, f.content])),
    failures: [],
    evidence,
  };
}

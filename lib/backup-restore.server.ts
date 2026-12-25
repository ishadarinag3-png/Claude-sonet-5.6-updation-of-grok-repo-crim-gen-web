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
  /(^|\/)(\.env(\..*)?|.*(secret|credential|private[-_]?key|service[-_]?account|api[-_]?key|password|token).*)$/i;

function sha256(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

function validatePath(path: string): void {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
    throw new Error(`invalid backup path: ${path}`);
  }
  const segments = path.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`path traversal rejected: ${path}`);
  }
  if (SECRET_PATH.test(path)) {
    throw new Error(`secret-shaped path refused in backup manifest: ${path}`);
  }
}

export function createBackupManifest(
  files: BackupFileInput[],
  options: { createdAt?: string; label?: string } = {},
): BackupManifest {
  if (!files.length) throw new Error('empty backup refused');
  if (files.length > BACKUP_POLICY.maxEntries) throw new Error('backup entry cap exceeded');
  const seen = new Set<string>();
  let totalBytes = 0;
  const entries = files
    .map((file) => {
      validatePath(file.path);
      if (seen.has(file.path)) throw new Error(`duplicate backup path: ${file.path}`);
      seen.add(file.path);
      const bytes = Buffer.byteLength(file.content, 'utf8');
      totalBytes += bytes;
      return { path: file.path, bytes, sha256: sha256(file.content) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  if (totalBytes > BACKUP_POLICY.maxTotalBytes) throw new Error('backup size cap exceeded');
  const createdAt = options.createdAt ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(createdAt))) throw new Error('invalid createdAt');
  const label = (options.label ?? 'backup').slice(0, 80);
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
  let rebuilt: BackupManifest;
  try {
    rebuilt = createBackupManifest(files, {
      createdAt: manifest.createdAt,
      label: manifest.label,
    });
  } catch (error) {
    return { ok: false, failures: [error instanceof Error ? error.message : 'invalid bundle'] };
  }
  const expected = new Map(manifest.entries.map((e) => [e.path, e]));
  const actual = new Map(rebuilt.entries.map((e) => [e.path, e]));
  for (const [path, entry] of expected) {
    const got = actual.get(path);
    if (!got) failures.push(`missing: ${path}`);
    else if (got.sha256 !== entry.sha256 || got.bytes !== entry.bytes) {
      failures.push(`checksum mismatch: ${path}`);
    }
  }
  for (const path of actual.keys()) {
    if (!expected.has(path)) failures.push(`extra: ${path}`);
  }
  if (rebuilt.manifestSha256 !== manifest.manifestSha256 && failures.length === 0) {
    failures.push('manifest checksum mismatch');
  }
  return { ok: failures.length === 0, failures };
}

export interface BackupRecord {
  id: string;
  createdAt: string;
}

/**
 * Retention selection only — returns keep/expire lists, deletes nothing.
 * The newest backup is always kept; invalid keepLatest falls back to the
 * preview default instead of expiring everything.
 */
export function selectBackupsForRetention<T extends BackupRecord>(
  backups: T[],
  options: { keepLatest?: number } = {},
): { keep: T[]; expire: T[] } {
  const sorted = [...backups].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id),
  );
  const raw = options.keepLatest;
  const keepLatest =
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.max(1, Math.floor(raw))
      : BACKUP_POLICY.keepLatestDefault;
  return { keep: sorted.slice(0, keepLatest), expire: sorted.slice(keepLatest) };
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
  const manifest = createBackupManifest(files, { label: 'synthetic-restore-drill' });
  const bundle = files.map((file) =>
    file.path === options.tamperPath ? { ...file, content: `${file.content} TAMPERED` } : file,
  );
  const verification = verifyBackupManifest(manifest, bundle);
  const evidence = {
    syntheticOnly: true as const,
    liveDataTouched: false as const,
    entryCount: manifest.entryCount,
    manifestSha256: manifest.manifestSha256,
  };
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

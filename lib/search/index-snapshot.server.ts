import { createHash } from 'node:crypto';
import {
  LEVEL_A_COUNT,
  type AuthenticationLevel,
} from '../judgment-search-contract';

/**
 * Search index snapshot manifest + rollback decision (server-only, pure).
 *
 * A snapshot manifest is COUNTS ONLY: corpus version, schema version,
 * created-at, record/chunk counts by authentication level, a content
 * hash fingerprint over the entry hashes, and an integrity hash over
 * the manifest itself. No judgment text, ids, titles or PII ever enter
 * or leave this module — entry content hashes are folded into the
 * fingerprint and discarded.
 *
 * Rollback here is a DECISION / dry-run only. decideIndexSnapshotRollback
 * never mutates any index (rollbackPerformed is always false); applying
 * a rollback to a live backend (decided target OpenSearch, pilot SQLite
 * FTS5; neither connected — see search-index-adapter.ts) is a separate
 * owner decision. Gate 0 remains open, the real Level A count remains 0,
 * and the judgment pilot remains unintegrated: nothing here authorises
 * ingestion, rollback execution, commercial use, or any coverage claim.
 *
 * Fail-closed rollback refusals: Level D / quarantined leakage into the
 * searchable index, an official-verified claim while LEVEL_A_COUNT is
 * 0, schema downgrade or unsupported future schema, count or hash
 * mismatch (tampering), foreign corpus, stale/future snapshot, a
 * target not older than the current snapshot, an empty searchable
 * snapshot, an oversize manifest, or an invalid decision context.
 * Reasons are collected, not short-circuited, so one refusal names
 * every defect found. A manifest that records leakage faithfully still
 * verifies for integrity — policy refusal is the decision's job, so a
 * bad snapshot can be audited rather than silently unbuildable.
 */

export const INDEX_SNAPSHOT_SCHEMA_VERSION = 1;
/** Counts-only manifests are tiny; anything larger is not one of ours. */
export const MAX_INDEX_SNAPSHOT_MANIFEST_BYTES = 4096;
export const MAX_INDEX_SNAPSHOT_ENTRIES = 1_000_000;
const MAX_COUNT = 100_000_000;
const MAX_CHUNKS_PER_RECORD = 1_000_000;
const CORPUS_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const LEVELS: readonly AuthenticationLevel[] = ['A', 'B', 'C', 'D'];

export class IndexSnapshotError extends Error {
  readonly code: 'INVALID_SNAPSHOT_INPUT' | 'OFFICIAL_VERIFIED_CLAIM_REFUSED';

  constructor(code: IndexSnapshotError['code'], message: string) {
    super(message);
    this.name = 'IndexSnapshotError';
    this.code = code;
  }
}

/** One record as counted into a snapshot. Hash only — never text. */
export interface IndexSnapshotEntryInput {
  level: AuthenticationLevel;
  chunkCount: number;
  /** SHA-256 hex of the record content; folded into the fingerprint. */
  contentHash: string;
  /** Whether the record is present in the searchable index. */
  indexed: boolean;
  quarantine?: boolean;
  privacyHoldout?: boolean;
}

export type IndexSnapshotLevelCounts = Record<AuthenticationLevel, number>;

export interface IndexSnapshotManifest {
  schemaVersion: number;
  corpusVersion: string;
  createdAt: string;
  recordCountsByLevel: IndexSnapshotLevelCounts;
  chunkCountsByLevel: IndexSnapshotLevelCounts;
  totalRecords: number;
  totalChunks: number;
  /** A+B+C only; Level D is quarantined and never searchable. */
  searchableRecords: number;
  searchableChunks: number;
  quarantinedRecords: number;
  /** Level D records present in the searchable index. Must be 0. */
  levelDInSearchableIndex: number;
  /** D/quarantined/privacy-holdout records indexed. Must be 0. */
  quarantinedInSearchableIndex: number;
  /** Always false while LEVEL_A_COUNT is 0. */
  officialVerifiedClaim: boolean;
  /** SHA-256 over sorted (level, chunkCount, contentHash) entry tuples. */
  contentFingerprint: string;
  /** SHA-256 over the canonical manifest payload (integrity). */
  manifestHash: string;
}

export type IndexSnapshotReason =
  | 'invalid_manifest'
  | 'unexpected_fields'
  | 'manifest_too_large'
  | 'count_mismatch'
  | 'hash_mismatch'
  | 'level_d_leakage'
  | 'quarantined_leakage'
  | 'official_verified_claim_while_level_a_zero'
  | 'official_verified_claim_without_level_a_records'
  | 'schema_downgrade'
  | 'schema_unsupported'
  | 'foreign_corpus'
  | 'stale_snapshot'
  | 'future_snapshot'
  | 'not_older_than_current'
  | 'empty_snapshot'
  | 'invalid_decision_context';

const MANIFEST_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion', 'corpusVersion', 'createdAt',
  'recordCountsByLevel', 'chunkCountsByLevel',
  'totalRecords', 'totalChunks', 'searchableRecords', 'searchableChunks',
  'quarantinedRecords', 'levelDInSearchableIndex',
  'quarantinedInSearchableIndex', 'officialVerifiedClaim',
  'contentFingerprint', 'manifestHash',
]);
const ENTRY_KEYS: ReadonlySet<string> = new Set([
  'level', 'chunkCount', 'contentHash', 'indexed', 'quarantine', 'privacyHoldout',
]);

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_COUNT;
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function emptyCounts(): IndexSnapshotLevelCounts {
  return { A: 0, B: 0, C: 0, D: 0 };
}

/**
 * Plain-copy snapshot of a manifest, reading every own field (and the
 * nested per-level counts) exactly once. Verification, policy checks
 * and caller echoes must all judge the same values: a flipping
 * getter must not show clean counts to integrity and leaking counts
 * to nobody. Unexpected fields are preserved so they still refuse.
 */
export function snapshotIndexSnapshotManifest(
  manifest: IndexSnapshotManifest,
): IndexSnapshotManifest {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return manifest;
  }
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(manifest)) {
    const value = (manifest as unknown as Record<string, unknown>)[key];
    if (
      (key === 'recordCountsByLevel' || key === 'chunkCountsByLevel') &&
      value && typeof value === 'object' && !Array.isArray(value)
    ) {
      const counts: Record<string, unknown> = {};
      for (const levelKey of Object.keys(value)) {
        counts[levelKey] = (value as Record<string, unknown>)[levelKey];
      }
      copy[key] = counts;
    } else {
      copy[key] = value;
    }
  }
  return copy as unknown as IndexSnapshotManifest;
}

function manifestHashFor(m: Omit<IndexSnapshotManifest, 'manifestHash'>): string {
  // Fixed key order: canonical payload, independent of input ordering.
  const payload = JSON.stringify({
    schemaVersion: m.schemaVersion,
    corpusVersion: m.corpusVersion,
    createdAt: m.createdAt,
    recordCountsByLevel: m.recordCountsByLevel,
    chunkCountsByLevel: m.chunkCountsByLevel,
    totalRecords: m.totalRecords,
    totalChunks: m.totalChunks,
    searchableRecords: m.searchableRecords,
    searchableChunks: m.searchableChunks,
    quarantinedRecords: m.quarantinedRecords,
    levelDInSearchableIndex: m.levelDInSearchableIndex,
    quarantinedInSearchableIndex: m.quarantinedInSearchableIndex,
    officialVerifiedClaim: m.officialVerifiedClaim,
    contentFingerprint: m.contentFingerprint,
  });
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function invalid(message: string): IndexSnapshotError {
  return new IndexSnapshotError('INVALID_SNAPSHOT_INPUT', message);
}

/**
 * Build a counts-only snapshot manifest from entry hashes/counts.
 * Pure: no I/O, no clock (createdAt is supplied), inputs not mutated.
 * Leakage is recorded faithfully for audit; the rollback decision is
 * what refuses it. An official-verified claim is refused at build time
 * while LEVEL_A_COUNT is 0.
 */
export function buildIndexSnapshotManifest(input: {
  corpusVersion: string;
  createdAt: string;
  entries: readonly IndexSnapshotEntryInput[];
  /** Defaults to INDEX_SNAPSHOT_SCHEMA_VERSION; historical values allowed. */
  schemaVersion?: number;
  officialVerifiedClaim?: boolean;
}): IndexSnapshotManifest {
  if (!input || typeof input !== 'object') throw invalid('Snapshot input is required.');
  // Snapshot every input field exactly once (flipping getters).
  const corpusVersion = input.corpusVersion;
  const createdAt = input.createdAt;
  const declaredSchemaVersion = input.schemaVersion;
  const declaredOfficialVerifiedClaim = input.officialVerifiedClaim;
  const declaredEntries = input.entries;
  if (typeof corpusVersion !== 'string' || !CORPUS_VERSION_PATTERN.test(corpusVersion)) {
    throw invalid('corpusVersion must be a bounded version identifier.');
  }
  if (parseTimestamp(createdAt) === null) {
    throw invalid('createdAt must be a valid ISO timestamp.');
  }
  const schemaVersion = declaredSchemaVersion ?? INDEX_SNAPSHOT_SCHEMA_VERSION;
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > 999) {
    throw invalid('schemaVersion must be a positive integer.');
  }
  const officialVerifiedClaim = declaredOfficialVerifiedClaim ?? false;
  if (typeof officialVerifiedClaim !== 'boolean') {
    throw invalid('officialVerifiedClaim must be a boolean.');
  }
  if (officialVerifiedClaim && LEVEL_A_COUNT === 0) {
    throw new IndexSnapshotError(
      'OFFICIAL_VERIFIED_CLAIM_REFUSED',
      'Official-verified claim refused while the Level A count is 0.',
    );
  }
  const rawEntries: unknown = declaredEntries;
  if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
    throw invalid('A snapshot requires at least one entry.');
  }
  if (rawEntries.length > MAX_INDEX_SNAPSHOT_ENTRIES) {
    throw invalid('Snapshot entry count exceeds the bounded maximum.');
  }

  const recordCountsByLevel = emptyCounts();
  const chunkCountsByLevel = emptyCounts();
  let levelDInSearchableIndex = 0;
  let quarantinedInSearchableIndex = 0;
  const tuples: string[] = [];

  // Snapshot entries first: validation, counts, leakage and the
  // fingerprint tuple must all judge the same field values.
  const entries = (rawEntries as IndexSnapshotEntryInput[]).map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    if (Object.keys(raw).some((key) => !ENTRY_KEYS.has(key))) {
      throw invalid('Snapshot entry carries an unexpected field; counts and hashes only.');
    }
    return {
      level: raw.level,
      chunkCount: raw.chunkCount,
      contentHash: raw.contentHash,
      indexed: raw.indexed,
      quarantine: raw.quarantine,
      privacyHoldout: raw.privacyHoldout,
    } as IndexSnapshotEntryInput;
  });
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') throw invalid('Snapshot entry is malformed.');
    if (!LEVELS.includes(entry.level)) throw invalid('Snapshot entry has an unknown level.');
    if (
      !Number.isInteger(entry.chunkCount) ||
      entry.chunkCount < 1 ||
      entry.chunkCount > MAX_CHUNKS_PER_RECORD
    ) {
      throw invalid('Snapshot entry chunkCount is out of bounds.');
    }
    if (typeof entry.contentHash !== 'string' || !SHA256_HEX.test(entry.contentHash)) {
      throw invalid('Snapshot entry contentHash must be SHA-256 hex.');
    }
    if (typeof entry.indexed !== 'boolean') throw invalid('Snapshot entry indexed must be a boolean.');
    if (entry.quarantine !== undefined && typeof entry.quarantine !== 'boolean') {
      throw invalid('Snapshot entry quarantine must be a boolean.');
    }
    if (entry.privacyHoldout !== undefined && typeof entry.privacyHoldout !== 'boolean') {
      throw invalid('Snapshot entry privacyHoldout must be a boolean.');
    }
    recordCountsByLevel[entry.level] += 1;
    chunkCountsByLevel[entry.level] += entry.chunkCount;
    const quarantined = entry.level === 'D' || entry.quarantine === true || entry.privacyHoldout === true;
    if (entry.indexed && entry.level === 'D') levelDInSearchableIndex += 1;
    if (entry.indexed && quarantined) quarantinedInSearchableIndex += 1;
    tuples.push(JSON.stringify([entry.level, entry.chunkCount, entry.contentHash]));
  }

  tuples.sort();
  const contentFingerprint = createHash('sha256')
    .update(JSON.stringify(tuples), 'utf8')
    .digest('hex');

  const totalChunksAll = LEVELS.reduce(
    (sum: number, l: AuthenticationLevel) => sum + chunkCountsByLevel[l], 0,
  );
  if (totalChunksAll > MAX_COUNT) {
    // A manifest the verifier itself would refuse must not be built.
    throw invalid('Snapshot chunk total exceeds the bounded maximum.');
  }
  const base: Omit<IndexSnapshotManifest, 'manifestHash'> = {
    schemaVersion,
    corpusVersion,
    createdAt,
    recordCountsByLevel,
    chunkCountsByLevel,
    totalRecords: LEVELS.reduce((sum: number, l: AuthenticationLevel) => sum + recordCountsByLevel[l], 0),
    totalChunks: LEVELS.reduce((sum: number, l: AuthenticationLevel) => sum + chunkCountsByLevel[l], 0),
    searchableRecords: recordCountsByLevel.A + recordCountsByLevel.B + recordCountsByLevel.C,
    searchableChunks: chunkCountsByLevel.A + chunkCountsByLevel.B + chunkCountsByLevel.C,
    quarantinedRecords: recordCountsByLevel.D,
    levelDInSearchableIndex,
    quarantinedInSearchableIndex,
    officialVerifiedClaim,
    contentFingerprint,
  };
  const manifest: IndexSnapshotManifest = { ...base, manifestHash: manifestHashFor(base) };
  if (Buffer.byteLength(JSON.stringify(manifest), 'utf8') > MAX_INDEX_SNAPSHOT_MANIFEST_BYTES) {
    throw invalid('Snapshot manifest exceeds the bounded manifest size.');
  }
  return manifest;
}

/**
 * Integrity verification only (structure, bounds, count consistency,
 * hash). Policy (leakage, claims, staleness) is the rollback decision.
 */
export function verifyIndexSnapshotManifest(
  declaredManifest: IndexSnapshotManifest,
): { ok: boolean; reasons: IndexSnapshotReason[] } {
  const reasons = new Set<IndexSnapshotReason>();
  if (!declaredManifest || typeof declaredManifest !== 'object' || Array.isArray(declaredManifest)) {
    return { ok: false, reasons: ['invalid_manifest'] };
  }
  let manifest: IndexSnapshotManifest;
  try {
    manifest = snapshotIndexSnapshotManifest(declaredManifest);
  } catch {
    return { ok: false, reasons: ['invalid_manifest'] };
  }
  let byteLength: number;
  try {
    byteLength = Buffer.byteLength(JSON.stringify(manifest), 'utf8');
  } catch {
    return { ok: false, reasons: ['invalid_manifest'] };
  }
  if (byteLength > MAX_INDEX_SNAPSHOT_MANIFEST_BYTES) reasons.add('manifest_too_large');
  if (Object.keys(manifest).some((key) => !MANIFEST_KEYS.has(key))) {
    reasons.add('unexpected_fields');
  }
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion < 1 || manifest.schemaVersion > 999) {
    reasons.add('invalid_manifest');
  }
  if (typeof manifest.corpusVersion !== 'string' || !CORPUS_VERSION_PATTERN.test(manifest.corpusVersion)) {
    reasons.add('invalid_manifest');
  }
  if (parseTimestamp(manifest.createdAt) === null) reasons.add('invalid_manifest');
  if (typeof manifest.officialVerifiedClaim !== 'boolean') reasons.add('invalid_manifest');

  const countsValid = (counts: unknown): counts is IndexSnapshotLevelCounts =>
    !!counts &&
    typeof counts === 'object' &&
    LEVELS.every((l) => isCount((counts as Record<string, unknown>)[l])) &&
    Object.keys(counts as object).every((key) => (LEVELS as readonly string[]).includes(key));

  if (!countsValid(manifest.recordCountsByLevel) || !countsValid(manifest.chunkCountsByLevel)) {
    reasons.add('count_mismatch');
  } else {
    const r = manifest.recordCountsByLevel;
    const c = manifest.chunkCountsByLevel;
    // Every counted record carries at least one chunk (builder contract);
    // searchable totals exclude D, so searchable > A+B+C would mean the
    // quarantined level leaked into the searchable count.
    const consistent =
      LEVELS.every((l) => c[l] >= r[l]) &&
      manifest.totalRecords === r.A + r.B + r.C + r.D &&
      manifest.totalChunks === c.A + c.B + c.C + c.D &&
      manifest.searchableRecords === r.A + r.B + r.C &&
      manifest.searchableChunks === c.A + c.B + c.C &&
      manifest.quarantinedRecords === r.D &&
      isCount(manifest.levelDInSearchableIndex) &&
      manifest.levelDInSearchableIndex <= r.D &&
      isCount(manifest.quarantinedInSearchableIndex) &&
      manifest.quarantinedInSearchableIndex >= manifest.levelDInSearchableIndex &&
      manifest.quarantinedInSearchableIndex <= manifest.totalRecords;
    if (!consistent) reasons.add('count_mismatch');
  }
  for (const field of [
    'totalRecords', 'totalChunks', 'searchableRecords',
    'searchableChunks', 'quarantinedRecords',
  ] as const) {
    if (!isCount(manifest[field])) reasons.add('count_mismatch');
  }

  if (
    typeof manifest.contentFingerprint !== 'string' ||
    !SHA256_HEX.test(manifest.contentFingerprint) ||
    typeof manifest.manifestHash !== 'string' ||
    !SHA256_HEX.test(manifest.manifestHash)
  ) {
    reasons.add('hash_mismatch');
  } else if (!reasons.has('count_mismatch') && !reasons.has('invalid_manifest')) {
    // Recompute only over well-formed fields; malformed ones already refuse.
    const { manifestHash, ...rest } = manifest as IndexSnapshotManifest &
      Record<string, unknown>;
    void manifestHash;
    const base = Object.fromEntries(
      Object.entries(rest).filter(([key]) => MANIFEST_KEYS.has(key)),
    ) as Omit<IndexSnapshotManifest, 'manifestHash'>;
    if (manifestHashFor(base) !== manifest.manifestHash) reasons.add('hash_mismatch');
  }

  return { ok: reasons.size === 0, reasons: [...reasons] };
}

export interface IndexSnapshotRollbackDecision {
  decision: 'allow_dry_run' | 'refuse';
  allowed: boolean;
  /** Always true: this module decides, it never executes a rollback. */
  dryRun: true;
  /** Always false: no live index is mutated here. */
  rollbackPerformed: false;
  reasons: IndexSnapshotReason[];
  /** Counts-only echo of the target; null when unusable. */
  target: {
    corpusVersion: string;
    schemaVersion: number;
    createdAt: string;
    totalRecords: number;
    totalChunks: number;
    searchableRecords: number;
  } | null;
}

/**
 * Decide (never perform) whether rolling back to `target` would be
 * allowed. Fail-closed: any defect, foreign/stale target, or invalid
 * decision context refuses, with every reason named.
 */
export function decideIndexSnapshotRollback(input: {
  target: IndexSnapshotManifest;
  /** Corpus the live index serves; a different corpus is foreign. */
  expectedCorpusVersion: string;
  currentSchemaVersion?: number;
  /** Created-at of the current snapshot; target must be older. */
  currentCreatedAt?: string;
  now: string;
  maxAgeMs: number;
}): IndexSnapshotRollbackDecision {
  const reasons = new Set<IndexSnapshotReason>();
  // Snapshot input and target exactly once: verification and every
  // policy check below judge the same values.
  let target: IndexSnapshotManifest | undefined;
  try {
    target = input?.target
      ? snapshotIndexSnapshotManifest(input.target)
      : input?.target;
  } catch {
    target = undefined;
    reasons.add('invalid_manifest');
  }
  const expectedCorpusVersion = input?.expectedCorpusVersion;
  const declaredNow = input?.now;
  const maxAgeMs = input?.maxAgeMs;
  const currentCreatedAt = input?.currentCreatedAt;

  const nowMs = parseTimestamp(declaredNow);
  const currentSchemaVersion = input?.currentSchemaVersion ?? INDEX_SNAPSHOT_SCHEMA_VERSION;
  if (
    typeof expectedCorpusVersion !== 'string' ||
    !CORPUS_VERSION_PATTERN.test(expectedCorpusVersion) ||
    nowMs === null ||
    !Number.isFinite(maxAgeMs) ||
    (maxAgeMs as number) <= 0 ||
    !Number.isInteger(currentSchemaVersion) ||
    currentSchemaVersion < 1 ||
    currentSchemaVersion > 999 ||
    (currentCreatedAt !== undefined && parseTimestamp(currentCreatedAt) === null)
  ) {
    reasons.add('invalid_decision_context');
  }

  const verification = verifyIndexSnapshotManifest(target as IndexSnapshotManifest);
  for (const reason of verification.reasons) reasons.add(reason);

  const usable =
    !!target && typeof target === 'object' && !Array.isArray(target);
  if (usable && target) {
    if (isCount(target.levelDInSearchableIndex) && target.levelDInSearchableIndex > 0) {
      reasons.add('level_d_leakage');
    }
    if (isCount(target.quarantinedInSearchableIndex) && target.quarantinedInSearchableIndex > 0) {
      reasons.add('quarantined_leakage');
    }
    if (target.officialVerifiedClaim === true && LEVEL_A_COUNT === 0) {
      reasons.add('official_verified_claim_while_level_a_zero');
    }
    if (
      target.officialVerifiedClaim === true &&
      target.recordCountsByLevel?.A === 0
    ) {
      reasons.add('official_verified_claim_without_level_a_records');
    }
    if (Number.isInteger(target.schemaVersion)) {
      if (target.schemaVersion < currentSchemaVersion) reasons.add('schema_downgrade');
      if (target.schemaVersion > currentSchemaVersion) reasons.add('schema_unsupported');
    }
    if (
      typeof target.corpusVersion === 'string' &&
      typeof expectedCorpusVersion === 'string' &&
      target.corpusVersion !== expectedCorpusVersion
    ) {
      reasons.add('foreign_corpus');
    }
    const createdMs = parseTimestamp(target.createdAt);
    if (createdMs !== null && nowMs !== null) {
      if (createdMs > nowMs) reasons.add('future_snapshot');
      else if (Number.isFinite(maxAgeMs) && nowMs - createdMs > (maxAgeMs as number)) {
        reasons.add('stale_snapshot');
      }
      const currentMs = parseTimestamp(currentCreatedAt);
      if (currentMs !== null && createdMs >= currentMs) {
        reasons.add('not_older_than_current');
      }
    }
    if (target.searchableRecords === 0) reasons.add('empty_snapshot');
  }

  const allowed = reasons.size === 0;
  return {
    decision: allowed ? 'allow_dry_run' : 'refuse',
    allowed,
    dryRun: true,
    rollbackPerformed: false,
    reasons: [...reasons],
    target: usable && target
      ? {
          corpusVersion: String(target.corpusVersion ?? ''),
          schemaVersion: Number(target.schemaVersion ?? 0),
          createdAt: String(target.createdAt ?? ''),
          totalRecords: Number(target.totalRecords ?? 0),
          totalChunks: Number(target.totalChunks ?? 0),
          searchableRecords: Number(target.searchableRecords ?? 0),
        }
      : null,
  };
}

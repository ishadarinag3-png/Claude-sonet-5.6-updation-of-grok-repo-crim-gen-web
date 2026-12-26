import {
  LEVEL_A_COUNT,
  type AuthenticationLevel,
} from '../judgment-search-contract';
import {
  buildIndexSnapshotManifest,
  decideIndexSnapshotRollback,
  snapshotIndexSnapshotManifest,
  verifyIndexSnapshotManifest,
  IndexSnapshotError,
  MAX_INDEX_SNAPSHOT_ENTRIES,
  type IndexSnapshotEntryInput,
  type IndexSnapshotLevelCounts,
  type IndexSnapshotManifest,
  type IndexSnapshotReason,
} from './index-snapshot.server';

/**
 * Search index snapshot restore planner (server-only, DRY-RUN ONLY).
 *
 * Composes the snapshot module's manifest verification and rollback
 * decision into a counts-only restore plan: given the current and
 * target snapshot manifests plus their hash-only entry descriptors,
 * it counts records/chunks to add, remove, keep, and level-change,
 * and the bounded batch count implied by caller-injected batch
 * policy. Entry identity is the content hash (the snapshot module
 * accepts no record ids, titles or text, and neither does this
 * planner): changed content therefore counts as a remove plus an
 * add, and the same hash at a different searchable level counts as
 * a level change. Entries must reproduce their manifest exactly
 * (fingerprint, counts, integrity hash) or the plan refuses, so a
 * manifest cannot be paired with a different entry set.
 *
 * Nothing here restores, rolls back, indexes, or touches a live
 * backend: mode must be exactly 'dry_run' (live mode is refused
 * before anything is parsed), restorePerformed and
 * rollbackPerformed are literally false, indexing is OFF, and
 * Gate 0 remains open with the real Level A count at 0. Applying a
 * plan to a real index is a separate owner decision behind Gate 0.
 * There is no route or live-index wiring for this module.
 *
 * No policy defaults are invented: expected corpus, current schema
 * version, decision time, maximum target age, batch size and batch
 * bound are all required caller inputs, validated and bounded.
 *
 * Fail-closed refusals (returned, never thrown, reason codes only —
 * no ids, hashes, text or caller values are echoed): live/missing
 * mode, malformed or unexpected fields anywhere in the unknown
 * input, invalid policy, manifest integrity failure, entries that
 * do not reproduce their manifest, corpus/schema mismatch, a
 * rollback decision refusal (foreign/stale/future/not-older target,
 * schema downgrade, leakage, official-verified claim), any Level D
 * or quarantined/privacy-holdout entry in the target (quarantined
 * records are never planned back into the searchable index), a
 * quarantined current record reappearing clean in the target
 * (promotion), Level A entries while LEVEL_A_COUNT is 0,
 * non-indexed searchable entries, duplicate entry hashes, hash
 * conflicts (one hash, differing level/chunk descriptors), and a
 * plan whose operation count exceeds batchSize * maxBatches.
 * Current quarantined records are remove-only: indexed ones count
 * as removals, absent ones as quarantinedAbsentRecords with no
 * operation. Counts are produced only for an authorised dry-run
 * plan, except that a batch-bound refusal still shows the counts
 * that exceeded the bound.
 */

export type IndexSnapshotRestoreReason =
  | 'live_mode_refused'
  | 'invalid_input'
  | 'unexpected_fields'
  | 'invalid_policy'
  | 'current_manifest_invalid'
  | 'target_manifest_invalid'
  | 'current_entries_invalid'
  | 'target_entries_invalid'
  | 'current_manifest_entries_mismatch'
  | 'target_manifest_entries_mismatch'
  | 'corpus_mismatch'
  | 'schema_mismatch'
  | 'official_verified_claim_refused'
  | 'rollback_refused'
  | 'target_level_d_present'
  | 'target_quarantined_present'
  | 'target_entry_not_indexed'
  | 'current_entry_not_indexed'
  | 'level_a_present_while_level_a_zero'
  | 'quarantined_promotion_refused'
  | 'duplicate_entry_hash'
  | 'hash_conflict'
  | 'batch_bound_exceeded';

export interface IndexSnapshotRestoreSide {
  manifest: IndexSnapshotManifest;
  entries: readonly IndexSnapshotEntryInput[];
}

/** Typed convenience shape; the planner validates unknown input. */
export interface IndexSnapshotRestoreInput {
  /** Must be exactly 'dry_run'. Anything else is refused. */
  mode: 'dry_run';
  current: IndexSnapshotRestoreSide;
  target: IndexSnapshotRestoreSide;
  /** Corpus both snapshots must belong to. No default. */
  expectedCorpusVersion: string;
  /** Schema version of the running index. No default. */
  currentSchemaVersion: number;
  /** Decision time (ISO timestamp). No default; no clock is read. */
  now: string;
  /** Maximum acceptable target snapshot age in ms. No default. */
  maxAgeMs: number;
  /** Operations per batch. No default. */
  batchSize: number;
  /** Maximum batches the plan may span. No default. */
  maxBatches: number;
}

export interface IndexSnapshotRestoreCounts {
  currentRecords: number;
  currentChunks: number;
  targetRecords: number;
  targetChunks: number;
  addRecords: number;
  addChunks: number;
  removeRecords: number;
  removeChunks: number;
  keepRecords: number;
  keepChunks: number;
  levelChangeRecords: number;
  levelChangeChunks: number;
  /** Current quarantined records absent from the index: no operation. */
  quarantinedAbsentRecords: number;
  /** add + remove + levelChange. Keeps are no-ops. */
  operations: number;
  addByLevel: IndexSnapshotLevelCounts;
  removeByLevel: IndexSnapshotLevelCounts;
  keepByLevel: IndexSnapshotLevelCounts;
  levelChangeByTargetLevel: IndexSnapshotLevelCounts;
}

export interface IndexSnapshotRestorePlan {
  status: 'planned_dry_run' | 'refused';
  allowed: boolean;
  mode: 'dry_run';
  /** Always true: this module plans, it never executes a restore. */
  dryRun: true;
  /** Always false: no restore is performed here. */
  restorePerformed: false;
  /** Always false: no rollback is performed here. */
  rollbackPerformed: false;
  /** Always false while Gate 0 is open and indexing is OFF. */
  indexingEnabled: false;
  provider: 'off';
  liveIndexTouched: false;
  gate0: 'open';
  reasons: IndexSnapshotRestoreReason[];
  /** Snapshot-module reason codes for the current manifest. */
  currentSnapshotReasons: IndexSnapshotReason[];
  /** Snapshot-module reason codes for the target manifest. */
  targetSnapshotReasons: IndexSnapshotReason[];
  /** Composed rollback decision; null when policy was unusable. */
  rollbackDecision: 'allow_dry_run' | 'refuse' | null;
  rollbackReasons: IndexSnapshotReason[];
  /** Counts-only plan; null unless authorised (or batch-bound refusal). */
  counts: IndexSnapshotRestoreCounts | null;
  batch: {
    batchSize: number;
    maxBatches: number;
    batchCount: number;
    withinBound: boolean;
  } | null;
}

const INPUT_KEYS: ReadonlySet<string> = new Set([
  'mode', 'current', 'target', 'expectedCorpusVersion',
  'currentSchemaVersion', 'now', 'maxAgeMs', 'batchSize', 'maxBatches',
]);
const SIDE_KEYS: ReadonlySet<string> = new Set(['manifest', 'entries']);
const ENTRY_KEYS: ReadonlySet<string> = new Set([
  'level', 'chunkCount', 'contentHash', 'indexed', 'quarantine', 'privacyHoldout',
]);
const LEVELS: readonly AuthenticationLevel[] = ['A', 'B', 'C', 'D'];
const CORPUS_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const MAX_CHUNKS_PER_RECORD = 1_000_000;
const MAX_BATCH_SIZE = 1_000_000;
const MAX_BATCHES = 1_000_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function emptyLevelCounts(): IndexSnapshotLevelCounts {
  return { A: 0, B: 0, C: 0, D: 0 };
}

function isQuarantined(entry: IndexSnapshotEntryInput): boolean {
  return entry.level === 'D' || entry.quarantine === true || entry.privacyHoldout === true;
}

/** Strict entry validation mirroring the snapshot builder's bounds. */
function parseEntries(value: unknown): IndexSnapshotEntryInput[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_INDEX_SNAPSHOT_ENTRIES) {
    return null;
  }
  const entries: IndexSnapshotEntryInput[] = [];
  for (const declared of value) {
    if (!isPlainObject(declared)) return null;
    if (Object.keys(declared).some((key) => !ENTRY_KEYS.has(key))) return null;
    // Read each field exactly once, then validate the snapshot.
    const raw: Record<string, unknown> = {
      level: declared.level,
      chunkCount: declared.chunkCount,
      contentHash: declared.contentHash,
      indexed: declared.indexed,
      quarantine: declared.quarantine,
      privacyHoldout: declared.privacyHoldout,
    };
    if (!LEVELS.includes(raw.level as AuthenticationLevel)) return null;
    if (
      !Number.isInteger(raw.chunkCount) ||
      (raw.chunkCount as number) < 1 ||
      (raw.chunkCount as number) > MAX_CHUNKS_PER_RECORD
    ) {
      return null;
    }
    if (typeof raw.contentHash !== 'string' || !SHA256_HEX.test(raw.contentHash)) return null;
    if (typeof raw.indexed !== 'boolean') return null;
    if (raw.quarantine !== undefined && typeof raw.quarantine !== 'boolean') return null;
    if (raw.privacyHoldout !== undefined && typeof raw.privacyHoldout !== 'boolean') return null;
    // Plain copy: manifest reproduction, policy and diff must judge
    // the same values, not a flipping getter's later answers.
    entries.push({
      level: raw.level as AuthenticationLevel,
      chunkCount: raw.chunkCount as number,
      contentHash: raw.contentHash as string,
      indexed: raw.indexed as boolean,
      quarantine: raw.quarantine as boolean | undefined,
      privacyHoldout: raw.privacyHoldout as boolean | undefined,
    });
  }
  return entries;
}

interface ParsedSide {
  manifest: IndexSnapshotManifest | null;
  entries: IndexSnapshotEntryInput[] | null;
  snapshotReasons: IndexSnapshotReason[];
}

function manifestsEqual(
  a: IndexSnapshotManifest,
  b: IndexSnapshotManifest,
): boolean {
  return (
    a.schemaVersion === b.schemaVersion &&
    a.corpusVersion === b.corpusVersion &&
    a.createdAt === b.createdAt &&
    LEVELS.every(
      (l) =>
        a.recordCountsByLevel[l] === b.recordCountsByLevel[l] &&
        a.chunkCountsByLevel[l] === b.chunkCountsByLevel[l],
    ) &&
    a.totalRecords === b.totalRecords &&
    a.totalChunks === b.totalChunks &&
    a.searchableRecords === b.searchableRecords &&
    a.searchableChunks === b.searchableChunks &&
    a.quarantinedRecords === b.quarantinedRecords &&
    a.levelDInSearchableIndex === b.levelDInSearchableIndex &&
    a.quarantinedInSearchableIndex === b.quarantinedInSearchableIndex &&
    a.officialVerifiedClaim === b.officialVerifiedClaim &&
    a.contentFingerprint === b.contentFingerprint &&
    a.manifestHash === b.manifestHash
  );
}

/**
 * Plan (never perform) a snapshot restore. Accepts unknown input,
 * validates it fail-closed, and returns reason codes only on refusal.
 */
export function planIndexSnapshotRestoreDryRun(
  input: unknown,
): IndexSnapshotRestorePlan {
  const reasons = new Set<IndexSnapshotRestoreReason>();
  let currentSnapshotReasons: IndexSnapshotReason[] = [];
  let targetSnapshotReasons: IndexSnapshotReason[] = [];
  let rollbackDecision: IndexSnapshotRestorePlan['rollbackDecision'] = null;
  let rollbackReasons: IndexSnapshotReason[] = [];
  let counts: IndexSnapshotRestoreCounts | null = null;
  let batch: IndexSnapshotRestorePlan['batch'] = null;

  const finish = (): IndexSnapshotRestorePlan => {
    const allowed = reasons.size === 0;
    return {
      status: allowed ? 'planned_dry_run' : 'refused',
      allowed,
      mode: 'dry_run',
      dryRun: true,
      restorePerformed: false,
      rollbackPerformed: false,
      indexingEnabled: false,
      provider: 'off',
      liveIndexTouched: false,
      gate0: 'open',
      reasons: [...reasons],
      currentSnapshotReasons,
      targetSnapshotReasons,
      rollbackDecision,
      rollbackReasons,
      counts,
      batch,
    };
  };

  // 1. Mode gate first: live mode never reaches manifests or entries.
  if (!isPlainObject(input)) {
    reasons.add('invalid_input');
    return finish();
  }
  const declaredMode = input.mode;
  if (declaredMode !== 'dry_run') {
    reasons.add(declaredMode === undefined ? 'invalid_input' : 'live_mode_refused');
    return finish();
  }
  const declaredCurrent = input.current;
  const declaredTarget = input.target;
  if (Object.keys(input).some((key) => !INPUT_KEYS.has(key))) {
    reasons.add('unexpected_fields');
  }

  // 2. Caller-injected policy: required, bounded, no defaults.
  const expectedCorpusVersion = input.expectedCorpusVersion;
  const currentSchemaVersion = input.currentSchemaVersion;
  const now = input.now;
  const maxAgeMs = input.maxAgeMs;
  const batchSize = input.batchSize;
  const maxBatches = input.maxBatches;
  const corpusPolicyValid =
    typeof expectedCorpusVersion === 'string' &&
    CORPUS_VERSION_PATTERN.test(expectedCorpusVersion);
  const schemaPolicyValid =
    Number.isInteger(currentSchemaVersion) &&
    (currentSchemaVersion as number) >= 1 &&
    (currentSchemaVersion as number) <= 999;
  const nowValid =
    typeof now === 'string' &&
    now.length > 0 &&
    now.length <= 64 &&
    Number.isFinite(Date.parse(now));
  const maxAgeValid =
    typeof maxAgeMs === 'number' &&
    Number.isFinite(maxAgeMs) &&
    maxAgeMs > 0 &&
    maxAgeMs <= Number.MAX_SAFE_INTEGER;
  const batchPolicyValid =
    Number.isInteger(batchSize) &&
    (batchSize as number) >= 1 &&
    (batchSize as number) <= MAX_BATCH_SIZE &&
    Number.isInteger(maxBatches) &&
    (maxBatches as number) >= 1 &&
    (maxBatches as number) <= MAX_BATCHES;
  if (
    !corpusPolicyValid || !schemaPolicyValid || !nowValid ||
    !maxAgeValid || !batchPolicyValid
  ) {
    reasons.add('invalid_policy');
  }

  // 3. Parse and verify each side: manifest integrity (snapshot
  //    module), strict entries, entries reproduce the manifest.
  const parseSide = (raw: unknown, sideName: 'current' | 'target'): ParsedSide => {
    const manifestReason =
      sideName === 'current' ? 'current_manifest_invalid' : 'target_manifest_invalid';
    const entriesReason =
      sideName === 'current' ? 'current_entries_invalid' : 'target_entries_invalid';
    const mismatchReason =
      sideName === 'current'
        ? 'current_manifest_entries_mismatch'
        : 'target_manifest_entries_mismatch';
    if (!isPlainObject(raw)) {
      reasons.add('invalid_input');
      return { manifest: null, entries: null, snapshotReasons: [] };
    }
    if (Object.keys(raw).some((key) => !SIDE_KEYS.has(key))) {
      reasons.add('unexpected_fields');
    }
    const declaredManifest = raw.manifest;
    const declaredEntries = raw.entries;
    let manifest: IndexSnapshotManifest | null = null;
    if (isPlainObject(declaredManifest)) {
      try {
        manifest = snapshotIndexSnapshotManifest(
          declaredManifest as unknown as IndexSnapshotManifest,
        );
      } catch {
        manifest = null;
        reasons.add(manifestReason);
      }
    }
    const verification = verifyIndexSnapshotManifest(
      manifest as IndexSnapshotManifest,
    );
    if (!verification.ok) reasons.add(manifestReason);
    const entries = parseEntries(declaredEntries);
    if (!entries) reasons.add(entriesReason);
    if (manifest && verification.ok && entries) {
      try {
        const rebuilt = buildIndexSnapshotManifest({
          corpusVersion: manifest.corpusVersion,
          createdAt: manifest.createdAt,
          schemaVersion: manifest.schemaVersion,
          officialVerifiedClaim: manifest.officialVerifiedClaim,
          entries,
        });
        if (!manifestsEqual(rebuilt, manifest)) reasons.add(mismatchReason);
      } catch (error) {
        if (
          error instanceof IndexSnapshotError &&
          error.code === 'OFFICIAL_VERIFIED_CLAIM_REFUSED'
        ) {
          reasons.add('official_verified_claim_refused');
        } else {
          reasons.add(mismatchReason);
        }
      }
    }
    return { manifest, entries, snapshotReasons: verification.reasons };
  };

  const current = parseSide(declaredCurrent, 'current');
  const target = parseSide(declaredTarget, 'target');
  currentSnapshotReasons = current.snapshotReasons;
  targetSnapshotReasons = target.snapshotReasons;

  // 4. Corpus/schema agreement and official-verified claims.
  if (current.manifest && corpusPolicyValid) {
    if (current.manifest.corpusVersion !== expectedCorpusVersion) {
      reasons.add('corpus_mismatch');
    }
  }
  if (
    current.manifest && target.manifest &&
    typeof current.manifest.corpusVersion === 'string' &&
    typeof target.manifest.corpusVersion === 'string' &&
    current.manifest.corpusVersion !== target.manifest.corpusVersion
  ) {
    reasons.add('corpus_mismatch');
  }
  if (
    current.manifest && schemaPolicyValid &&
    Number.isInteger(current.manifest.schemaVersion) &&
    current.manifest.schemaVersion !== currentSchemaVersion
  ) {
    reasons.add('schema_mismatch');
  }
  if (
    current.manifest?.officialVerifiedClaim === true ||
    target.manifest?.officialVerifiedClaim === true
  ) {
    reasons.add('official_verified_claim_refused');
  }

  // 5. Composed rollback decision for the target (dry-run decision
  //    only; its rollbackPerformed is always false).
  if (
    target.manifest && corpusPolicyValid && schemaPolicyValid &&
    nowValid && maxAgeValid
  ) {
    const decision = decideIndexSnapshotRollback({
      target: target.manifest,
      expectedCorpusVersion: expectedCorpusVersion as string,
      currentSchemaVersion: currentSchemaVersion as number,
      currentCreatedAt:
        typeof current.manifest?.createdAt === 'string'
          ? current.manifest.createdAt
          : undefined,
      now: now as string,
      maxAgeMs: maxAgeMs as number,
    });
    rollbackDecision = decision.decision;
    rollbackReasons = decision.reasons;
    if (!decision.allowed) reasons.add('rollback_refused');
  }

  // 6. Entry-level policy: quarantine, Level A, indexed state,
  //    duplicate/conflicting hashes, quarantined promotion.
  const indexByHash = (
    entries: IndexSnapshotEntryInput[] | null,
  ): Map<string, IndexSnapshotEntryInput> => {
    const byHash = new Map<string, IndexSnapshotEntryInput>();
    if (!entries) return byHash;
    for (const entry of entries) {
      const existing = byHash.get(entry.contentHash);
      if (existing) {
        const identical =
          existing.level === entry.level &&
          existing.chunkCount === entry.chunkCount &&
          existing.indexed === entry.indexed &&
          (existing.quarantine ?? false) === (entry.quarantine ?? false) &&
          (existing.privacyHoldout ?? false) === (entry.privacyHoldout ?? false);
        reasons.add(identical ? 'duplicate_entry_hash' : 'hash_conflict');
      } else {
        byHash.set(entry.contentHash, entry);
      }
    }
    return byHash;
  };
  const currentByHash = indexByHash(current.entries);
  const targetByHash = indexByHash(target.entries);

  for (const entry of target.entries ?? []) {
    if (entry.level === 'D') reasons.add('target_level_d_present');
    else if (isQuarantined(entry)) reasons.add('target_quarantined_present');
    else if (!entry.indexed) reasons.add('target_entry_not_indexed');
    if (entry.level === 'A' && LEVEL_A_COUNT === 0) {
      reasons.add('level_a_present_while_level_a_zero');
    }
  }
  for (const entry of current.entries ?? []) {
    if (!isQuarantined(entry) && !entry.indexed) {
      reasons.add('current_entry_not_indexed');
    }
    if (entry.level === 'A' && LEVEL_A_COUNT === 0) {
      reasons.add('level_a_present_while_level_a_zero');
    }
  }
  for (const [hash, targetEntry] of targetByHash) {
    const currentEntry = currentByHash.get(hash);
    if (!currentEntry) continue;
    if (isQuarantined(currentEntry) && !isQuarantined(targetEntry)) {
      reasons.add('quarantined_promotion_refused');
    } else if (currentEntry.chunkCount !== targetEntry.chunkCount) {
      // One content hash, two chunkings: identity is ambiguous.
      reasons.add('hash_conflict');
    }
  }

  // 7. Diff only when nothing has refused: no partial plan is ever
  //    presented as authorised. The batch bound is checked last so
  //    its refusal can still show the counts that exceeded it.
  if (reasons.size > 0 || !current.entries || !target.entries) {
    return finish();
  }

  const result: IndexSnapshotRestoreCounts = {
    currentRecords: current.entries.length,
    currentChunks: current.entries.reduce((sum, e) => sum + e.chunkCount, 0),
    targetRecords: target.entries.length,
    targetChunks: target.entries.reduce((sum, e) => sum + e.chunkCount, 0),
    addRecords: 0,
    addChunks: 0,
    removeRecords: 0,
    removeChunks: 0,
    keepRecords: 0,
    keepChunks: 0,
    levelChangeRecords: 0,
    levelChangeChunks: 0,
    quarantinedAbsentRecords: 0,
    operations: 0,
    addByLevel: emptyLevelCounts(),
    removeByLevel: emptyLevelCounts(),
    keepByLevel: emptyLevelCounts(),
    levelChangeByTargetLevel: emptyLevelCounts(),
  };

  for (const [hash, targetEntry] of targetByHash) {
    const currentEntry = currentByHash.get(hash);
    if (!currentEntry) {
      result.addRecords += 1;
      result.addChunks += targetEntry.chunkCount;
      result.addByLevel[targetEntry.level] += 1;
    } else if (currentEntry.level !== targetEntry.level) {
      result.levelChangeRecords += 1;
      result.levelChangeChunks += targetEntry.chunkCount;
      result.levelChangeByTargetLevel[targetEntry.level] += 1;
    } else {
      result.keepRecords += 1;
      result.keepChunks += targetEntry.chunkCount;
      result.keepByLevel[targetEntry.level] += 1;
    }
  }
  for (const [hash, currentEntry] of currentByHash) {
    if (targetByHash.has(hash)) continue;
    if (!currentEntry.indexed) {
      // Quarantined and absent from the index: nothing to remove.
      result.quarantinedAbsentRecords += 1;
    } else {
      result.removeRecords += 1;
      result.removeChunks += currentEntry.chunkCount;
      result.removeByLevel[currentEntry.level] += 1;
    }
  }
  result.operations =
    result.addRecords + result.removeRecords + result.levelChangeRecords;
  counts = result;

  const batchCount =
    result.operations === 0
      ? 0
      : Math.ceil(result.operations / (batchSize as number));
  const withinBound = batchCount <= (maxBatches as number);
  batch = {
    batchSize: batchSize as number,
    maxBatches: maxBatches as number,
    batchCount,
    withinBound,
  };
  if (!withinBound) reasons.add('batch_bound_exceeded');

  return finish();
}

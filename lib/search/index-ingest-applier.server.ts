import { createHash } from 'node:crypto';
import { LEVEL_A_COUNT } from '../judgment-search-contract';
import {
  computeIngestionIdempotencyKey,
  type IndexIngestionPlan,
  type PlannedIndexTombstone,
  type PlannedIndexUpsert,
} from './index-ingestion.server';

/**
 * Index-ingestion plan applier (server-only, injected writer only).
 *
 * Applies a dry-run plan from index-ingestion.server.ts through an
 * injected IndexIngestWriter interface. There is NO live index, NO
 * network, NO pilot-corpus integration and NO bulk ingestion here:
 * which writer (decided target OpenSearch, pilot SQLite FTS5; neither
 * connected) ever sits behind the interface, and whether ingestion
 * may run at all, remain owner decisions behind Gate 0 (source
 * legality / privacy register + counsel review, still open). The
 * real Level A count remains 0.
 *
 * Contract:
 * - Bounded batches: batchSize defaults to DEFAULT_APPLY_BATCH_SIZE
 *   and may never exceed MAX_APPLY_BATCH_SIZE; an out-of-range size
 *   is rejected with a typed error before any write, never silently
 *   clamped. A plan with more than MAX_PLAN_OPERATIONS operations is
 *   rejected outright, and the applier accumulates only counts plus
 *   one batch at a time (bounded memory).
 * - Whole-plan validation before the first write (fail closed, zero
 *   writes on any defect): Level D upserts, an officialVerifiedBadge
 *   claim while LEVEL_A_COUNT is 0 (or for a non-Level-A chunk),
 *   idempotency keys that do not recompute from
 *   (judgmentId, chunkId, textHash), duplicate chunkIds across
 *   upserts/tombstones, duplicate idempotency keys and malformed
 *   entries all refuse the whole apply. The applier never sets an
 *   official badge itself; it only passes through a badge the
 *   planner lawfully set.
 * - Tombstones are applied before upserts (evict excluded chunks
 *   first); plan order is otherwise preserved. Rejected and noop
 *   plan entries are informational and are never written.
 * - Idempotent re-apply: operation idempotency keys are the
 *   planner's stable keys and each batch carries a deterministic
 *   batchIdempotencyKey, so a writer that deduplicates by key has
 *   no duplicate effect on re-apply and reports 'already_applied'.
 *   An optional injected ledger additionally lets the applier skip
 *   already-recorded operations without calling the writer at all.
 *   (Ledger recording happens after the writer ack, so a crash in
 *   between replays the batch — writer-side key deduplication is
 *   still required; the two layers are complementary.)
 * - Checkpoint/resume: every non-complete result carries an opaque
 *   integrity-checked checkpoint token naming the plan fingerprint,
 *   batch size and next batch index. Resuming validates the token
 *   against the supplied plan and batch size and starts exactly at
 *   the next uncommitted batch — completed batches are never
 *   re-applied. maxBatches bounds one invocation the same way.
 * - Partial failure: a writer throw, a malformed acknowledgement or
 *   a ledger failure stops the apply immediately (no silent skip,
 *   no later batch attempted) and returns status 'partial_failure'
 *   with the checkpoint still at the failed batch, i.e. the last
 *   committed batch is the one before it. Writer error text is
 *   never echoed (it may contain ids); only a reason code is
 *   reported. Reports carry counts only — never chunk/judgment ids
 *   or text hashes.
 * - Dry-run mode validates and counts exactly as a real apply would
 *   batch, but performs zero writer and zero ledger calls.
 */

export const MAX_APPLY_BATCH_SIZE = 100;
export const DEFAULT_APPLY_BATCH_SIZE = 50;
export const MAX_PLAN_OPERATIONS = 10_000;

export type IndexWriterOperation =
  | {
      kind: 'upsert';
      chunkId: string;
      judgmentId: string;
      level: PlannedIndexUpsert['level'];
      officialVerifiedBadge: boolean;
      idempotencyKey: string;
      textHash: string;
      updatedAt: string;
    }
  | {
      kind: 'tombstone';
      chunkId: string;
      reason: PlannedIndexTombstone['reason'];
      idempotencyKey: string;
    };

export interface IndexWriterBatch {
  batchIndex: number;
  totalBatches: number;
  /** Deterministic over (plan fingerprint, batch index, op keys sent). */
  batchIdempotencyKey: string;
  operations: readonly IndexWriterOperation[];
}

export interface IndexBatchAck {
  /**
   * 'applied' when the batch took effect now; 'already_applied' when
   * every operation key was already present (idempotent re-apply).
   */
  status: 'applied' | 'already_applied';
}

/**
 * The only target an apply can write to. Implementations MUST
 * deduplicate by operation idempotencyKey (and may also use
 * batchIdempotencyKey) so replaying a batch has no duplicate effect.
 */
export interface IndexIngestWriter {
  applyBatch(batch: IndexWriterBatch): Promise<IndexBatchAck>;
}

/** Optional applier-side record of applied operation keys. */
export interface IndexApplyLedger {
  has(idempotencyKey: string): Promise<boolean>;
  record(idempotencyKeys: readonly string[]): Promise<void>;
}

export interface IndexApplyOptions {
  batchSize?: number;
  /** Bound this invocation to at most this many batches. */
  maxBatches?: number;
  /** Resume token from a previous partial/incomplete result. */
  checkpoint?: string;
  /** Validate and count only; zero writer/ledger calls. */
  dryRun?: boolean;
  ledger?: IndexApplyLedger;
}

export type IndexApplyStatus =
  | 'completed'
  | 'dry_run'
  | 'incomplete'
  | 'partial_failure';

export interface IndexApplyResult {
  status: IndexApplyStatus;
  dryRun: boolean;
  planFingerprint: string;
  batchSize: number;
  totalOperations: number;
  totalBatches: number;
  /** Batches committed by this invocation. */
  batchesCommitted: number;
  upsertsApplied: number;
  tombstonesApplied: number;
  /** Operations skipped because their key was already applied. */
  operationsSkippedIdempotent: number;
  /** First batch not yet committed; equals totalBatches when complete. */
  nextBatchIndex: number;
  /** Resume token, or null when the apply is complete/dry-run. */
  checkpoint: string | null;
  failure?: {
    batchIndex: number;
    reason: 'writer_failed' | 'writer_ack_invalid' | 'ledger_failed';
  };
}

export interface IndexApplyCheckpoint {
  planFingerprint: string;
  batchSize: number;
  nextBatchIndex: number;
  totalBatches: number;
}

export class IndexApplyError extends Error {
  readonly code:
    | 'INVALID_PLAN'
    | 'PLAN_TOO_LARGE'
    | 'INVALID_BATCH_SIZE'
    | 'INVALID_MAX_BATCHES'
    | 'INVALID_CHECKPOINT'
    | 'CHECKPOINT_PLAN_MISMATCH'
    | 'CHECKPOINT_BATCH_SIZE_MISMATCH';

  constructor(code: IndexApplyError['code'], message: string) {
    super(message);
    this.name = 'IndexApplyError';
    this.code = code;
  }
}

const ID_MAX_LENGTH = 128;
const HASH_MAX_LENGTH = 256;
const KEY_PATTERN = /^[0-9a-f]{64}$/;
const TOMBSTONE_REASONS = ['level_d', 'quarantined', 'privacy_holdout'];
const REJECT_REASONS = [...TOMBSTONE_REASONS, 'stale_update', 'invalid_record'];

function isBoundedId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= ID_MAX_LENGTH
  );
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function invalidPlan(): IndexApplyError {
  // One generic message: never echo plan fields (ids, hashes) back.
  return new IndexApplyError(
    'INVALID_PLAN',
    'Index ingestion plan failed validation; refusing to apply any of it.',
  );
}

/**
 * Validate the whole plan and flatten it to writer operations
 * (tombstones first). Throws before any write on any defect.
 */
function validatePlan(plan: IndexIngestionPlan): IndexWriterOperation[] {
  if (!plan || typeof plan !== 'object') throw invalidPlan();
  // Snapshot plan declarations and lists exactly once. A plan that
  // does not declare dryRun:true is not a planner plan; truthy
  // strings ('true'/'false') and a live declaration refuse whole.
  const declaredDryRun = plan.dryRun;
  const declaredUpserts = plan.upserts;
  const declaredTombstones = plan.tombstones;
  const declaredRejected = plan.rejected;
  const declaredNoops = plan.noops;
  if (
    declaredDryRun !== true ||
    !Array.isArray(declaredUpserts) ||
    !Array.isArray(declaredTombstones) ||
    !Array.isArray(declaredRejected) ||
    !Array.isArray(declaredNoops)
  ) {
    throw invalidPlan();
  }
  const total = declaredUpserts.length + declaredTombstones.length;
  if (total > MAX_PLAN_OPERATIONS) {
    throw new IndexApplyError(
      'PLAN_TOO_LARGE',
      `Index ingestion plan exceeds ${MAX_PLAN_OPERATIONS} operations; refusing to apply.`,
    );
  }

  const seenChunkIds = new Set<string>();
  const seenKeys = new Set<string>();
  const operations: IndexWriterOperation[] = [];

  for (const declared of declaredTombstones) {
    // Snapshot fields once: validation and the emitted operation
    // must judge the same values (flipping getters).
    const tombstone =
      declared && typeof declared === 'object'
        ? {
            chunkId: declared.chunkId,
            reason: declared.reason,
            idempotencyKey: declared.idempotencyKey,
          }
        : declared;
    if (
      !tombstone ||
      typeof tombstone !== 'object' ||
      !isBoundedId(tombstone.chunkId) ||
      !TOMBSTONE_REASONS.includes(tombstone.reason) ||
      typeof tombstone.idempotencyKey !== 'string' ||
      !KEY_PATTERN.test(tombstone.idempotencyKey) ||
      seenChunkIds.has(tombstone.chunkId) ||
      seenKeys.has(tombstone.idempotencyKey)
    ) {
      throw invalidPlan();
    }
    seenChunkIds.add(tombstone.chunkId);
    seenKeys.add(tombstone.idempotencyKey);
    operations.push({
      kind: 'tombstone',
      chunkId: tombstone.chunkId,
      reason: tombstone.reason,
      idempotencyKey: tombstone.idempotencyKey,
    });
  }

  for (const declared of declaredUpserts) {
    const upsert =
      declared && typeof declared === 'object'
        ? {
            chunkId: declared.chunkId,
            judgmentId: declared.judgmentId,
            level: declared.level,
            officialVerifiedBadge: declared.officialVerifiedBadge,
            idempotencyKey: declared.idempotencyKey,
            textHash: declared.textHash,
            updatedAt: declared.updatedAt,
          }
        : declared;
    if (
      !upsert ||
      typeof upsert !== 'object' ||
      !isBoundedId(upsert.chunkId) ||
      !isBoundedId(upsert.judgmentId) ||
      // Level D (and anything unknown) is never applied.
      !['A', 'B', 'C'].includes(upsert.level) ||
      typeof upsert.officialVerifiedBadge !== 'boolean' ||
      // Fail closed on any official-badge claim that cannot be lawful:
      // only Level A, and only once the real Level A count is > 0.
      (upsert.officialVerifiedBadge &&
        (upsert.level !== 'A' || LEVEL_A_COUNT === 0)) ||
      typeof upsert.textHash !== 'string' ||
      upsert.textHash.trim().length === 0 ||
      upsert.textHash.length > HASH_MAX_LENGTH ||
      typeof upsert.updatedAt !== 'string' ||
      upsert.updatedAt.length > 64 ||
      !Number.isFinite(Date.parse(upsert.updatedAt)) ||
      typeof upsert.idempotencyKey !== 'string' ||
      // The key must recompute from the entry's own fields, so a
      // tampered or mismatched key can never reach the writer.
      upsert.idempotencyKey !== computeIngestionIdempotencyKey(upsert) ||
      seenChunkIds.has(upsert.chunkId) ||
      seenKeys.has(upsert.idempotencyKey)
    ) {
      throw invalidPlan();
    }
    seenChunkIds.add(upsert.chunkId);
    seenKeys.add(upsert.idempotencyKey);
    operations.push({
      kind: 'upsert',
      chunkId: upsert.chunkId,
      judgmentId: upsert.judgmentId,
      level: upsert.level,
      officialVerifiedBadge: upsert.officialVerifiedBadge,
      idempotencyKey: upsert.idempotencyKey,
      textHash: upsert.textHash,
      updatedAt: upsert.updatedAt,
    });
  }

  // Rejected/noop entries are never written, but a malformed or
  // overlapping declaration means the plan is not a planner plan:
  // refuse whole rather than apply the writable subset of a bogus
  // batch (no partial apply).
  for (const declared of declaredRejected) {
    const rejected =
      declared && typeof declared === 'object'
        ? { chunkId: declared.chunkId, reason: declared.reason }
        : declared;
    if (
      !rejected ||
      typeof rejected !== 'object' ||
      !(rejected.chunkId === null || isBoundedId(rejected.chunkId)) ||
      !REJECT_REASONS.includes(rejected.reason) ||
      (rejected.chunkId !== null && seenChunkIds.has(rejected.chunkId))
    ) {
      throw invalidPlan();
    }
    if (rejected.chunkId !== null) seenChunkIds.add(rejected.chunkId);
  }
  for (const noop of declaredNoops) {
    if (!isBoundedId(noop) || seenChunkIds.has(noop)) throw invalidPlan();
    seenChunkIds.add(noop);
  }

  return operations;
}

/**
 * Plain-copy snapshot of a plan, reading every known field exactly
 * once. Coordinators that validate a plan and then apply it in
 * stages (preflight, then per-batch) must pass this snapshot to
 * every stage, so a flipping getter cannot validate one plan and
 * apply another. Malformed shapes pass through for validatePlan to
 * refuse with its typed error.
 */
export function snapshotIndexIngestionPlan(
  plan: IndexIngestionPlan,
): IndexIngestionPlan {
  if (!plan || typeof plan !== 'object') return plan;
  const copyEntry = <T extends object>(entry: T, keys: readonly string[]): T => {
    if (!entry || typeof entry !== 'object') return entry;
    const copy: Record<string, unknown> = {};
    for (const key of keys) copy[key] = (entry as Record<string, unknown>)[key];
    return copy as T;
  };
  const upserts = plan.upserts;
  const tombstones = plan.tombstones;
  const rejected = plan.rejected;
  const noops = plan.noops;
  return {
    dryRun: plan.dryRun,
    upserts: Array.isArray(upserts)
      ? upserts.map((u) =>
          copyEntry(u, [
            'chunkId', 'judgmentId', 'level', 'officialVerifiedBadge',
            'idempotencyKey', 'textHash', 'updatedAt',
          ]),
        )
      : upserts,
    tombstones: Array.isArray(tombstones)
      ? tombstones.map((t) => copyEntry(t, ['chunkId', 'reason', 'idempotencyKey']))
      : tombstones,
    rejected: Array.isArray(rejected)
      ? rejected.map((r) => copyEntry(r, ['chunkId', 'reason']))
      : rejected,
    noops: Array.isArray(noops) ? [...noops] : noops,
  } as IndexIngestionPlan;
}

function planFingerprint(operations: readonly IndexWriterOperation[]): string {
  return sha256Hex(
    JSON.stringify(
      operations.map((op) => [op.kind, op.chunkId, op.idempotencyKey]),
    ),
  );
}

function encodeCheckpoint(checkpoint: IndexApplyCheckpoint): string {
  const payload = Buffer.from(
    JSON.stringify({ v: 1, ...checkpoint }),
    'utf8',
  ).toString('base64url');
  // Integrity checksum (not a secret): detects corruption/tampering.
  return `${payload}.${sha256Hex(payload).slice(0, 32)}`;
}

/** Decode and integrity-check a checkpoint token. Throws typed error. */
export function decodeIndexApplyCheckpoint(
  token: string,
): IndexApplyCheckpoint {
  const invalid = () =>
    new IndexApplyError(
      'INVALID_CHECKPOINT',
      'Index apply checkpoint is malformed or corrupted; refusing to resume.',
    );
  if (typeof token !== 'string' || token.length > 1024) throw invalid();
  const [payload, checksum, ...rest] = token.split('.');
  if (!payload || !checksum || rest.length > 0) throw invalid();
  if (sha256Hex(payload).slice(0, 32) !== checksum) throw invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  const candidate = parsed as Partial<IndexApplyCheckpoint> & { v?: unknown };
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    Array.isArray(candidate) ||
    // No extra declarations (e.g. a forged live flag) in a token.
    Object.keys(candidate).some(
      (key) =>
        !['v', 'planFingerprint', 'batchSize', 'nextBatchIndex', 'totalBatches'].includes(key),
    ) ||
    candidate.v !== 1 ||
    typeof candidate.planFingerprint !== 'string' ||
    !KEY_PATTERN.test(candidate.planFingerprint) ||
    !Number.isInteger(candidate.batchSize) ||
    (candidate.batchSize as number) < 1 ||
    (candidate.batchSize as number) > MAX_APPLY_BATCH_SIZE ||
    !Number.isInteger(candidate.nextBatchIndex) ||
    (candidate.nextBatchIndex as number) < 0 ||
    !Number.isInteger(candidate.totalBatches) ||
    (candidate.totalBatches as number) < 0 ||
    (candidate.totalBatches as number) > MAX_PLAN_OPERATIONS ||
    (candidate.nextBatchIndex as number) >
      (candidate.totalBatches as number)
  ) {
    throw invalid();
  }
  return {
    planFingerprint: candidate.planFingerprint,
    batchSize: candidate.batchSize as number,
    nextBatchIndex: candidate.nextBatchIndex as number,
    totalBatches: candidate.totalBatches as number,
  };
}

function resolveBatchSize(
  requested: number | undefined,
  checkpoint: IndexApplyCheckpoint | null,
): number {
  if (requested !== undefined) {
    if (
      !Number.isInteger(requested) ||
      requested < 1 ||
      requested > MAX_APPLY_BATCH_SIZE
    ) {
      throw new IndexApplyError(
        'INVALID_BATCH_SIZE',
        `batchSize must be an integer between 1 and ${MAX_APPLY_BATCH_SIZE}.`,
      );
    }
    if (checkpoint && requested !== checkpoint.batchSize) {
      throw new IndexApplyError(
        'CHECKPOINT_BATCH_SIZE_MISMATCH',
        'batchSize differs from the checkpoint batch size; refusing to resume.',
      );
    }
    return requested;
  }
  return checkpoint?.batchSize ?? DEFAULT_APPLY_BATCH_SIZE;
}

/**
 * Apply (or dry-run) a validated plan through the injected writer in
 * bounded batches. See the module contract above. Validation and
 * checkpoint defects throw IndexApplyError before any write; writer
 * or ledger failures return a 'partial_failure' result whose
 * checkpoint resumes at the failed batch.
 */
export async function applyIndexIngestionPlan(
  plan: IndexIngestionPlan,
  writer: IndexIngestWriter,
  options: IndexApplyOptions = {},
): Promise<IndexApplyResult> {
  // Snapshot options exactly once (flipping getters). A truthy-string
  // dryRun ('false' included) must never silently become a real
  // apply, and an empty/non-string checkpoint must never silently
  // restart from batch zero.
  const declaredOptions = options ?? {};
  const declaredDryRun = declaredOptions.dryRun;
  const declaredBatchSize = declaredOptions.batchSize;
  const declaredMaxBatches = declaredOptions.maxBatches;
  const declaredCheckpoint = declaredOptions.checkpoint;
  const declaredLedger = declaredOptions.ledger;
  if (declaredDryRun !== undefined && typeof declaredDryRun !== 'boolean') {
    throw invalidPlan();
  }
  if (
    declaredCheckpoint !== undefined &&
    (typeof declaredCheckpoint !== 'string' || declaredCheckpoint.length === 0)
  ) {
    throw new IndexApplyError(
      'INVALID_CHECKPOINT',
      'Index apply checkpoint is malformed or corrupted; refusing to resume.',
    );
  }
  const operations = validatePlan(plan);
  const fingerprint = planFingerprint(operations);

  const checkpoint = declaredCheckpoint
    ? decodeIndexApplyCheckpoint(declaredCheckpoint)
    : null;
  if (checkpoint && checkpoint.planFingerprint !== fingerprint) {
    throw new IndexApplyError(
      'CHECKPOINT_PLAN_MISMATCH',
      'Checkpoint belongs to a different plan; refusing to resume.',
    );
  }
  const batchSize = resolveBatchSize(declaredBatchSize, checkpoint);
  if (
    declaredMaxBatches !== undefined &&
    (!Number.isInteger(declaredMaxBatches) ||
      declaredMaxBatches < 1 ||
      declaredMaxBatches > MAX_PLAN_OPERATIONS)
  ) {
    throw new IndexApplyError(
      'INVALID_MAX_BATCHES',
      'maxBatches must be a positive integer.',
    );
  }

  const totalBatches = Math.ceil(operations.length / batchSize);
  const startBatch = checkpoint?.nextBatchIndex ?? 0;
  if (checkpoint && checkpoint.totalBatches !== totalBatches) {
    throw new IndexApplyError(
      'CHECKPOINT_PLAN_MISMATCH',
      'Checkpoint batch count does not match this plan; refusing to resume.',
    );
  }

  const base = {
    dryRun: declaredDryRun === true,
    planFingerprint: fingerprint,
    batchSize,
    totalOperations: operations.length,
    totalBatches,
  };

  if (base.dryRun) {
    return {
      ...base,
      status: 'dry_run',
      batchesCommitted: 0,
      upsertsApplied: 0,
      tombstonesApplied: 0,
      operationsSkippedIdempotent: 0,
      nextBatchIndex: startBatch,
      checkpoint: null,
    };
  }

  // Validate writer/ledger shape before the first batch and capture
  // their methods once, so a malformed seam fails before any write
  // instead of mid-apply, and a flipping getter cannot swap them.
  const applyBatch =
    writer && typeof writer === 'object' ? writer.applyBatch : undefined;
  if (typeof applyBatch !== 'function') throw invalidPlan();
  const ledgerHas =
    declaredLedger && typeof declaredLedger === 'object'
      ? declaredLedger.has
      : undefined;
  const ledgerRecord =
    declaredLedger && typeof declaredLedger === 'object'
      ? declaredLedger.record
      : undefined;
  if (
    declaredLedger !== undefined &&
    (typeof ledgerHas !== 'function' || typeof ledgerRecord !== 'function')
  ) {
    throw invalidPlan();
  }

  let batchesCommitted = 0;
  let upsertsApplied = 0;
  let tombstonesApplied = 0;
  let operationsSkippedIdempotent = 0;
  const endBatch = Math.min(
    totalBatches,
    startBatch + (declaredMaxBatches ?? totalBatches),
  );

  const checkpointAt = (nextBatchIndex: number): string =>
    encodeCheckpoint({
      planFingerprint: fingerprint,
      batchSize,
      nextBatchIndex,
      totalBatches,
    });

  for (let batchIndex = startBatch; batchIndex < endBatch; batchIndex += 1) {
    const batchOperations = operations.slice(
      batchIndex * batchSize,
      (batchIndex + 1) * batchSize,
    );

    // Ledger layer: skip operations already recorded as applied.
    let toSend = batchOperations;
    if (declaredLedger) {
      toSend = [];
      for (const operation of batchOperations) {
        let recorded: boolean;
        try {
          recorded = await ledgerHas!.call(declaredLedger, operation.idempotencyKey);
        } catch {
          return {
            ...base,
            status: 'partial_failure',
            batchesCommitted,
            upsertsApplied,
            tombstonesApplied,
            operationsSkippedIdempotent,
            nextBatchIndex: batchIndex,
            checkpoint: checkpointAt(batchIndex),
            failure: { batchIndex, reason: 'ledger_failed' },
          };
        }
        if (typeof recorded !== 'boolean') {
          // A truthy-string 'false' must not skip an unapplied op.
          return {
            ...base,
            status: 'partial_failure',
            batchesCommitted,
            upsertsApplied,
            tombstonesApplied,
            operationsSkippedIdempotent,
            nextBatchIndex: batchIndex,
            checkpoint: checkpointAt(batchIndex),
            failure: { batchIndex, reason: 'ledger_failed' },
          };
        }
        if (recorded) {
          operationsSkippedIdempotent += 1;
        } else {
          toSend.push(operation);
        }
      }
    }

    if (toSend.length > 0) {
      let ack: IndexBatchAck;
      try {
        ack = await applyBatch.call(writer, {
          batchIndex,
          totalBatches,
          batchIdempotencyKey: sha256Hex(
            JSON.stringify([
              fingerprint,
              batchIndex,
              toSend.map((op) => op.idempotencyKey),
            ]),
          ),
          // Copies: writer mutation can never corrupt the plan.
          operations: toSend.map((op) => ({ ...op })),
        });
      } catch {
        return {
          ...base,
          status: 'partial_failure',
          batchesCommitted,
          upsertsApplied,
          tombstonesApplied,
          operationsSkippedIdempotent,
          nextBatchIndex: batchIndex,
          checkpoint: checkpointAt(batchIndex),
          failure: { batchIndex, reason: 'writer_failed' },
        };
      }
      const ackStatus =
        ack && typeof ack === 'object' ? ack.status : undefined;
      if (ackStatus !== 'applied' && ackStatus !== 'already_applied') {
        // Unconfirmed commit: checkpoint must not advance.
        return {
          ...base,
          status: 'partial_failure',
          batchesCommitted,
          upsertsApplied,
          tombstonesApplied,
          operationsSkippedIdempotent,
          nextBatchIndex: batchIndex,
          checkpoint: checkpointAt(batchIndex),
          failure: { batchIndex, reason: 'writer_ack_invalid' },
        };
      }
      if (ackStatus === 'already_applied') {
        operationsSkippedIdempotent += toSend.length;
      } else {
        for (const operation of toSend) {
          if (operation.kind === 'upsert') upsertsApplied += 1;
          else tombstonesApplied += 1;
        }
      }
      if (declaredLedger) {
        try {
          await ledgerRecord!.call(
            declaredLedger,
            toSend.map((op) => op.idempotencyKey),
          );
        } catch {
          // Writer applied but the ledger did not confirm; replaying
          // this batch is safe only via writer key deduplication, so
          // the checkpoint stays at this batch.
          return {
            ...base,
            status: 'partial_failure',
            batchesCommitted,
            upsertsApplied,
            tombstonesApplied,
            operationsSkippedIdempotent,
            nextBatchIndex: batchIndex,
            checkpoint: checkpointAt(batchIndex),
            failure: { batchIndex, reason: 'ledger_failed' },
          };
        }
      }
    }

    batchesCommitted += 1;
  }

  const nextBatchIndex = endBatch;
  const complete = nextBatchIndex >= totalBatches;
  return {
    ...base,
    status: complete ? 'completed' : 'incomplete',
    batchesCommitted,
    upsertsApplied,
    tombstonesApplied,
    operationsSkippedIdempotent,
    nextBatchIndex,
    checkpoint: complete ? null : checkpointAt(nextBatchIndex),
  };
}

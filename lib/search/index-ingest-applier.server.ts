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
  if (!Array.isArray(plan.upserts) || !Array.isArray(plan.tombstones)) {
    throw invalidPlan();
  }
  const total = plan.upserts.length + plan.tombstones.length;
  if (total > MAX_PLAN_OPERATIONS) {
    throw new IndexApplyError(
      'PLAN_TOO_LARGE',
      `Index ingestion plan exceeds ${MAX_PLAN_OPERATIONS} operations; refusing to apply.`,
    );
  }

  const seenChunkIds = new Set<string>();
  const seenKeys = new Set<string>();
  const operations: IndexWriterOperation[] = [];

  for (const tombstone of plan.tombstones) {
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

  for (const upsert of plan.upserts) {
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

  return operations;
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
  const operations = validatePlan(plan);
  const fingerprint = planFingerprint(operations);

  const checkpoint = options.checkpoint
    ? decodeIndexApplyCheckpoint(options.checkpoint)
    : null;
  if (checkpoint && checkpoint.planFingerprint !== fingerprint) {
    throw new IndexApplyError(
      'CHECKPOINT_PLAN_MISMATCH',
      'Checkpoint belongs to a different plan; refusing to resume.',
    );
  }
  const batchSize = resolveBatchSize(options.batchSize, checkpoint);
  if (
    options.maxBatches !== undefined &&
    (!Number.isInteger(options.maxBatches) || options.maxBatches < 1)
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
    dryRun: options.dryRun === true,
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

  let batchesCommitted = 0;
  let upsertsApplied = 0;
  let tombstonesApplied = 0;
  let operationsSkippedIdempotent = 0;
  const endBatch = Math.min(
    totalBatches,
    startBatch + (options.maxBatches ?? totalBatches),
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
    if (options.ledger) {
      toSend = [];
      for (const operation of batchOperations) {
        let recorded: boolean;
        try {
          recorded = await options.ledger.has(operation.idempotencyKey);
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
        ack = await writer.applyBatch({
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
      if (
        !ack ||
        typeof ack !== 'object' ||
        (ack.status !== 'applied' && ack.status !== 'already_applied')
      ) {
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
      if (ack.status === 'already_applied') {
        operationsSkippedIdempotent += toSend.length;
      } else {
        for (const operation of toSend) {
          if (operation.kind === 'upsert') upsertsApplied += 1;
          else tombstonesApplied += 1;
        }
      }
      if (options.ledger) {
        try {
          await options.ledger.record(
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

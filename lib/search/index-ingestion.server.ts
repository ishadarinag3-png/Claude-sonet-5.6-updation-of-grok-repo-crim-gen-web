import { createHash } from 'node:crypto';
import {
  LEVEL_A_COUNT,
  type AuthenticationLevel,
} from '../judgment-search-contract';
import {
  alertOnSearchFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';

/**
 * Dry-run search index ingestion planner (server-only, pure functions).
 *
 * Given synthetic judgment chunk records and the manifest of what an
 * index currently holds, this computes a deterministic ingestion plan
 * — upserts, tombstones, rejections, no-ops — WITHOUT writing to any
 * index, contacting any network, or ingesting any corpus. Applying a
 * plan to a live backend (decided target OpenSearch, pilot SQLite
 * FTS5; neither connected — see search-index-adapter.ts) is a separate
 * owner decision. Gate 0 (source legality / privacy register +
 * counsel review) remains open, the real Level A count remains 0, and
 * the judgment pilot remains unintegrated: nothing here authorises
 * ingestion, commercial use, or any coverage claim.
 *
 * Fail-closed contract (mirrors the search adapter + privacy oracle):
 * - Level D, quarantined and privacy-holdout chunks are NEVER planned
 *   as upserts. If the manifest already holds the chunk, the plan
 *   tombstones it (eviction); otherwise it is rejected. Exclusion
 *   wins over staleness — a stale quarantine notice still evicts.
 * - Rejected/tombstone entries carry a chunkId and a reason code
 *   only: no text, no textHash, no other input field is echoed, so a
 *   plan/report cannot become the leak (privacy-leak-oracle.server.ts).
 * - Only Level A may carry an official-verified badge, and while
 *   LEVEL_A_COUNT is 0 no planned upsert carries one — even a record
 *   claiming Level A (same rule as the search adapter).
 * - The idempotent upsert key is SHA-256 over
 *   (judgmentId, chunkId, textHash) with unambiguous field framing,
 *   so re-planning an unchanged chunk is a no-op and the manifest
 *   diff is minimal.
 * - A record older than its manifest entry is rejected as stale;
 *   equal-or-newer may upsert. Manifest chunks absent from the batch
 *   are left alone — a batch is not a full snapshot, so absence is
 *   never an implicit deletion.
 * - Duplicate chunkIds in one batch (or in the manifest) fail the
 *   whole plan closed with a typed error: no partial plan is ever
 *   produced from an ambiguous batch, and the error echoes no ids.
 * - Output ordering is deterministic (chunkId ascending per list),
 *   independent of input order. Inputs are never mutated.
 */

export interface IndexIngestionChunkRecord {
  judgmentId: string;
  chunkId: string;
  level: AuthenticationLevel;
  /** Quarantined chunks are never upserted (tombstone/reject). */
  quarantine: boolean;
  /** Privacy-holdout chunks are never upserted (tombstone/reject). */
  privacyHoldout: boolean;
  /** Hash of the chunk text; the text itself never enters the planner. */
  textHash: string;
  /** ISO timestamp of the chunk record's last update. */
  updatedAt: string;
}

/** What the index is believed to hold for one chunk, from a prior plan. */
export interface IndexManifestEntry {
  judgmentId: string;
  chunkId: string;
  level: Exclude<AuthenticationLevel, 'D'>;
  idempotencyKey: string;
  updatedAt: string;
}

export type IndexIngestionExclusionReason =
  | 'level_d'
  | 'quarantined'
  | 'privacy_holdout';

export type IndexIngestionRejectReason =
  | IndexIngestionExclusionReason
  | 'stale_update'
  | 'invalid_record';

export interface PlannedIndexUpsert {
  chunkId: string;
  judgmentId: string;
  level: Exclude<AuthenticationLevel, 'D'>;
  /** True only for Level A once LEVEL_A_COUNT > 0. Always false today. */
  officialVerifiedBadge: boolean;
  idempotencyKey: string;
  textHash: string;
  updatedAt: string;
}

export interface PlannedIndexTombstone {
  chunkId: string;
  reason: IndexIngestionExclusionReason;
  /** Manifest key being evicted, so an applier can verify its target. */
  idempotencyKey: string;
}

export interface RejectedIndexRecord {
  /** Null when the record carried no usable chunkId. */
  chunkId: string | null;
  reason: IndexIngestionRejectReason;
}

export interface IndexIngestionPlan {
  /** Always true: this planner never writes to an index. */
  dryRun: true;
  upserts: PlannedIndexUpsert[];
  tombstones: PlannedIndexTombstone[];
  rejected: RejectedIndexRecord[];
  /** ChunkIds already indexed unchanged; the minimal-diff evidence. */
  noops: string[];
}

export class IndexIngestionError extends Error {
  readonly code: 'DUPLICATE_CHUNK_ID' | 'DUPLICATE_MANIFEST_CHUNK_ID' | 'INVALID_MANIFEST';

  constructor(code: IndexIngestionError['code'], message: string) {
    super(message);
    this.name = 'IndexIngestionError';
    this.code = code;
  }
}

const ID_MAX_LENGTH = 128;
const HASH_MAX_LENGTH = 256;

function isBoundedId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= ID_MAX_LENGTH
  );
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Idempotent upsert key: SHA-256 of (judgmentId, chunkId, textHash).
 * JSON array framing keeps field boundaries unambiguous, so
 * ("ab", "c", h) and ("a", "bc", h) can never collide.
 */
export function computeIngestionIdempotencyKey(record: {
  judgmentId: string;
  chunkId: string;
  textHash: string;
}): string {
  return createHash('sha256')
    .update(JSON.stringify([record.judgmentId, record.chunkId, record.textHash]), 'utf8')
    .digest('hex');
}

function exclusionReason(
  record: IndexIngestionChunkRecord,
): IndexIngestionExclusionReason | null {
  // Privacy holdout outranks quarantine outranks level, so the reason
  // code names the strongest bar when several apply.
  if (record.privacyHoldout) return 'privacy_holdout';
  if (record.quarantine) return 'quarantined';
  if (record.level === 'D') return 'level_d';
  return null;
}

function isValidRecord(record: IndexIngestionChunkRecord): boolean {
  if (!record || typeof record !== 'object') return false;
  if (!isBoundedId(record.judgmentId) || !isBoundedId(record.chunkId)) return false;
  if (!['A', 'B', 'C', 'D'].includes(record.level)) return false;
  if (typeof record.quarantine !== 'boolean') return false;
  if (typeof record.privacyHoldout !== 'boolean') return false;
  if (
    typeof record.textHash !== 'string' ||
    record.textHash.trim().length === 0 ||
    record.textHash.length > HASH_MAX_LENGTH
  ) {
    return false;
  }
  return parseTimestamp(record.updatedAt) !== null;
}

function assertValidManifest(
  manifest: readonly IndexManifestEntry[],
): Map<string, IndexManifestEntry> {
  const byChunkId = new Map<string, IndexManifestEntry>();
  for (const entry of manifest) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      !isBoundedId(entry.judgmentId) ||
      !isBoundedId(entry.chunkId) ||
      !['A', 'B', 'C'].includes(entry.level) ||
      typeof entry.idempotencyKey !== 'string' ||
      entry.idempotencyKey.length === 0 ||
      parseTimestamp(entry.updatedAt) === null
    ) {
      // A manifest we cannot trust cannot be diffed safely; fail
      // closed without echoing any manifest field.
      throw new IndexIngestionError(
        'INVALID_MANIFEST',
        'Index manifest entry is malformed; refusing to plan against it.',
      );
    }
    if (byChunkId.has(entry.chunkId)) {
      throw new IndexIngestionError(
        'DUPLICATE_MANIFEST_CHUNK_ID',
        'Index manifest contains a duplicate chunkId; refusing to plan.',
      );
    }
    byChunkId.set(entry.chunkId, entry);
  }
  return byChunkId;
}

function byChunkIdAsc<T extends { chunkId: string | null }>(a: T, b: T): number {
  const left = a.chunkId ?? '';
  const right = b.chunkId ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Plan (never apply) ingestion of one batch against the current
 * manifest. Pure: no I/O, no clock, no input mutation.
 */
export function planIndexIngestion(
  records: readonly IndexIngestionChunkRecord[],
  manifest: readonly IndexManifestEntry[] = [],
): IndexIngestionPlan {
  const manifestByChunkId = assertValidManifest(manifest);

  // Duplicate chunkIds make the batch ambiguous (which copy wins?),
  // so the whole plan fails closed before anything is planned.
  const seenChunkIds = new Set<string>();
  for (const record of records) {
    const chunkId = record?.chunkId;
    if (typeof chunkId !== 'string' || chunkId.length === 0) continue;
    if (seenChunkIds.has(chunkId)) {
      throw new IndexIngestionError(
        'DUPLICATE_CHUNK_ID',
        'Ingestion batch contains a duplicate chunkId; refusing to plan.',
      );
    }
    seenChunkIds.add(chunkId);
  }

  const upserts: PlannedIndexUpsert[] = [];
  const tombstones: PlannedIndexTombstone[] = [];
  const rejected: RejectedIndexRecord[] = [];
  const noops: string[] = [];

  for (const record of records) {
    if (!isValidRecord(record)) {
      rejected.push({
        chunkId: isBoundedId(record?.chunkId) ? record.chunkId : null,
        reason: 'invalid_record',
      });
      continue;
    }

    const existing = manifestByChunkId.get(record.chunkId);

    const exclusion = exclusionReason(record);
    if (exclusion) {
      if (existing) {
        tombstones.push({
          chunkId: record.chunkId,
          reason: exclusion,
          idempotencyKey: existing.idempotencyKey,
        });
      } else {
        rejected.push({ chunkId: record.chunkId, reason: exclusion });
      }
      continue;
    }

    if (
      existing &&
      (parseTimestamp(record.updatedAt) ?? 0) <
        (parseTimestamp(existing.updatedAt) ?? 0)
    ) {
      rejected.push({ chunkId: record.chunkId, reason: 'stale_update' });
      continue;
    }

    const idempotencyKey = computeIngestionIdempotencyKey(record);
    if (
      existing &&
      existing.idempotencyKey === idempotencyKey &&
      existing.level === record.level
    ) {
      noops.push(record.chunkId);
      continue;
    }

    upserts.push({
      chunkId: record.chunkId,
      judgmentId: record.judgmentId,
      // Exclusion above guarantees level is not 'D' here.
      level: record.level as Exclude<AuthenticationLevel, 'D'>,
      officialVerifiedBadge: record.level === 'A' && LEVEL_A_COUNT > 0,
      idempotencyKey,
      textHash: record.textHash,
      updatedAt: record.updatedAt,
    });
  }

  upserts.sort(byChunkIdAsc);
  tombstones.sort(byChunkIdAsc);
  rejected.sort(byChunkIdAsc);
  noops.sort();

  return { dryRun: true, upserts, tombstones, rejected, noops };
}

/**
 * Alerting seam for planner hard failures. planIndexIngestion itself
 * stays pure (no I/O); callers that run it as an operational step use
 * this wrapper so a typed hard failure (duplicate chunkId, malformed
 * or duplicate manifest) raises one reason-coded, provider-OFF
 * search_index_failure alert — batch/manifest counts and the error
 * code only, never chunk/judgment ids or text hashes — and then
 * rethrows unchanged, so no partial plan is ever produced. A valid
 * plan is returned exactly as planned and raises no alert.
 */
export async function planIndexIngestionWithAlerting(
  records: readonly IndexIngestionChunkRecord[],
  manifest: readonly IndexManifestEntry[] = [],
  options?: { alertDispatcher?: AlertDispatcher }
): Promise<IndexIngestionPlan> {
  try {
    return planIndexIngestion(records, manifest);
  } catch (error) {
    if (error instanceof IndexIngestionError) {
      await alertOnSearchFailure(
        {
          operation: 'ingestion-plan',
          reason: 'ingestion_plan_failed',
          error,
          counts: { batchSize: records.length, manifestSize: manifest.length },
        },
        options?.alertDispatcher
      );
    }
    throw error;
  }
}

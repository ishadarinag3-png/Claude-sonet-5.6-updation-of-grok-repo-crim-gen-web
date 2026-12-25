import {
  dispatchOpsAlert,
  type AlertDispatcher,
  type AlertInput,
  type AlertSeverity,
} from '../ops-alerting.server';
import type { IndexIngestionPlan } from './index-ingestion.server';
import {
  applyIndexIngestionPlan,
  IndexApplyError,
  type IndexApplyOptions,
  type IndexApplyResult,
  type IndexIngestWriter,
} from './index-ingest-applier.server';

/**
 * Ops-alerting seam for the index-ingestion plan applier (server-only).
 *
 * The applier (index-ingest-applier.server.ts) has no route/job call
 * site yet — no live index, no network, Gate 0 (source legality /
 * privacy register + counsel review) still open, Level A still 0 — so
 * this wrapper is the integration point for the future apply job:
 * callers run the applier through here instead of directly, and must
 * not raise their own search/generic alert for the same outcome.
 *
 * Contract:
 * - Exactly one ops alert per failed invocation, and only then:
 *   a 'partial_failure' result (writer throw, malformed writer ack or
 *   ledger failure; checkpoint retained at the failed batch) or a
 *   validation rejection (IndexApplyError thrown before any write).
 *   'completed', 'dry_run' and 'incomplete' (maxBatches bound reached,
 *   resumable) results emit none. A dry-run *attempt* that fails
 *   validation still alerts: the refusal is an integrity signal even
 *   in preflight, mirroring planIndexIngestionWithAlerting where the
 *   planner is always dry-run. An unexpected non-IndexApplyError throw
 *   is rethrown unalerted, exactly as the planner wrapper does.
 * - Severity is mapped, never caller-chosen: every partial failure is
 *   critical (the index and the plan may now diverge), INVALID_PLAN
 *   is critical (Level D / official-badge / tampered-key integrity
 *   refusal), and the remaining pre-write caller/config rejections
 *   (oversized plan, batch-size/max-batches/checkpoint defects) are
 *   warning — zero writes happened and the apply failed closed.
 * - Counts and allowlisted labels only. The payload carries the
 *   operation label, outcome, reason code and numeric counts — never
 *   chunk/judgment ids, text hashes, the plan fingerprint, the
 *   checkpoint token, writer/ledger error text or PII. The operation
 *   label itself is allowlist-shaped; anything else falls back to
 *   'index-apply' rather than being echoed. Unknown runtime reason
 *   codes bucket as 'unclassified'.
 * - Alerting is fail-open, applying stays fail-closed: a throwing
 *   sink, dispatcher, tracker or clock never masks or alters the
 *   apply result or the validation error, which propagate byte-for-
 *   byte as the bare applier produced them. A failed delivery does
 *   not start the cooldown, so the next identical failure retries.
 * - Repeated identical failures (same operation + outcome + reason)
 *   dedupe inside a cooldown window via a bounded tracker here, on
 *   top of the dispatcher's own cooldown; a different reason is a
 *   different failure and is never suppressed by an earlier alert.
 *   The reservation is taken before dispatch, so concurrent identical
 *   failures still produce exactly one alert.
 * - Provider stays OFF: the default dispatcher is the provider-OFF
 *   local structured-log dispatcher (fail-closed no-send under
 *   CLPA_ALERT_LOG=off); naming a provider in the environment can
 *   never enable external sending. Payments/external AI stay OFF and
 *   rules stay undeployed regardless of alerting configuration.
 */

export const INDEX_APPLY_ALERT_COOLDOWN_MS = 5 * 60_000;
export const INDEX_APPLY_ALERT_TRACKER_MAX_ENTRIES = 100;

const MAX_COOLDOWN_MS = 24 * 60 * 60_000;
const DEFAULT_OPERATION = 'index-apply';
const OPERATION_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

type IndexApplyFailureReason =
  | 'writer_failed'
  | 'writer_ack_invalid'
  | 'ledger_failed'
  | 'unclassified';

const FAILURE_REASONS: readonly IndexApplyFailureReason[] = [
  'writer_failed',
  'writer_ack_invalid',
  'ledger_failed',
];

const VALIDATION_SEVERITY: Record<IndexApplyError['code'], AlertSeverity> = {
  // Integrity refusal: Level D upsert, unlawful official-badge claim,
  // tampered idempotency key, duplicate ids, malformed entries.
  INVALID_PLAN: 'critical',
  // Pre-write caller/config defects: zero writes, failed closed.
  PLAN_TOO_LARGE: 'warning',
  INVALID_BATCH_SIZE: 'warning',
  INVALID_MAX_BATCHES: 'warning',
  INVALID_CHECKPOINT: 'warning',
  CHECKPOINT_PLAN_MISMATCH: 'warning',
  CHECKPOINT_BATCH_SIZE_MISMATCH: 'warning',
};

function sanitizeOperation(raw: string | undefined): string {
  if (typeof raw !== 'string') return DEFAULT_OPERATION;
  const cleaned = raw.trim().toLowerCase();
  return OPERATION_PATTERN.test(cleaned) ? cleaned : DEFAULT_OPERATION;
}

/** Counts only: finite, non-negative integers; anything else is 0. */
function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function validNow(now: Date | undefined): Date | undefined {
  return now instanceof Date && Number.isFinite(now.getTime())
    ? now
    : undefined;
}

/**
 * Pure builder for a partial-failure alert. Returns null for every
 * non-failure status (completed / dry_run / incomplete), so a caller
 * can never alert on success through this seam.
 */
export function buildIndexApplyPartialFailureAlert(
  result: IndexApplyResult,
  options?: { operation?: string; now?: Date },
): AlertInput | null {
  if (!result || result.status !== 'partial_failure') return null;
  const operation = sanitizeOperation(options?.operation);
  const rawReason = result.failure?.reason;
  const reason: IndexApplyFailureReason =
    rawReason !== undefined &&
    (FAILURE_REASONS as readonly string[]).includes(rawReason)
      ? rawReason
      : 'unclassified';
  const totalOperations = safeCount(result.totalOperations);
  const totalBatches = safeCount(result.totalBatches);
  const batchesCommitted = safeCount(result.batchesCommitted);
  const upsertsApplied = safeCount(result.upsertsApplied);
  const tombstonesApplied = safeCount(result.tombstonesApplied);
  const operationsSkippedIdempotent = safeCount(
    result.operationsSkippedIdempotent,
  );
  const nextBatchIndex = safeCount(result.nextBatchIndex);
  const failedBatchIndex = safeCount(
    result.failure?.batchIndex ?? result.nextBatchIndex,
  );
  const now = validNow(options?.now);
  return {
    signal: 'search_index_failure',
    severity: 'critical',
    message:
      `Index apply partial failure (${reason}) during ${operation}: ` +
      `${batchesCommitted}/${totalBatches} batches committed, ` +
      `${upsertsApplied} upserts and ${tombstonesApplied} tombstones applied; ` +
      'checkpoint retained at the failed batch, failing closed.',
    dedupeKey: `index-apply:${operation}:partial_failure:${reason}`,
    context: {
      operation,
      outcome: 'partial_failure',
      reason,
      totalOperations,
      totalBatches,
      batchesCommitted,
      upsertsApplied,
      tombstonesApplied,
      operationsSkippedIdempotent,
      failedBatchIndex,
      nextBatchIndex,
    },
    ...(now ? { now } : {}),
  };
}

/**
 * Pure builder for a validation-rejection alert. Only a typed
 * IndexApplyError builds an alert; its message is never echoed (it
 * is generic by construction, and stays out regardless), only the
 * allowlisted code and optional plan counts.
 */
export function buildIndexApplyValidationAlert(
  error: unknown,
  options?: {
    operation?: string;
    now?: Date;
    upsertCount?: number;
    tombstoneCount?: number;
    dryRun?: boolean;
  },
): AlertInput | null {
  if (!(error instanceof IndexApplyError)) return null;
  const operation = sanitizeOperation(options?.operation);
  const reason = error.code;
  const now = validNow(options?.now);
  return {
    signal: 'search_index_failure',
    severity: VALIDATION_SEVERITY[reason],
    message:
      `Index apply validation rejected (${reason}) during ${operation}; ` +
      'zero writes, failing closed.',
    dedupeKey: `index-apply:${operation}:validation:${reason.toLowerCase()}`,
    context: {
      operation,
      outcome: 'validation_rejected',
      reason,
      ...(options?.upsertCount !== undefined
        ? { upsertCount: safeCount(options.upsertCount) }
        : {}),
      ...(options?.tombstoneCount !== undefined
        ? { tombstoneCount: safeCount(options.tombstoneCount) }
        : {}),
      ...(options?.dryRun !== undefined
        ? { requestedDryRun: options.dryRun === true }
        : {}),
    },
    ...(now ? { now } : {}),
  };
}

// --- Bounded dedup/cooldown tracker ---

export interface IndexApplyAlertReservation {
  readonly key: string;
  readonly reservedAtMs: number;
}

export interface IndexApplyAlertTracker {
  /**
   * Reserve the alert slot for `key` at `nowMs`. Returns a reservation
   * when the caller may dispatch, or null when an identical failure is
   * still inside its cooldown window. Reserving before dispatch is
   * what makes concurrent identical failures alert exactly once.
   */
  begin(key: string, nowMs: number): IndexApplyAlertReservation | null;
  /**
   * Release a reservation after a failed delivery so the next
   * identical failure retries. Rolling back a stale reservation never
   * clears a newer one.
   */
  rollback(reservation: IndexApplyAlertReservation): void;
  size(): number;
}

export function createIndexApplyAlertTracker(options?: {
  cooldownMs?: number;
  maxEntries?: number;
}): IndexApplyAlertTracker {
  const cooldownMs =
    options?.cooldownMs !== undefined &&
    Number.isFinite(options.cooldownMs) &&
    options.cooldownMs >= 0
      ? Math.min(Math.floor(options.cooldownMs), MAX_COOLDOWN_MS)
      : INDEX_APPLY_ALERT_COOLDOWN_MS;
  const maxEntries =
    options?.maxEntries !== undefined &&
    Number.isFinite(options.maxEntries) &&
    options.maxEntries >= 1
      ? Math.min(
          Math.floor(options.maxEntries),
          INDEX_APPLY_ALERT_TRACKER_MAX_ENTRIES,
        )
      : INDEX_APPLY_ALERT_TRACKER_MAX_ENTRIES;
  const tracked = new Map<
    string,
    { reservedAtMs: number; reservation: IndexApplyAlertReservation }
  >();

  return {
    begin(key: string, nowMs: number): IndexApplyAlertReservation | null {
      if (typeof key !== 'string' || key.length === 0 || !Number.isFinite(nowMs)) {
        // Fail-open for alerting: a malformed key/clock must not
        // suppress an alert. Untracked, so rollback is a no-op.
        return { key: typeof key === 'string' ? key : '', reservedAtMs: nowMs };
      }
      // Prune expired entries so the bound reflects live cooldowns.
      for (const [trackedKey, entry] of tracked) {
        if (nowMs - entry.reservedAtMs >= cooldownMs) {
          tracked.delete(trackedKey);
        }
      }
      if (tracked.has(key)) return null;
      const reservation: IndexApplyAlertReservation = {
        key,
        reservedAtMs: nowMs,
      };
      tracked.set(key, { reservedAtMs: nowMs, reservation });
      // Bounded memory: evict oldest first, never the new reservation
      // (it is the newest entry and maxEntries is at least 1).
      while (tracked.size > maxEntries) {
        const oldest = tracked.keys().next().value;
        if (oldest === undefined) break;
        tracked.delete(oldest);
      }
      return reservation;
    },
    rollback(reservation: IndexApplyAlertReservation): void {
      if (!reservation || typeof reservation.key !== 'string') return;
      if (tracked.get(reservation.key)?.reservation === reservation) {
        tracked.delete(reservation.key);
      }
    },
    size(): number {
      return tracked.size;
    },
  };
}

let defaultTracker: IndexApplyAlertTracker | null = null;

/** Process-wide default tracker (shared cooldown across call sites). */
function getDefaultIndexApplyAlertTracker(): IndexApplyAlertTracker {
  if (!defaultTracker) {
    defaultTracker = createIndexApplyAlertTracker();
  }
  return defaultTracker;
}

/** Test isolation only: drops the cached default tracker's cooldown. */
export function resetDefaultIndexApplyAlertTrackerForTests(): void {
  defaultTracker = null;
}

// --- Wrapper ---

export interface IndexApplyAlertingOptions {
  /** Coarse call-site label, e.g. 'nightly-apply'. Allowlist-shaped. */
  operation?: string;
  /** Injectable for tests; defaults to the provider-OFF local dispatcher. */
  alertDispatcher?: AlertDispatcher;
  /** Injectable for tests; defaults to the process-wide bounded tracker. */
  tracker?: IndexApplyAlertTracker;
  /** Injectable clock for tests; a broken clock falls back to wall time. */
  now?: () => Date;
}

function safeNow(options?: IndexApplyAlertingOptions): Date {
  try {
    return validNow(options?.now?.()) ?? new Date();
  } catch {
    return new Date();
  }
}

/** Plan array length without ever reading (or echoing) an entry. */
function safePlanArrayLength(
  plan: IndexIngestionPlan,
  field: 'upserts' | 'tombstones',
): number | undefined {
  try {
    const value = plan?.[field];
    return Array.isArray(value) ? value.length : undefined;
  } catch {
    // A hostile plan getter must not mask the original rejection.
    return undefined;
  }
}

/**
 * Build and dispatch one alert, fail-open throughout: any alerting
 * failure (builder, tracker, dispatcher, sink, clock) is swallowed
 * here so the apply outcome the caller sees is exactly the bare
 * applier's. A failed delivery rolls the reservation back, mirroring
 * the dispatcher's own cooldown semantics.
 */
async function emitIndexApplyAlertSafely(
  buildAlert: (now: Date) => AlertInput | null,
  options?: IndexApplyAlertingOptions,
): Promise<void> {
  let tracker: IndexApplyAlertTracker | undefined;
  let reservation: IndexApplyAlertReservation | null = null;
  try {
    const now = safeNow(options);
    const alert = buildAlert(now);
    if (!alert) return;
    tracker = options?.tracker ?? getDefaultIndexApplyAlertTracker();
    try {
      reservation = tracker.begin(alert.dedupeKey ?? '', now.getTime());
    } catch {
      // A broken tracker must not suppress the alert.
      reservation = null;
      tracker = undefined;
    }
    if (tracker && !reservation) return; // identical failure cooling down
    const dispatchResult = await dispatchOpsAlert(
      alert,
      options?.alertDispatcher,
    );
    if (
      reservation &&
      tracker &&
      (dispatchResult === null || dispatchResult.status === 'sink_failed')
    ) {
      try {
        tracker.rollback(reservation);
      } catch {
        // Rollback failure only extends a cooldown; never mask apply.
      }
    }
  } catch {
    if (reservation && tracker) {
      try {
        tracker.rollback(reservation);
      } catch {
        // As above: alerting failure changes nothing for the caller.
      }
    }
  }
}

/**
 * Run the applier with ops alerting on partial failure / validation
 * rejection. Semantics are the bare applier's exactly: the same
 * result object on success, partial failure or incompletion, and the
 * same IndexApplyError rethrown on validation rejection, whether or
 * not alerting succeeds.
 */
export async function applyIndexIngestionPlanWithAlerting(
  plan: IndexIngestionPlan,
  writer: IndexIngestWriter,
  applyOptions: IndexApplyOptions = {},
  alertingOptions?: IndexApplyAlertingOptions,
): Promise<IndexApplyResult> {
  const options = applyOptions ?? {};
  let result: IndexApplyResult;
  try {
    result = await applyIndexIngestionPlan(plan, writer, options);
  } catch (error) {
    if (error instanceof IndexApplyError) {
      await emitIndexApplyAlertSafely(
        (now) =>
          buildIndexApplyValidationAlert(error, {
            operation: alertingOptions?.operation,
            now,
            upsertCount: safePlanArrayLength(plan, 'upserts'),
            tombstoneCount: safePlanArrayLength(plan, 'tombstones'),
            dryRun: options.dryRun === true,
          }),
        alertingOptions,
      );
    }
    throw error;
  }
  if (result.status === 'partial_failure') {
    await emitIndexApplyAlertSafely(
      (now) =>
        buildIndexApplyPartialFailureAlert(result, {
          operation: alertingOptions?.operation,
          now,
        }),
      alertingOptions,
    );
  }
  return result;
}

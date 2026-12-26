import { dispatchOpsAlert, type AlertDispatcher } from '../ops-alerting.server';
import type { IndexIngestionPlan } from './index-ingestion.server';
import {
  IndexApplyError,
  snapshotIndexIngestionPlan,
  type IndexApplyLedger,
  type IndexApplyResult,
  type IndexIngestWriter,
} from './index-ingest-applier.server';
import {
  createDurableIndexApplyLedger,
  IndexApplyLedgerError,
  type IndexApplyLedgerStore,
} from './index-apply-ledger.server';
import {
  applyIndexIngestionPlanWithAlerting,
  buildIndexApplyPartialFailureAlert,
  type IndexApplyAlertTracker,
} from './index-apply-alerting.server';

/**
 * Index apply orchestration (server-only, DRY-RUN / SIMULATED ONLY).
 *
 * Composes the three existing seams batch-by-batch so the writer ack
 * and the durable record commit in the right order, atomically:
 *   index-ingest-applier.server  — whole-plan validation + batching
 *   index-apply-ledger.server    — CAS record of keys + checkpoint
 *   index-apply-alerting.server  — counts-only ops alert on failure
 *
 * Why this exists alongside index-pipeline.server: the pipeline is
 * the coordinator (snapshot integrity, fresh/resume/complete
 * decision) and delegates its simulated-apply step here. Recording
 * keys per batch through the ledger's keys-only `forPlan` adapter
 * and persisting the checkpoint afterwards in a separate
 * recordBatch would leave, on a crash in between, keys recorded
 * with a stale checkpoint. Here each batch runs through the alerting
 * wrapper with a per-batch ledger adapter whose `record` is the
 * durable ledger's `recordBatch(keys, checkpointAfterBatch)` — one
 * compare-and-swap carrying both, issued only after the writer ack
 * (the applier's own ordering). Keys and checkpoint therefore commit
 * together or not at all; the ledger module's own guidance ("prefer
 * recordBatch so keys and checkpoint commit atomically together") is
 * what this helper implements. Snapshot integrity and the
 * fresh/resume/complete decision stay with the pipeline coordinator;
 * this is the lower-level apply loop beneath it.
 *
 * Indexing is OFF. There is NO live index, NO provider and NO network
 * here, and this helper cannot be switched into a live mode:
 * - `mode` must be exactly 'dry_run' or 'simulate'; anything else
 *   (including 'live') is refused before any store or writer is
 *   touched.
 * - 'dry_run' validates the plan (alerting preflight), reads the
 *   ledger summary and reports counts. ZERO writer calls, ZERO
 *   ledger writes.
 * - 'simulate' runs the batches, but only against an explicitly
 *   simulated, non-live writer AND an in-memory ledger store. A
 *   durable store is refused for simulation so simulated keys can
 *   never poison the real ledger (marking operations applied that
 *   never reached an index). Lifting any of this is a separate owner
 *   decision behind Gate 0 (source legality / privacy register +
 *   counsel review, still open; Level A still 0; pilot still
 *   unintegrated; payments and external AI still OFF).
 *
 * Fail-closed, counts only (no chunk/judgment ids, hashes, tokens or
 * error text are echoed in results or alerts):
 * - The checkpoint token and the ledger record must agree before the
 *   first writer call: a token ahead of the ledger record is not
 *   backed by it, a start behind the recorded checkpoint would
 *   regress it, and a batch-size/total mismatch refuses — all with
 *   zero writes.
 * - Writer throw / malformed ack: the batch is not recorded, the
 *   checkpoint (token and ledger) stays at the failed batch, one
 *   counts-only alert via the alerting wrapper, loop stops.
 * - Ledger failure after the writer ack: the atomic recordBatch
 *   wrote neither keys nor checkpoint, so the checkpoint does not
 *   advance; replaying the batch is safe only via writer-side
 *   idempotency-key deduplication (the applier contract), and the
 *   partial failure alerts counts-only exactly once.
 * - A batch whose operations are all already recorded makes no
 *   writer call; the orchestrator then advances the checkpoint with
 *   an empty-keys recordBatch. If that advance fails it is itself a
 *   partial failure (counts-only alert, token retained at that
 *   batch) — the advanced token is never handed out unconfirmed.
 */

export interface SimulatedIndexApplyWriter extends IndexIngestWriter {
  readonly kind: 'simulated';
  readonly live: false;
}

export type IndexApplyOrchestrationStatus =
  | 'refused'
  | 'dry_run'
  | 'simulated_completed'
  | 'simulated_incomplete'
  | 'partial_failure';

export type IndexApplyOrchestrationReason =
  | 'invalid_input'
  | 'live_mode_refused'
  | 'missing_ledger_store'
  | 'missing_simulated_writer'
  | 'writer_not_simulated'
  | 'ledger_store_not_simulation_safe'
  | 'plan_validation_failed'
  | 'ledger_unavailable'
  | 'checkpoint_ledger_mismatch'
  | 'checkpoint_not_backed_by_ledger'
  | 'checkpoint_behind_ledger';

export interface IndexApplyOrchestrationInput {
  /** Exactly 'dry_run' or 'simulate'; anything else is refused. */
  mode: 'dry_run' | 'simulate';
  plan: IndexIngestionPlan;
  batchSize?: number;
  /** Bound this invocation to at most this many batches. */
  maxBatches?: number;
  /** Resume token from a previous partial/incomplete result. */
  checkpointToken?: string | null;
  /** Coarse call-site label for alerts. Allowlist-shaped downstream. */
  operation?: string;
}

export interface IndexApplyOrchestrationDeps {
  writer?: SimulatedIndexApplyWriter;
  ledgerStore?: IndexApplyLedgerStore;
  alertDispatcher?: AlertDispatcher;
  alertTracker?: IndexApplyAlertTracker;
  now?: () => Date;
  env?: Record<string, string | undefined>;
}

export interface IndexApplyOrchestrationCounts {
  totalOperations: number;
  totalBatches: number;
  batchesCommitted: number;
  upsertsApplied: number;
  tombstonesApplied: number;
  operationsSkippedIdempotent: number;
  /** First batch not yet committed; equals totalBatches when complete. */
  nextBatchIndex: number;
  /** Keys recorded in the ledger for this plan after this run. */
  ledgerAppliedCount: number;
  /** Ledger-recorded checkpoint position, or null if none recorded. */
  ledgerCheckpointNextBatchIndex: number | null;
}

export interface IndexApplyOrchestrationResult {
  status: IndexApplyOrchestrationStatus;
  reasons: IndexApplyOrchestrationReason[];
  indexingEnabled: false;
  provider: 'off';
  liveIndexTouched: false;
  simulated: boolean;
  planFingerprint: string | null;
  counts: IndexApplyOrchestrationCounts;
  failure: {
    batchIndex: number;
    reason: 'writer_failed' | 'writer_ack_invalid' | 'ledger_failed';
  } | null;
  applyErrorCode: IndexApplyError['code'] | null;
  ledgerErrorCode: IndexApplyLedgerError['code'] | null;
  /** Resume token at nextBatchIndex, or null when complete/refused. */
  checkpointToken: string | null;
}

/** Preflight writer: dry-run never calls it; a call would be a bug. */
const NEVER_CALLED_WRITER: IndexIngestWriter = {
  async applyBatch() {
    throw new Error('dry-run preflight must never call the writer');
  },
};

function emptyCounts(): IndexApplyOrchestrationCounts {
  return {
    totalOperations: 0,
    totalBatches: 0,
    batchesCommitted: 0,
    upsertsApplied: 0,
    tombstonesApplied: 0,
    operationsSkippedIdempotent: 0,
    nextBatchIndex: 0,
    ledgerAppliedCount: 0,
    ledgerCheckpointNextBatchIndex: null,
  };
}

function refused(
  reasons: IndexApplyOrchestrationReason[],
  over: Partial<IndexApplyOrchestrationResult> = {},
): IndexApplyOrchestrationResult {
  return {
    status: 'refused',
    reasons,
    indexingEnabled: false,
    provider: 'off',
    liveIndexTouched: false,
    simulated: false,
    planFingerprint: null,
    counts: emptyCounts(),
    failure: null,
    applyErrorCode: null,
    ledgerErrorCode: null,
    checkpointToken: null,
    ...over,
  };
}

/**
 * Run one orchestrated apply step. See the module contract. Refusals
 * and partial failures are returned with allowlisted reason codes;
 * this function throws only on programmer error outside the modelled
 * failure space.
 */
export async function runIndexApplyOrchestration(
  input: IndexApplyOrchestrationInput,
  deps: IndexApplyOrchestrationDeps = {},
): Promise<IndexApplyOrchestrationResult> {
  // Snapshot input and deps exactly once: mode, plan, bounds, token
  // and the writer/store declarations judged at the gates must be
  // the ones used in every later stage (flipping getters).
  const declaredMode = input?.mode;
  const simulate = declaredMode === 'simulate';

  // 1. Mode gate first: live mode never reaches a store or writer.
  if (!input || (declaredMode !== 'dry_run' && declaredMode !== 'simulate')) {
    return refused(['live_mode_refused']);
  }
  const plan = snapshotIndexIngestionPlan(input.plan);
  const declaredBatchSize = input.batchSize;
  const declaredMaxBatches = input.maxBatches;
  const declaredCheckpointToken = input.checkpointToken;
  const declaredOperation = input.operation;
  if (
    (declaredOperation !== undefined && typeof declaredOperation !== 'string') ||
    (declaredCheckpointToken !== undefined &&
      declaredCheckpointToken !== null &&
      (typeof declaredCheckpointToken !== 'string' ||
        declaredCheckpointToken.length === 0))
  ) {
    return refused(['invalid_input'], { simulated: simulate });
  }
  const declaredWriter = deps?.writer;
  const declaredStore = deps?.ledgerStore;
  const alertDispatcher = deps?.alertDispatcher;
  const alertTracker = deps?.alertTracker;
  const now = deps?.now;
  const declaredEnv = deps?.env;
  const env =
    declaredEnv && typeof declaredEnv === 'object'
      ? { ...declaredEnv }
      : declaredEnv;

  // 2. Injected store/writer gates, on snapshotted declarations.
  const storeRead =
    declaredStore && typeof declaredStore === 'object'
      ? declaredStore.read
      : undefined;
  const storeCas =
    declaredStore && typeof declaredStore === 'object'
      ? declaredStore.compareAndSwap
      : undefined;
  if (
    !declaredStore ||
    typeof storeRead !== 'function' ||
    typeof storeCas !== 'function'
  ) {
    return refused(['missing_ledger_store'], { simulated: simulate });
  }
  const storeKind = declaredStore.kind;
  const storeDurable = declaredStore.durable;
  const store: IndexApplyLedgerStore = {
    kind: storeKind,
    durable: storeDurable,
    read: (key) => storeRead.call(declaredStore, key),
    compareAndSwap: (key, expectedVersion, next) =>
      storeCas.call(declaredStore, key, expectedVersion, next),
  };
  let writer: SimulatedIndexApplyWriter | undefined;
  if (simulate) {
    const applyBatch =
      declaredWriter && typeof declaredWriter === 'object'
        ? declaredWriter.applyBatch
        : undefined;
    if (!declaredWriter || typeof applyBatch !== 'function') {
      return refused(['missing_simulated_writer'], { simulated: true });
    }
    if (declaredWriter.kind !== 'simulated' || declaredWriter.live !== false) {
      return refused(['writer_not_simulated'], { simulated: true });
    }
    if (storeKind !== 'in-memory' || storeDurable !== false) {
      return refused(['ledger_store_not_simulation_safe'], {
        simulated: true,
      });
    }
    writer = {
      kind: 'simulated',
      live: false,
      applyBatch: (batch) => applyBatch.call(declaredWriter, batch),
    };
  }

  const alerting = {
    operation: declaredOperation ?? 'index-apply-orchestration',
    alertDispatcher,
    tracker: alertTracker,
    now,
  };

  // 3. Applier dry-run preflight through the alerting wrapper:
  //    whole-plan validation, checkpoint token vs plan, batch sizing
  //    — zero writer/ledger calls. Validation rejection alerts once
  //    inside the wrapper and is returned as a refusal here.
  let preflight: IndexApplyResult;
  try {
    preflight = await applyIndexIngestionPlanWithAlerting(
      plan,
      NEVER_CALLED_WRITER,
      {
        dryRun: true,
        batchSize: declaredBatchSize,
        maxBatches: declaredMaxBatches,
        checkpoint: declaredCheckpointToken ?? undefined,
      },
      alerting,
    );
  } catch (error) {
    if (error instanceof IndexApplyError) {
      return refused(['plan_validation_failed'], {
        simulated: simulate,
        applyErrorCode: error.code,
      });
    }
    throw error;
  }

  const planFingerprint = preflight.planFingerprint;
  const startBatch = preflight.nextBatchIndex;
  const counts: IndexApplyOrchestrationCounts = {
    ...emptyCounts(),
    totalOperations: preflight.totalOperations,
    totalBatches: preflight.totalBatches,
    nextBatchIndex: startBatch,
  };

  // 4. Ledger summary (read-only) + token/record agreement, all
  //    before any writer call.
  let ledger;
  let summary;
  try {
    ledger = createDurableIndexApplyLedger(store, { env });
    summary = await ledger.summary(planFingerprint);
  } catch (error) {
    return refused(['ledger_unavailable'], {
      simulated: simulate,
      planFingerprint,
      counts,
      ledgerErrorCode:
        error instanceof IndexApplyLedgerError ? error.code : null,
    });
  }
  counts.ledgerAppliedCount = summary.appliedCount;
  counts.ledgerCheckpointNextBatchIndex =
    summary.checkpoint?.nextBatchIndex ?? null;

  const recorded = summary.checkpoint;
  if (recorded) {
    if (
      recorded.batchSize !== preflight.batchSize ||
      recorded.totalBatches !== preflight.totalBatches
    ) {
      return refused(['checkpoint_ledger_mismatch'], {
        simulated: simulate,
        planFingerprint,
        counts,
      });
    }
    if (startBatch < recorded.nextBatchIndex) {
      return refused(['checkpoint_behind_ledger'], {
        simulated: simulate,
        planFingerprint,
        counts,
      });
    }
    if (startBatch > recorded.nextBatchIndex) {
      return refused(['checkpoint_not_backed_by_ledger'], {
        simulated: simulate,
        planFingerprint,
        counts,
      });
    }
  } else if (startBatch > 0) {
    // A caller-carried token alone never authorises skipping batches.
    return refused(['checkpoint_not_backed_by_ledger'], {
      simulated: simulate,
      planFingerprint,
      counts,
    });
  }

  const base: IndexApplyOrchestrationResult = {
    status: 'dry_run',
    reasons: [],
    indexingEnabled: false,
    provider: 'off',
    liveIndexTouched: false,
    simulated: simulate,
    planFingerprint,
    counts,
    failure: null,
    applyErrorCode: null,
    ledgerErrorCode: null,
    checkpointToken: null,
  };

  // 5. Pure dry-run stops here: nothing was written anywhere.
  if (!simulate) return base;
  if (startBatch >= preflight.totalBatches) {
    return { ...base, status: 'simulated_completed' };
  }

  // 6. Simulated apply, one batch at a time through the alerting
  //    wrapper. The per-batch ledger adapter turns the applier's
  //    post-ack record(keys) into recordBatch(keys, checkpointAfter)
  //    so keys + checkpoint commit in a single CAS.
  const endBatch = Math.min(
    preflight.totalBatches,
    startBatch + (declaredMaxBatches ?? preflight.totalBatches),
  );
  let currentToken: string | null = declaredCheckpointToken ?? null;

  for (let batchIndex = startBatch; batchIndex < endBatch; batchIndex += 1) {
    let recordedThisBatch = false;
    const batchLedger: IndexApplyLedger = {
      has: (idempotencyKey) =>
        ledger.hasApplied(planFingerprint, idempotencyKey),
      record: async (idempotencyKeys) => {
        const recordedBatch = await ledger.recordBatch({
          planFingerprint,
          idempotencyKeys,
          checkpoint: {
            batchSize: preflight.batchSize,
            nextBatchIndex: batchIndex + 1,
            totalBatches: preflight.totalBatches,
          },
        });
        recordedThisBatch = true;
        counts.ledgerAppliedCount = recordedBatch.appliedCount;
        counts.ledgerCheckpointNextBatchIndex =
          recordedBatch.checkpoint.nextBatchIndex;
      },
    };

    const batchResult = await applyIndexIngestionPlanWithAlerting(
      plan,
      writer as SimulatedIndexApplyWriter,
      {
        batchSize: preflight.batchSize,
        maxBatches: 1,
        checkpoint: currentToken ?? undefined,
        ledger: batchLedger,
      },
      alerting,
    );

    counts.batchesCommitted += batchResult.batchesCommitted;
    counts.upsertsApplied += batchResult.upsertsApplied;
    counts.tombstonesApplied += batchResult.tombstonesApplied;
    counts.operationsSkippedIdempotent +=
      batchResult.operationsSkippedIdempotent;

    if (batchResult.status === 'partial_failure') {
      // Alert already emitted counts-only inside the wrapper. The
      // checkpoint (token and ledger) stays at the failed batch:
      // writer/ack failure recorded nothing, and a ledger failure
      // committed neither keys nor checkpoint (single CAS).
      counts.nextBatchIndex = batchIndex;
      return {
        ...base,
        status: 'partial_failure',
        counts,
        failure: batchResult.failure ?? {
          batchIndex,
          reason: 'ledger_failed',
        },
        checkpointToken: batchResult.checkpoint,
      };
    }

    if (!recordedThisBatch) {
      // Every operation was already recorded, so the applier made no
      // writer call and no record call. Advance the checkpoint alone;
      // failure here must not hand out the advanced token.
      try {
        const advanced = await ledger.recordBatch({
          planFingerprint,
          idempotencyKeys: [],
          checkpoint: {
            batchSize: preflight.batchSize,
            nextBatchIndex: batchIndex + 1,
            totalBatches: preflight.totalBatches,
          },
        });
        counts.ledgerAppliedCount = advanced.appliedCount;
        counts.ledgerCheckpointNextBatchIndex =
          advanced.checkpoint.nextBatchIndex;
      } catch {
        try {
          const alert = buildIndexApplyPartialFailureAlert(
            {
              ...batchResult,
              status: 'partial_failure',
              batchesCommitted: counts.batchesCommitted,
              upsertsApplied: counts.upsertsApplied,
              tombstonesApplied: counts.tombstonesApplied,
              operationsSkippedIdempotent:
                counts.operationsSkippedIdempotent,
              nextBatchIndex: batchIndex,
              failure: { batchIndex, reason: 'ledger_failed' },
            },
            {
              operation: alerting.operation,
              now: now ? now() : undefined,
            },
          );
          if (alert) await dispatchOpsAlert(alert, alertDispatcher);
        } catch {
          // Alerting failure never masks the orchestration outcome.
        }
        counts.nextBatchIndex = batchIndex;
        return {
          ...base,
          status: 'partial_failure',
          counts,
          failure: { batchIndex, reason: 'ledger_failed' },
          checkpointToken: currentToken,
        };
      }
    }

    counts.nextBatchIndex = batchIndex + 1;
    currentToken = batchResult.checkpoint;
    if (batchResult.status === 'completed') break;
  }

  const complete = counts.nextBatchIndex >= preflight.totalBatches;
  return {
    ...base,
    status: complete ? 'simulated_completed' : 'simulated_incomplete',
    counts,
    checkpointToken: complete ? null : currentToken,
  };
}

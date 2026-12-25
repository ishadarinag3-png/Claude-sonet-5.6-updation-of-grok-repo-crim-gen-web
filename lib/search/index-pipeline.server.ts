import { dispatchOpsAlert, type AlertDispatcher } from '../ops-alerting.server';
import type { IndexIngestionPlan } from './index-ingestion.server';
import {
  decodeIndexApplyCheckpoint,
  IndexApplyError,
  type IndexApplyCheckpoint,
  type IndexApplyResult,
  type IndexIngestWriter,
} from './index-ingest-applier.server';
import {
  createDurableIndexApplyLedger,
  IndexApplyLedgerError,
  type DurableIndexApplyLedger,
  type IndexApplyLedgerStore,
  type IndexApplyLedgerSummary,
} from './index-apply-ledger.server';
import {
  INDEX_SNAPSHOT_SCHEMA_VERSION,
  verifyIndexSnapshotManifest,
  type IndexSnapshotManifest,
  type IndexSnapshotReason,
} from './index-snapshot.server';
import {
  applyIndexIngestionPlanWithAlerting,
  buildIndexApplyPartialFailureAlert,
  type IndexApplyAlertTracker,
} from './index-apply-alerting.server';

/**
 * Index pipeline coordinator (server-only, DRY-RUN ONLY).
 *
 * Composes the existing seams into one fail-closed pipeline step:
 *   index-snapshot.server        — source snapshot manifest integrity
 *   index-ingest-applier.server  — whole-plan validation + batching
 *   index-apply-ledger.server    — durable keys/checkpoint record
 *   index-apply-alerting.server  — counts-only ops alert on failure
 * It reuses their APIs and duplicates none of their logic: plan
 * validation, batching, checkpoint tokens, CAS ledger writes and
 * alert payloads all stay in their owning modules.
 *
 * Indexing is OFF. There is NO live index, NO provider and NO network
 * here, and this coordinator cannot be switched into a live mode:
 * - `mode` must be exactly 'dry_run'; anything else (including
 *   'live') is refused before any store or writer is touched.
 * - Pure dry-run (default) validates plan/snapshot consistency, runs
 *   the applier's dry-run preflight and reads the ledger summary to
 *   decide fresh/resume/complete. It performs ZERO writer calls and
 *   ZERO ledger writes.
 * - `simulateApply: true` additionally runs the batches, but only
 *   against an explicitly simulated, non-live writer AND an
 *   in-memory ledger store. A durable ledger store is refused for
 *   simulation so dry-run keys can never poison the real ledger
 *   (marking operations applied that never reached an index), and a
 *   writer that does not declare `kind: 'simulated', live: false`
 *   is refused, so no live backend can be wired in by accident.
 *   Lifting any of this is a separate owner decision behind Gate 0
 *   (source legality / privacy register + counsel review, still
 *   open; Level A still 0; pilot still unintegrated; payments and
 *   external AI still OFF).
 *
 * Fail-closed refusals (returned, never thrown, counts only — no
 * chunk/judgment ids, hashes, tokens or error text are echoed):
 * live mode, missing injected ledger store / simulated writer,
 * simulation-unsafe stores, snapshot integrity failure, foreign
 * corpus or unsupported schema, Level D / quarantined leakage in
 * the snapshot or a Level D upsert in the plan, an official-verified
 * claim, plan/snapshot count inconsistency, applier validation
 * rejection, ledger unavailability/corruption, and checkpoint
 * resume defects (token missing, token not backed by the ledger
 * record, token/ledger mismatch). The durable ledger record is the
 * source of truth for resume: a caller-carried token alone never
 * authorises skipping batches.
 *
 * Partial failure during simulation alerts exactly once through the
 * existing alerting seam (counts and reason code only); the
 * checkpoint is then persisted to the (in-memory) ledger so resume
 * is decided against the record, and a checkpoint-persist failure
 * is itself a partial failure with its own counts-only alert.
 */

export type IndexPipelineStatus =
  | 'dry_run'
  | 'simulated_completed'
  | 'simulated_incomplete'
  | 'partial_failure'
  | 'refused';

export type IndexPipelineRefusalReason =
  | 'live_mode_refused'
  | 'missing_ledger_store'
  | 'missing_simulated_writer'
  | 'writer_not_simulated'
  | 'ledger_store_not_simulation_safe'
  | 'snapshot_missing'
  | 'snapshot_invalid'
  | 'snapshot_mismatch'
  | 'level_d_leakage'
  | 'official_verified_claim_refused'
  | 'plan_invalid'
  | 'plan_snapshot_mismatch'
  | 'plan_validation_failed'
  | 'ledger_unavailable'
  | 'ledger_inconsistent'
  | 'checkpoint_invalid'
  | 'checkpoint_not_in_ledger'
  | 'checkpoint_ledger_mismatch'
  | 'resume_token_required'
  | 'checkpoint_persist_failed';

/**
 * The only writer simulation may talk to. The literal declarations
 * are the gate: a real backend adapter cannot satisfy them without
 * deliberately mislabelling itself, which is a reviewed-change act.
 */
export interface SimulatedIndexWriter extends IndexIngestWriter {
  readonly kind: 'simulated';
  readonly live: false;
}

export interface IndexPipelineInput {
  /** Must be exactly 'dry_run'. Anything else is refused. */
  mode: 'dry_run';
  plan: IndexIngestionPlan;
  /**
   * Counts-only manifest of the corpus snapshot the plan was planned
   * from. Every planned upsert chunk must be accounted for in its
   * per-level chunk counts; tombstones/noops must fit its totals.
   */
  sourceSnapshotManifest: IndexSnapshotManifest;
  /** Corpus the snapshot must belong to; a different one is foreign. */
  expectedCorpusVersion: string;
  /**
   * Run the batches against the simulated writer + in-memory ledger.
   * Default false: pure validation dry-run, zero writes anywhere.
   */
  simulateApply?: boolean;
  batchSize?: number;
  maxBatches?: number;
  /** Resume token from a previous partial/incomplete simulation. */
  checkpointToken?: string;
  /** Coarse call-site label for alerts (allowlist-shaped downstream). */
  operation?: string;
}

export interface IndexPipelineDeps {
  /** Required. Simulation additionally requires an in-memory store. */
  ledgerStore?: IndexApplyLedgerStore;
  /** Required only for simulateApply; must declare simulated/non-live. */
  writer?: SimulatedIndexWriter;
  alertDispatcher?: AlertDispatcher;
  alertTracker?: IndexApplyAlertTracker;
  now?: () => Date;
  env?: Record<string, string | undefined>;
}

export interface IndexPipelineResumeDecision {
  decision: 'fresh' | 'resume' | 'already_complete' | 'refuse';
  /** First batch not yet committed, per the ledger record. */
  nextBatchIndex: number;
  /** Keys already recorded for this plan in the ledger. */
  ledgerAppliedCount: number;
  reasons: IndexPipelineRefusalReason[];
}

export interface IndexPipelineResult {
  status: IndexPipelineStatus;
  /** Always true: this coordinator never runs a live apply. */
  dryRun: true;
  /** Always false while Gate 0 is open and no owner decision lifts it. */
  indexingEnabled: false;
  provider: 'off';
  liveIndexTouched: false;
  simulated: boolean;
  reasons: IndexPipelineRefusalReason[];
  /** Snapshot-module reason codes when the manifest failed integrity. */
  snapshotReasons: IndexSnapshotReason[];
  /** Applier/ledger typed error code when one caused the refusal. */
  applyErrorCode: string | null;
  planFingerprint: string | null;
  counts: {
    upserts: number;
    tombstones: number;
    rejected: number;
    noops: number;
    totalOperations: number;
    totalBatches: number;
    batchesCommitted: number;
    upsertsApplied: number;
    tombstonesApplied: number;
    operationsSkippedIdempotent: number;
    nextBatchIndex: number;
  };
  resumeDecision: IndexPipelineResumeDecision;
  /** Counts-only snapshot echo; null when the manifest was unusable. */
  snapshot: {
    corpusVersion: string;
    schemaVersion: number;
    totalRecords: number;
    totalChunks: number;
    searchableChunks: number;
  } | null;
  /** Resume token after a simulated partial/incomplete run, else null. */
  checkpointToken: string | null;
}

const SEARCHABLE_LEVELS = ['A', 'B', 'C'] as const;

function emptyCounts(): IndexPipelineResult['counts'] {
  return {
    upserts: 0,
    tombstones: 0,
    rejected: 0,
    noops: 0,
    totalOperations: 0,
    totalBatches: 0,
    batchesCommitted: 0,
    upsertsApplied: 0,
    tombstonesApplied: 0,
    operationsSkippedIdempotent: 0,
    nextBatchIndex: 0,
  };
}

function refused(
  reasons: IndexPipelineRefusalReason[],
  partial: Partial<IndexPipelineResult> = {},
): IndexPipelineResult {
  return {
    status: 'refused',
    dryRun: true,
    indexingEnabled: false,
    provider: 'off',
    liveIndexTouched: false,
    simulated: false,
    reasons,
    snapshotReasons: [],
    applyErrorCode: null,
    planFingerprint: null,
    counts: emptyCounts(),
    resumeDecision: {
      decision: 'refuse',
      nextBatchIndex: 0,
      ledgerAppliedCount: 0,
      reasons,
    },
    snapshot: null,
    checkpointToken: null,
    ...partial,
  };
}

/**
 * Decide fresh / resume / already-complete / refuse from the ledger
 * summary and the caller-carried token. Pure apart from token
 * decoding (the applier's integrity check). The ledger record wins:
 * a token with no matching record, or numbers that disagree with
 * the record, refuses rather than skipping batches on trust.
 */
export function decideIndexPipelineResume(input: {
  ledgerSummary: IndexApplyLedgerSummary;
  checkpointToken: string | null;
  planFingerprint: string;
  totalOperations: number;
  totalBatches: number;
  batchSize: number;
}): IndexPipelineResumeDecision {
  const summary = input.ledgerSummary;
  const ledgerAppliedCount =
    Number.isInteger(summary?.appliedCount) && summary.appliedCount > 0
      ? summary.appliedCount
      : 0;
  const refuse = (
    reasons: IndexPipelineRefusalReason[],
    nextBatchIndex = 0,
  ): IndexPipelineResumeDecision => ({
    decision: 'refuse',
    nextBatchIndex,
    ledgerAppliedCount,
    reasons,
  });

  if (ledgerAppliedCount > input.totalOperations) {
    return refuse(['ledger_inconsistent']);
  }

  let token: IndexApplyCheckpoint | null = null;
  if (input.checkpointToken !== null && input.checkpointToken !== undefined) {
    try {
      token = decodeIndexApplyCheckpoint(input.checkpointToken);
    } catch {
      return refuse(['checkpoint_invalid']);
    }
    if (
      token.planFingerprint !== input.planFingerprint ||
      token.totalBatches !== input.totalBatches ||
      token.batchSize !== input.batchSize
    ) {
      return refuse(['checkpoint_ledger_mismatch'], token.nextBatchIndex);
    }
  }

  const stored = summary?.checkpoint ?? null;
  if (!stored) {
    if (token) return refuse(['checkpoint_not_in_ledger'], token.nextBatchIndex);
    if (ledgerAppliedCount > 0) {
      // Keys recorded with no checkpoint: resume point is unknowable.
      return refuse(['ledger_inconsistent']);
    }
    return {
      decision: 'fresh',
      nextBatchIndex: 0,
      ledgerAppliedCount,
      reasons: [],
    };
  }

  if (
    stored.planFingerprint !== input.planFingerprint ||
    stored.totalBatches !== input.totalBatches ||
    stored.batchSize !== input.batchSize
  ) {
    return refuse(['checkpoint_ledger_mismatch'], stored.nextBatchIndex);
  }
  if (stored.nextBatchIndex >= input.totalBatches) {
    // A token, if supplied, must agree the plan is complete.
    if (token && token.nextBatchIndex !== stored.nextBatchIndex) {
      return refuse(['checkpoint_ledger_mismatch'], stored.nextBatchIndex);
    }
    return {
      decision: 'already_complete',
      nextBatchIndex: stored.nextBatchIndex,
      ledgerAppliedCount,
      reasons: [],
    };
  }
  if (!token) {
    return refuse(['resume_token_required'], stored.nextBatchIndex);
  }
  if (token.nextBatchIndex !== stored.nextBatchIndex) {
    return refuse(['checkpoint_ledger_mismatch'], stored.nextBatchIndex);
  }
  return {
    decision: 'resume',
    nextBatchIndex: stored.nextBatchIndex,
    ledgerAppliedCount,
    reasons: [],
  };
}

/** Guard writer for the applier dry-run preflight: must never be called. */
const NEVER_CALLED_WRITER: IndexIngestWriter = {
  async applyBatch(): Promise<never> {
    throw new Error('dry-run preflight must never call a writer');
  },
};

function planCounts(plan: IndexIngestionPlan): {
  upserts: number;
  tombstones: number;
  rejected: number;
  noops: number;
} | null {
  if (
    !plan ||
    typeof plan !== 'object' ||
    !Array.isArray(plan.upserts) ||
    !Array.isArray(plan.tombstones) ||
    !Array.isArray(plan.rejected) ||
    !Array.isArray(plan.noops)
  ) {
    return null;
  }
  return {
    upserts: plan.upserts.length,
    tombstones: plan.tombstones.length,
    rejected: plan.rejected.length,
    noops: plan.noops.length,
  };
}

/**
 * Run one dry-run pipeline step. See the module contract. Refusals
 * are returned with allowlisted reason codes; this function throws
 * only on programmer error outside the modelled failure space.
 */
export async function runIndexPipelineDryRun(
  input: IndexPipelineInput,
  deps: IndexPipelineDeps = {},
): Promise<IndexPipelineResult> {
  const simulate = input?.simulateApply === true;

  // 1. Mode gate first: live mode never reaches a store or writer.
  if (!input || input.mode !== 'dry_run') {
    return refused(['live_mode_refused'], { simulated: simulate });
  }

  // 2. Injected-store gates.
  const store = deps?.ledgerStore;
  if (
    !store ||
    typeof store.read !== 'function' ||
    typeof store.compareAndSwap !== 'function'
  ) {
    return refused(['missing_ledger_store'], { simulated: simulate });
  }
  if (simulate) {
    if (!deps.writer || typeof deps.writer.applyBatch !== 'function') {
      return refused(['missing_simulated_writer'], { simulated: true });
    }
    if (deps.writer.kind !== 'simulated' || deps.writer.live !== false) {
      return refused(['writer_not_simulated'], { simulated: true });
    }
    if (store.kind !== 'in-memory' || store.durable !== false) {
      return refused(['ledger_store_not_simulation_safe'], {
        simulated: true,
      });
    }
  }

  // 3. Snapshot integrity + policy (snapshot module owns integrity).
  const manifest = input.sourceSnapshotManifest;
  if (!manifest || typeof manifest !== 'object') {
    return refused(['snapshot_missing'], { simulated: simulate });
  }
  const verification = verifyIndexSnapshotManifest(manifest);
  const snapshotEcho = {
    corpusVersion: String(manifest.corpusVersion ?? ''),
    schemaVersion: Number(manifest.schemaVersion ?? 0),
    totalRecords: Number(manifest.totalRecords ?? 0),
    totalChunks: Number(manifest.totalChunks ?? 0),
    searchableChunks: Number(manifest.searchableChunks ?? 0),
  };
  if (!verification.ok) {
    return refused(['snapshot_invalid'], {
      simulated: simulate,
      snapshotReasons: verification.reasons,
      snapshot: snapshotEcho,
    });
  }
  if (
    manifest.corpusVersion !== input.expectedCorpusVersion ||
    manifest.schemaVersion !== INDEX_SNAPSHOT_SCHEMA_VERSION
  ) {
    return refused(['snapshot_mismatch'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }
  if (
    manifest.levelDInSearchableIndex > 0 ||
    manifest.quarantinedInSearchableIndex > 0
  ) {
    return refused(['level_d_leakage'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }
  if (manifest.officialVerifiedClaim) {
    return refused(['official_verified_claim_refused'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }

  // 4. Plan shape, Level D scan, plan/snapshot count consistency.
  const counts = planCounts(input.plan);
  if (!counts) {
    return refused(['plan_invalid'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }
  const baseCounts = { ...emptyCounts(), ...counts };
  if (
    input.plan.upserts.some(
      (upsert) =>
        !upsert ||
        typeof upsert !== 'object' ||
        // Runtime check: the type excludes 'D', a poisoned plan may not.
        (upsert.level as string) === 'D',
    )
  ) {
    return refused(['level_d_leakage'], {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: baseCounts,
    });
  }
  const upsertsByLevel: Record<string, number> = { A: 0, B: 0, C: 0 };
  for (const upsert of input.plan.upserts) {
    if (upsert.level in upsertsByLevel) upsertsByLevel[upsert.level] += 1;
  }
  const consistent =
    SEARCHABLE_LEVELS.every(
      (level) =>
        upsertsByLevel[level] <= manifest.chunkCountsByLevel[level],
    ) &&
    counts.tombstones <= manifest.totalChunks &&
    counts.noops <= manifest.searchableChunks;
  if (!consistent) {
    return refused(['plan_snapshot_mismatch'], {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: baseCounts,
    });
  }

  const alerting = {
    operation: input.operation ?? 'index-pipeline-dry-run',
    alertDispatcher: deps.alertDispatcher,
    tracker: deps.alertTracker,
    now: deps.now,
  };

  // 5. Applier dry-run preflight: whole-plan validation, checkpoint
  //    token vs plan, batch sizing — zero writer/ledger calls. A
  //    validation rejection alerts through the existing seam.
  let preflight: IndexApplyResult;
  try {
    preflight = await applyIndexIngestionPlanWithAlerting(
      input.plan,
      NEVER_CALLED_WRITER,
      {
        dryRun: true,
        batchSize: input.batchSize,
        maxBatches: input.maxBatches,
        checkpoint: input.checkpointToken,
      },
      alerting,
    );
  } catch (error) {
    if (error instanceof IndexApplyError) {
      return refused(['plan_validation_failed'], {
        simulated: simulate,
        snapshot: snapshotEcho,
        counts: baseCounts,
        applyErrorCode: error.code,
      });
    }
    throw error;
  }

  const planFingerprint = preflight.planFingerprint;
  const fullCounts = {
    ...baseCounts,
    totalOperations: preflight.totalOperations,
    totalBatches: preflight.totalBatches,
    nextBatchIndex: preflight.nextBatchIndex,
  };

  // 6. Ledger summary (read-only here) + resume decision.
  let ledger: DurableIndexApplyLedger;
  let summary: IndexApplyLedgerSummary;
  try {
    ledger = createDurableIndexApplyLedger(store, { env: deps.env });
    summary = await ledger.summary(planFingerprint);
  } catch (error) {
    return refused(['ledger_unavailable'], {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: fullCounts,
      planFingerprint,
      applyErrorCode:
        error instanceof IndexApplyLedgerError ? error.code : null,
    });
  }

  const resumeDecision = decideIndexPipelineResume({
    ledgerSummary: summary,
    checkpointToken: input.checkpointToken ?? null,
    planFingerprint,
    totalOperations: preflight.totalOperations,
    totalBatches: preflight.totalBatches,
    batchSize: preflight.batchSize,
  });
  if (resumeDecision.decision === 'refuse') {
    return refused(resumeDecision.reasons, {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: { ...fullCounts, nextBatchIndex: resumeDecision.nextBatchIndex },
      planFingerprint,
      resumeDecision,
    });
  }

  const base: IndexPipelineResult = {
    status: 'dry_run',
    dryRun: true,
    indexingEnabled: false,
    provider: 'off',
    liveIndexTouched: false,
    simulated: simulate,
    reasons: [],
    snapshotReasons: [],
    applyErrorCode: null,
    planFingerprint,
    counts: { ...fullCounts, nextBatchIndex: resumeDecision.nextBatchIndex },
    resumeDecision,
    snapshot: snapshotEcho,
    checkpointToken: null,
  };

  // 7. Pure dry-run stops here: nothing was written anywhere.
  if (!simulate) return base;
  if (resumeDecision.decision === 'already_complete') {
    return { ...base, status: 'simulated_completed' };
  }

  // 8. Simulated apply through the alerting seam (partial failure
  //    alerts counts-only exactly once, inside the seam).
  const writer = deps.writer as SimulatedIndexWriter;
  const applyResult = await applyIndexIngestionPlanWithAlerting(
    input.plan,
    writer,
    {
      batchSize: preflight.batchSize,
      maxBatches: input.maxBatches,
      checkpoint: input.checkpointToken,
      ledger: ledger.forPlan(planFingerprint),
    },
    alerting,
  );

  const resultCounts = {
    ...fullCounts,
    batchesCommitted: applyResult.batchesCommitted,
    upsertsApplied: applyResult.upsertsApplied,
    tombstonesApplied: applyResult.tombstonesApplied,
    operationsSkippedIdempotent: applyResult.operationsSkippedIdempotent,
    nextBatchIndex: applyResult.nextBatchIndex,
  };
  const status: IndexPipelineStatus =
    applyResult.status === 'completed'
      ? 'simulated_completed'
      : applyResult.status === 'incomplete'
        ? 'simulated_incomplete'
        : 'partial_failure';

  // 9. Persist the checkpoint beside the recorded keys so the next
  //    resume decision is made against the ledger record. Keys were
  //    recorded per batch by the applier's ledger adapter; this
  //    recordBatch advances only the checkpoint (empty key set).
  try {
    await ledger.recordBatch({
      planFingerprint,
      idempotencyKeys: [],
      checkpoint: {
        batchSize: applyResult.batchSize,
        nextBatchIndex: applyResult.nextBatchIndex,
        totalBatches: applyResult.totalBatches,
      },
    });
  } catch {
    // Checkpoint not persisted: the token alone must not authorise a
    // later resume past the ledger record, so this is a partial
    // failure. Alert counts-only (fail-open) via the existing builder.
    try {
      const alert = buildIndexApplyPartialFailureAlert(
        {
          ...applyResult,
          status: 'partial_failure',
          failure: {
            batchIndex: applyResult.nextBatchIndex,
            reason: 'ledger_failed',
          },
        },
        {
          operation: alerting.operation,
          now: deps.now ? deps.now() : undefined,
        },
      );
      if (alert) await dispatchOpsAlert(alert, deps.alertDispatcher);
    } catch {
      // Alerting failure never masks the pipeline outcome.
    }
    return {
      ...base,
      status: 'partial_failure',
      reasons: ['checkpoint_persist_failed'],
      counts: resultCounts,
      checkpointToken: applyResult.checkpoint,
    };
  }

  return {
    ...base,
    status,
    counts: resultCounts,
    checkpointToken: applyResult.checkpoint,
  };
}

import type { AlertDispatcher } from '../ops-alerting.server';
import type { IndexIngestionPlan } from './index-ingestion.server';
import {
  decodeIndexApplyCheckpoint,
  IndexApplyError,
  snapshotIndexIngestionPlan,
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
  snapshotIndexSnapshotManifest,
  verifyIndexSnapshotManifest,
  type IndexSnapshotManifest,
  type IndexSnapshotReason,
} from './index-snapshot.server';
import {
  applyIndexIngestionPlanWithAlerting,
  type IndexApplyAlertTracker,
} from './index-apply-alerting.server';
import {
  runIndexApplyOrchestration,
  type IndexApplyOrchestrationReason,
} from './index-apply-orchestration.server';

/**
 * Index pipeline coordinator (server-only, DRY-RUN ONLY).
 *
 * Composes the existing seams into one fail-closed pipeline step:
 *   index-snapshot.server            — source snapshot manifest integrity
 *   index-ingest-applier.server      — whole-plan validation + batching
 *   index-apply-ledger.server        — durable keys/checkpoint record
 *   index-apply-alerting.server      — counts-only ops alert on failure
 *   index-apply-orchestration.server — simulated apply loop; each
 *     batch's keys and the checkpoint after it commit in ONE ledger
 *     compare-and-swap, issued only after the writer ack
 * It reuses their APIs and duplicates none of their logic: plan
 * validation, batching, checkpoint tokens, CAS ledger writes and
 * alert payloads all stay in their owning modules. Snapshot
 * integrity and the fresh/resume/complete decision stay here; the
 * simulated-apply step itself is delegated to the orchestration
 * helper, so there is no post-hoc checkpoint persist that could
 * leave keys recorded against a stale checkpoint.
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
 * existing alerting seam (counts and reason code only). Because keys
 * and checkpoint commit atomically per batch, the ledger checkpoint
 * always matches the last committed batch: a writer failure records
 * nothing for the failed batch, and a ledger failure after the ack
 * records neither its keys nor its checkpoint (replay is safe via
 * writer-side idempotency-key deduplication). A resume token is
 * handed out only when the ledger record backs it — a failure before
 * the first batch commits returns no token, and a tokenless fresh
 * re-run is the resume point. An empty plan completes with zero
 * ledger writes and therefore stays 'fresh' on re-run rather than
 * 'already_complete'.
 */

export type IndexPipelineStatus =
  | 'dry_run'
  | 'simulated_completed'
  | 'simulated_incomplete'
  | 'partial_failure'
  | 'refused';

export type IndexPipelineRefusalReason =
  | 'invalid_input'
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
  // Legacy: retained for public-type compatibility. Keys and
  // checkpoint now commit atomically per batch via the apply
  // orchestration, so there is no separate checkpoint persist
  // left to fail and this reason is no longer produced.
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
 * Translate an orchestration refusal into this module's public
 * reason vocabulary. The pipeline's own gates run first, so an
 * orchestration refusal here means the store/record changed under
 * us (or a modelled check disagreed); it is still surfaced
 * fail-closed rather than retried.
 */
function mapOrchestrationReason(
  reason: IndexApplyOrchestrationReason,
): IndexPipelineRefusalReason {
  switch (reason) {
    case 'checkpoint_not_backed_by_ledger':
      return 'checkpoint_not_in_ledger';
    case 'checkpoint_behind_ledger':
      return 'checkpoint_ledger_mismatch';
    default:
      return reason;
  }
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
  // Snapshot and strictly validate every count/declaration: NaN or
  // string counts must refuse, never compare false and fall through
  // to fresh/resume. Flipping getters judge one snapshot.
  const summary = input?.ledgerSummary;
  const declaredAppliedCount = summary?.appliedCount;
  const declaredCheckpoint = summary?.checkpoint ?? null;
  const stored = declaredCheckpoint
    ? {
        planFingerprint: declaredCheckpoint.planFingerprint,
        batchSize: declaredCheckpoint.batchSize,
        nextBatchIndex: declaredCheckpoint.nextBatchIndex,
        totalBatches: declaredCheckpoint.totalBatches,
      }
    : null;
  const planFingerprint = input?.planFingerprint;
  const totalOperations = input?.totalOperations;
  const totalBatches = input?.totalBatches;
  const batchSize = input?.batchSize;
  const checkpointToken = input?.checkpointToken;
  const ledgerAppliedCount =
    Number.isInteger(declaredAppliedCount) && (declaredAppliedCount as number) > 0
      ? (declaredAppliedCount as number)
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
  if (
    !summary ||
    typeof summary !== 'object' ||
    !Number.isInteger(declaredAppliedCount) ||
    (declaredAppliedCount as number) < 0 ||
    typeof planFingerprint !== 'string' ||
    !/^[0-9a-f]{64}$/.test(planFingerprint) ||
    !Number.isInteger(totalOperations) ||
    (totalOperations as number) < 0 ||
    !Number.isInteger(totalBatches) ||
    (totalBatches as number) < 0 ||
    !Number.isInteger(batchSize) ||
    (batchSize as number) < 1 ||
    (checkpointToken !== null &&
      checkpointToken !== undefined &&
      (typeof checkpointToken !== 'string' || checkpointToken.length === 0)) ||
    (stored !== null &&
      (typeof stored.planFingerprint !== 'string' ||
        !/^[0-9a-f]{64}$/.test(stored.planFingerprint) ||
        !Number.isInteger(stored.batchSize) ||
        stored.batchSize < 1 ||
        !Number.isInteger(stored.nextBatchIndex) ||
        stored.nextBatchIndex < 0 ||
        !Number.isInteger(stored.totalBatches) ||
        stored.totalBatches < 0 ||
        stored.nextBatchIndex > stored.totalBatches))
  ) {
    return refuse(['ledger_inconsistent']);
  }
  if (ledgerAppliedCount > (totalOperations as number)) {
    return refuse(['ledger_inconsistent']);
  }

  let token: IndexApplyCheckpoint | null = null;
  if (checkpointToken !== null && checkpointToken !== undefined) {
    try {
      token = decodeIndexApplyCheckpoint(checkpointToken as string);
    } catch {
      return refuse(['checkpoint_invalid']);
    }
    if (
      token.planFingerprint !== planFingerprint ||
      token.totalBatches !== totalBatches ||
      token.batchSize !== batchSize
    ) {
      return refuse(['checkpoint_ledger_mismatch'], token.nextBatchIndex);
    }
  }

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
    stored.planFingerprint !== planFingerprint ||
    stored.totalBatches !== totalBatches ||
    stored.batchSize !== batchSize
  ) {
    return refuse(['checkpoint_ledger_mismatch'], stored.nextBatchIndex);
  }
  if (stored.nextBatchIndex >= (totalBatches as number)) {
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
  // Snapshot input and deps exactly once: every gate and stage
  // below judges the same declarations (flipping getters).
  const declaredMode = input?.mode;
  const declaredSimulateApply = input?.simulateApply;
  const simulate = declaredSimulateApply === true;

  // 1. Mode gate first: live mode never reaches a store or writer.
  if (!input || declaredMode !== 'dry_run') {
    return refused(['live_mode_refused'], { simulated: simulate });
  }
  const plan = snapshotIndexIngestionPlan(input.plan);
  const declaredManifest = input.sourceSnapshotManifest;
  const expectedCorpusVersion = input.expectedCorpusVersion;
  const declaredBatchSize = input.batchSize;
  const declaredMaxBatches = input.maxBatches;
  const declaredCheckpointToken = input.checkpointToken;
  const declaredOperation = input.operation;
  if (
    (declaredSimulateApply !== undefined &&
      typeof declaredSimulateApply !== 'boolean') ||
    (declaredOperation !== undefined && typeof declaredOperation !== 'string') ||
    (declaredCheckpointToken !== undefined &&
      (typeof declaredCheckpointToken !== 'string' ||
        declaredCheckpointToken.length === 0)) ||
    typeof expectedCorpusVersion !== 'string' ||
    expectedCorpusVersion.length === 0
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

  // 2. Injected-store gates, on snapshotted declarations.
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
  let writer: SimulatedIndexWriter | undefined;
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

  // 3. Snapshot integrity + policy (snapshot module owns integrity).
  if (!declaredManifest || typeof declaredManifest !== 'object') {
    return refused(['snapshot_missing'], { simulated: simulate });
  }
  let manifest: IndexSnapshotManifest;
  try {
    manifest = snapshotIndexSnapshotManifest(declaredManifest);
  } catch {
    return refused(['snapshot_invalid'], { simulated: simulate });
  }
  const verification = verifyIndexSnapshotManifest(manifest);
  const safeCount = (value: unknown): number =>
    Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0;
  const snapshotEcho = {
    corpusVersion:
      typeof manifest.corpusVersion === 'string' ? manifest.corpusVersion : '',
    schemaVersion: safeCount(manifest.schemaVersion),
    totalRecords: safeCount(manifest.totalRecords),
    totalChunks: safeCount(manifest.totalChunks),
    searchableChunks: safeCount(manifest.searchableChunks),
  };
  if (!verification.ok) {
    return refused(['snapshot_invalid'], {
      simulated: simulate,
      snapshotReasons: verification.reasons,
      snapshot: snapshotEcho,
    });
  }
  if (
    manifest.corpusVersion !== expectedCorpusVersion ||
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
  if (manifest.officialVerifiedClaim !== false) {
    return refused(['official_verified_claim_refused'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }

  // 4. Plan shape, Level D scan, plan/snapshot count consistency.
  const counts = planCounts(plan);
  if (!counts) {
    return refused(['plan_invalid'], {
      simulated: simulate,
      snapshot: snapshotEcho,
    });
  }
  const baseCounts = { ...emptyCounts(), ...counts };
  if (plan.dryRun !== true) {
    return refused(['plan_invalid'], {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: baseCounts,
    });
  }
  if (
    plan.upserts.some(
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
  for (const upsert of plan.upserts) {
    if (upsert.level in upsertsByLevel) upsertsByLevel[upsert.level] += 1;
  }
  if (
    plan.upserts.some(
      (upsert) => !['A', 'B', 'C'].includes(upsert.level as string),
    )
  ) {
    return refused(['plan_invalid'], {
      simulated: simulate,
      snapshot: snapshotEcho,
      counts: baseCounts,
    });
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
    operation: declaredOperation ?? 'index-pipeline-dry-run',
    alertDispatcher,
    tracker: alertTracker,
    now,
  };

  // 5. Applier dry-run preflight: whole-plan validation, checkpoint
  //    token vs plan, batch sizing — zero writer/ledger calls. A
  //    validation rejection alerts through the existing seam.
  let preflight: IndexApplyResult;
  try {
    preflight = await applyIndexIngestionPlanWithAlerting(
      plan,
      NEVER_CALLED_WRITER,
      {
        dryRun: true,
        batchSize: declaredBatchSize,
        maxBatches: declaredMaxBatches,
        checkpoint: declaredCheckpointToken,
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
    ledger = createDurableIndexApplyLedger(store, { env });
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
    checkpointToken: declaredCheckpointToken ?? null,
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

  // 8. Simulated apply, delegated to the apply orchestration: each
  //    batch's keys and the checkpoint after it commit atomically in
  //    one ledger CAS after the writer ack (partial failure alerts
  //    counts-only exactly once, inside the orchestration's alerting
  //    seam). No post-hoc checkpoint persist follows.
  const orchestration = await runIndexApplyOrchestration(
    {
      mode: 'simulate',
      plan,
      batchSize: preflight.batchSize,
      maxBatches: declaredMaxBatches,
      checkpointToken: declaredCheckpointToken ?? null,
      operation: alerting.operation,
    },
    {
      writer: writer as SimulatedIndexWriter,
      ledgerStore: store,
      alertDispatcher,
      alertTracker,
      now,
      env,
    },
  );

  const resultCounts = {
    ...fullCounts,
    batchesCommitted: orchestration.counts.batchesCommitted,
    upsertsApplied: orchestration.counts.upsertsApplied,
    tombstonesApplied: orchestration.counts.tombstonesApplied,
    operationsSkippedIdempotent:
      orchestration.counts.operationsSkippedIdempotent,
    nextBatchIndex: orchestration.counts.nextBatchIndex,
  };
  const applyErrorCode =
    orchestration.applyErrorCode ?? orchestration.ledgerErrorCode;

  if (orchestration.status === 'refused') {
    return refused(orchestration.reasons.map(mapOrchestrationReason), {
      simulated: true,
      snapshot: snapshotEcho,
      counts: resultCounts,
      planFingerprint,
      resumeDecision,
      applyErrorCode,
    });
  }

  // Hand out the resume token only when the ledger record backs it.
  // A failure before the first batch commits leaves no checkpoint
  // record, so the token would be refused as not-in-ledger on the
  // next call; a tokenless fresh re-run is the resume point instead.
  const tokenBackedByLedger =
    orchestration.counts.ledgerCheckpointNextBatchIndex ===
    orchestration.counts.nextBatchIndex;

  return {
    ...base,
    status: orchestration.status,
    counts: resultCounts,
    applyErrorCode,
    checkpointToken: tokenBackedByLedger
      ? orchestration.checkpointToken
      : null,
  };
}

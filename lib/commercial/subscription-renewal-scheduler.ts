import {
  applyRenewalPlanDecision,
  type RenewalExecutorResult,
  type SandboxRenewalState,
  type SandboxRenewalSubscription,
} from './subscription-renewal-executor';
import {
  planSubscriptionRenewals,
  type RenewalPlanAction,
  type RenewalPlanDecision,
  type RenewalPlanInput,
} from './subscription-renewal-plan';
import type { LifecyclePolicyOverrides } from './subscription-lifecycle';

/**
 * Renewal scheduler tick (PREVIEW, DRY-RUN ONLY).
 *
 * Composes the renewal planner (subscription-renewal-plan.ts) and the
 * sandbox executor (subscription-renewal-executor.ts) over one batch of
 * subscription snapshots at an explicit `now`: plan deterministically,
 * apply sequentially to in-memory sandbox state, and report a
 * counts-only summary. NO provider calls, NO persistence, NO network or
 * clock access, NO dunning messages; payments remain OFF and a
 * renewal-due decision is recorded, never charged.
 *
 * Hard limits on every result: `dryRun: true`, `chargeAttempted: false`,
 * `provider: 'off'`, `live: false`. `mode: 'live'` (and unknown modes)
 * refuse the whole batch.
 *
 * Fail-closed batch handling, in two tiers:
 * - Batch-level faults (live/unknown mode, duplicate uid in the batch,
 *   batch over `maxBatchSize`, invalid `maxBatchSize`) refuse the ENTIRE
 *   run before planning: input state returned unchanged (same
 *   reference), no partial application, every item counted refused.
 * - Per-item faults (planner refusal, unknown subscription, stale
 *   snapshot differing from state, executor state mismatch) refuse only
 *   that item; the rest of the batch still applies and the run is
 *   reported `partial` (or `refused` when nothing applied/replayed),
 *   never silently dropped.
 *
 * Ordering is deterministic regardless of input order (planner sorts by
 * next action instant, then plan key). Replay is idempotent across runs
 * via `appliedPlanKeys` already in state: re-running the same batch at
 * the same `now` yields replays, not re-application, and returns the
 * input state reference. Callers must pass fresh snapshots read from
 * state each tick; a snapshot whose status/period/plan differs from
 * state is refused as stale (unless its plan key already applied, which
 * replays). Omitted optional fields (billingStatus, graceEndsAt,
 * cancelAtPeriodEnd) are treated as unspecified, not stale.
 *
 * The summary and the audit/alert seams are counts-only: no uid, plan
 * key or other PII appears in them (`runKey` is a non-cryptographic
 * fingerprint of the sorted plan keys). Per-item `results` do carry the
 * planner decisions for the caller's own bookkeeping. Audit is emitted
 * once per run; an alert is emitted only when something was refused.
 * Seam callback errors are captured in `auditDelivered`/`alertDelivered`
 * flags, never thrown and never change the dry-run outcome — a caller
 * persisting state must check those flags first.
 */

export const RENEWAL_SCHEDULER_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  paymentsOff: true,
  dryRunOnly: true,
  chargeAttempted: false,
  /** Preview batch cap per tick; NOT owner-approved commercial policy. */
  defaultMaxBatchSize: 500,
  maxBatchSizeCap: 5000,
} as const;

export type RenewalSchedulerOutcome = 'completed' | 'partial' | 'refused';

export type RenewalSchedulerBatchReason =
  | 'live-mode-refused'
  | 'unknown-mode'
  | 'duplicate-uid-in-batch'
  | 'batch-too-large'
  | 'invalid-max-batch-size'
  | 'invalid-batch'
  | 'invalid-state';

export interface RenewalSchedulerSummary {
  /** Non-cryptographic fingerprint of the run; contains no uid/PII. */
  runKey: string;
  total: number;
  applied: number;
  replays: number;
  refused: number;
  partial: boolean;
  byAction: Record<RenewalPlanAction, number>;
  byRefusalReason: Record<string, number>;
  /** Earliest next-action instant among applied/replayed items. */
  nextRunAt: string | null;
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
}

export interface RenewalSchedulerAlert {
  kind: 'renewal-scheduler-refusals';
  level: 'warning' | 'error';
  summary: RenewalSchedulerSummary;
}

export interface RenewalSchedulerOptions {
  /** Explicit evaluation instant; never read from a clock. */
  now: string | Date;
  mode?: 'dry-run' | 'sandbox' | 'live';
  policyOverrides?: LifecyclePolicyOverrides;
  renewalLeadDays?: number;
  dunningScheduleDays?: readonly number[];
  maxBatchSize?: number;
  onAuditSummary?: (summary: RenewalSchedulerSummary) => void;
  onAlert?: (alert: RenewalSchedulerAlert) => void;
}

export interface RenewalSchedulerItemResult extends Omit<RenewalExecutorResult, 'reasons'> {
  reasons: string[];
}

export interface RenewalSchedulerResult {
  outcome: RenewalSchedulerOutcome;
  state: SandboxRenewalState;
  results: RenewalSchedulerItemResult[];
  summary: RenewalSchedulerSummary;
  auditDelivered: boolean;
  /** null when no alert was needed. */
  alertDelivered: boolean | null;
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
}

const ACTIONS: readonly RenewalPlanAction[] = [
  'none',
  'renewal-due',
  'grace-period',
  'expire',
  'already-terminal',
  'refused',
];

/** FNV-1a fingerprint; deterministic, carries no uid/PII. */
function fingerprint(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  const text = parts.join('\n');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `renewal-run:v1:${hash.toString(16).padStart(8, '0')}`;
}

function emptyByAction(): Record<RenewalPlanAction, number> {
  return Object.fromEntries(ACTIONS.map((a) => [a, 0])) as Record<RenewalPlanAction, number>;
}

function sortedCounts(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Snapshot vs state divergence on fields the planner acts on. */
function isStale(
  snapshot: SandboxRenewalSubscription,
  current: SandboxRenewalSubscription
): boolean {
  if (
    snapshot.status !== current.status ||
    snapshot.planId !== current.planId ||
    snapshot.planVersion !== current.planVersion ||
    snapshot.currentPeriodStart !== current.currentPeriodStart ||
    snapshot.currentPeriodEnd !== current.currentPeriodEnd
  ) {
    return true;
  }
  if (snapshot.billingStatus !== undefined && snapshot.billingStatus !== current.billingStatus) {
    return true;
  }
  if (snapshot.graceEndsAt !== undefined && snapshot.graceEndsAt !== current.graceEndsAt) {
    return true;
  }
  if (
    snapshot.cancelAtPeriodEnd !== undefined &&
    Boolean(snapshot.cancelAtPeriodEnd) !== Boolean(current.cancelAtPeriodEnd)
  ) {
    return true;
  }
  return false;
}

function finish(
  outcome: RenewalSchedulerOutcome,
  state: SandboxRenewalState,
  results: RenewalSchedulerItemResult[],
  summary: RenewalSchedulerSummary,
  options: RenewalSchedulerOptions
): RenewalSchedulerResult {
  // Callbacks receive copies: a seam must not mutate the returned
  // summary (counts/markers) or the alert's view of it.
  const copySummary = (): RenewalSchedulerSummary => ({
    ...summary,
    byAction: { ...summary.byAction },
    byRefusalReason: { ...summary.byRefusalReason },
  });
  let auditDelivered = true;
  try {
    options.onAuditSummary?.(copySummary());
  } catch {
    auditDelivered = false;
  }
  let alertDelivered: boolean | null = null;
  if (summary.refused > 0) {
    alertDelivered = true;
    try {
      options.onAlert?.({
        kind: 'renewal-scheduler-refusals',
        level: summary.partial ? 'warning' : 'error',
        summary: copySummary(),
      });
    } catch {
      alertDelivered = false;
    }
  }
  return {
    outcome,
    state,
    results,
    summary,
    auditDelivered,
    alertDelivered,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
  };
}

function summaryBase(runKey: string, total: number): RenewalSchedulerSummary {
  return {
    runKey,
    total,
    applied: 0,
    replays: 0,
    refused: 0,
    partial: false,
    byAction: emptyByAction(),
    byRefusalReason: {},
    nextRunAt: null,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
  };
}

/**
 * Run one scheduler tick over a batch. Pure apart from the optional
 * audit/alert seam callbacks; never charges, persists or notifies
 * subscribers.
 */
export function runRenewalSchedulerDryRun(
  state: SandboxRenewalState,
  rawBatch: readonly SandboxRenewalSubscription[],
  rawOptions: RenewalSchedulerOptions
): RenewalSchedulerResult {
  // Snapshot options + batch items once (flipping uid/mode/maxBatchSize
  // getters cannot split duplicate checks from planning/application).
  const options: RenewalSchedulerOptions =
    rawOptions && typeof rawOptions === 'object'
      ? {
          ...rawOptions,
          policyOverrides:
            rawOptions.policyOverrides && typeof rawOptions.policyOverrides === 'object'
              ? { ...rawOptions.policyOverrides }
              : rawOptions.policyOverrides,
          dunningScheduleDays: Array.isArray(rawOptions.dunningScheduleDays)
            ? [...rawOptions.dunningScheduleDays]
            : rawOptions.dunningScheduleDays,
        }
      : ({} as RenewalSchedulerOptions);
  const batch: SandboxRenewalSubscription[] = Array.isArray(rawBatch)
    ? [...rawBatch].map((item) =>
        item && typeof item === 'object' ? { ...item } : item
      )
    : [];
  const batchMalformed = !Array.isArray(rawBatch) || !rawOptions || typeof rawOptions !== 'object';
  const total = batch.length;
  const nowPart =
    options.now instanceof Date
      ? Number.isFinite(options.now.getTime())
        ? options.now.toISOString()
        : 'invalid-now'
      : String(options.now);
  const refuseBatch = (reason: RenewalSchedulerBatchReason) => {
    const summary = summaryBase(fingerprint([reason, String(total), nowPart]), total);
    summary.refused = total;
    summary.byRefusalReason = total > 0 ? { [reason]: total } : {};
    return finish('refused', state, [], summary, options);
  };

  if (batchMalformed) return refuseBatch('invalid-batch');
  const stateSnap = state && typeof state === 'object' ? { ...state } : null;
  if (
    !stateSnap ||
    !stateSnap.subscriptions || typeof stateSnap.subscriptions !== 'object' ||
    Array.isArray(stateSnap.subscriptions) ||
    !Array.isArray(stateSnap.appliedPlanKeys) ||
    stateSnap.appliedPlanKeys.some((k) => typeof k !== 'string')
  ) {
    return refuseBatch('invalid-state');
  }
  if (options.mode === 'live') return refuseBatch('live-mode-refused');
  if (options.mode !== undefined && options.mode !== 'dry-run' && options.mode !== 'sandbox') {
    return refuseBatch('unknown-mode');
  }
  const maxBatchSize = options.maxBatchSize ?? RENEWAL_SCHEDULER_POLICY.defaultMaxBatchSize;
  if (
    !Number.isInteger(maxBatchSize) ||
    maxBatchSize < 1 ||
    maxBatchSize > RENEWAL_SCHEDULER_POLICY.maxBatchSizeCap
  ) {
    return refuseBatch('invalid-max-batch-size');
  }
  if (total > maxBatchSize) return refuseBatch('batch-too-large');
  const seenUids = new Set<string>();
  for (const item of batch) {
    const uid = item && typeof item.uid === 'string' && item.uid.length > 0 ? item.uid : null;
    if (uid === null) continue; // planner refuses malformed items per-item
    if (seenUids.has(uid)) return refuseBatch('duplicate-uid-in-batch');
    seenUids.add(uid);
  }

  const inputs: RenewalPlanInput[] = batch.map((subscription) => ({
    subscription,
    now: options.now,
    mode: options.mode,
    policyOverrides: options.policyOverrides,
    renewalLeadDays: options.renewalLeadDays,
    dunningScheduleDays: options.dunningScheduleDays,
  }));
  const decisions: RenewalPlanDecision[] = planSubscriptionRenewals(inputs);
  const snapshotByUid = new Map<string, SandboxRenewalSubscription>();
  for (const item of batch) {
    if (item && typeof item.uid === 'string') snapshotByUid.set(item.uid, item);
  }

  const summary = summaryBase(
    fingerprint([...decisions.map((d) => d.planKey)].sort().concat(nowPart)),
    total
  );
  const refusalCounts = new Map<string, number>();
  const countRefusal = (reasons: readonly string[]) => {
    for (const reason of reasons) refusalCounts.set(reason, (refusalCounts.get(reason) ?? 0) + 1);
  };

  const results: RenewalSchedulerItemResult[] = [];
  let current = state;
  for (const decision of decisions) {
    summary.byAction[decision.action] += 1;
    const snapshot = decision.uid ? snapshotByUid.get(decision.uid) : undefined;
    const rawInState =
      decision.uid && Object.hasOwn(current.subscriptions, decision.uid)
        ? current.subscriptions[decision.uid]
        : undefined;
    const inState =
      rawInState && typeof rawInState === 'object' ? { ...rawInState } : undefined;
    const alreadyApplied =
      Array.isArray(current.appliedPlanKeys) &&
      current.appliedPlanKeys.includes(decision.planKey);

    let item: RenewalSchedulerItemResult;
    if (
      !alreadyApplied &&
      decision.action !== 'refused' &&
      snapshot &&
      inState &&
      isStale(snapshot, inState)
    ) {
      const status = inState.billingStatus ?? inState.status;
      item = {
        outcome: 'refused',
        reasons: ['stale-snapshot'],
        state: current,
        decision,
        previousStatus: status,
        nextStatus: status,
        dryRun: true,
        chargeAttempted: false,
        provider: 'off',
        live: false,
      };
    } else {
      item = applyRenewalPlanDecision(current, decision, { mode: options.mode });
    }
    results.push(item);
    current = item.state;

    if (item.outcome === 'applied') summary.applied += 1;
    else if (item.outcome === 'already-applied') summary.replays += 1;
    else {
      summary.refused += 1;
      // Surface the planner's own reasons, not the executor wrapper.
      countRefusal(decision.action === 'refused' ? decision.reasons : item.reasons);
    }
    if (item.outcome !== 'refused' && decision.nextActionAt) {
      if (summary.nextRunAt === null || decision.nextActionAt < summary.nextRunAt) {
        summary.nextRunAt = decision.nextActionAt;
      }
    }
  }
  // Planner dedupes identical plan keys (only possible for malformed
  // items here, duplicate uids having refused the batch): count the
  // dropped duplicates as refusals so totals always reconcile.
  const deduped = total - decisions.length;
  if (deduped > 0) {
    summary.refused += deduped;
    refusalCounts.set('duplicate-plan-key', (refusalCounts.get('duplicate-plan-key') ?? 0) + deduped);
  }
  summary.byRefusalReason = sortedCounts(refusalCounts);
  summary.partial = summary.refused > 0 && summary.applied + summary.replays > 0;

  const outcome: RenewalSchedulerOutcome =
    summary.refused === 0 ? 'completed' : summary.partial ? 'partial' : 'refused';
  return finish(outcome, current, results, summary, options);
}

import {
  applyBillingEvent,
  type BillingEventType,
  type BillingStatus,
} from './billing-state-machine';
import {
  planSubscriptionRenewal,
  type RenewalPlanDecision,
  type RenewalPlanInput,
  type RenewalPlanSubscription,
} from './subscription-renewal-plan';

/**
 * Sandbox subscription renewal executor (PREVIEW, DRY-RUN ONLY).
 *
 * Applies a renewal-plan decision (subscription-renewal-plan.ts) to
 * in-memory sandbox state only, composing the billing state machine for
 * legal transitions. It performs NO provider calls, NO persistence, NO
 * network/clock access and sends no dunning messages. A renewal-due
 * decision is recorded, never charged: payments remain OFF.
 *
 * Hard limits on every result: `dryRun: true`, `chargeAttempted: false`,
 * `provider: 'off'`, `live: false`. `mode: 'live'` (and unknown modes),
 * tampered decision markers, plan-key/uid mismatches, unknown
 * subscriptions and state mismatches (decision incompatible with the
 * current sandbox status) all fail closed with the input state returned
 * unchanged. Application is idempotent by plan key: replaying an applied
 * key is a no-op returning the same state reference. Inputs are never
 * mutated; an applied decision returns a new state object.
 */

export const RENEWAL_EXECUTOR_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  paymentsOff: true,
  dryRunOnly: true,
  chargeAttempted: false,
} as const;

export interface SandboxRenewalSubscription extends RenewalPlanSubscription {
  lastPlanKey?: string;
  lastAction?: RenewalPlanDecision['action'];
  dunningStep?: number | null;
  renewalDueAt?: string | null;
  accessUntil?: string | null;
  nextActionAt?: string | null;
}

export interface SandboxRenewalState {
  subscriptions: Readonly<Record<string, SandboxRenewalSubscription>>;
  appliedPlanKeys: readonly string[];
}

export type RenewalExecutorOutcome = 'applied' | 'already-applied' | 'refused';

export type RenewalExecutorReason =
  | 'live-mode-refused'
  | 'unknown-mode'
  | 'tampered-decision'
  | 'planner-refused'
  | 'unknown-subscription'
  | 'plan-key-mismatch'
  | 'state-mismatch'
  | 'already-applied'
  | 'applied';

export interface RenewalExecutorResult {
  outcome: RenewalExecutorOutcome;
  reasons: RenewalExecutorReason[];
  state: SandboxRenewalState;
  decision: RenewalPlanDecision;
  previousStatus: BillingStatus | SandboxRenewalSubscription['status'] | null;
  nextStatus: BillingStatus | SandboxRenewalSubscription['status'] | null;
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
}

export interface RenewalExecutorOptions {
  mode?: 'dry-run' | 'sandbox' | 'live';
}

/** Build initial sandbox state; duplicate uids are rejected. */
export function createSandboxRenewalState(
  subscriptions: readonly SandboxRenewalSubscription[]
): SandboxRenewalState {
  const byUid: Record<string, SandboxRenewalSubscription> = {};
  for (const sub of subscriptions) {
    if (!sub || typeof sub.uid !== 'string' || sub.uid.length === 0) {
      throw new Error('Sandbox renewal state requires a non-empty uid per subscription.');
    }
    if (byUid[sub.uid]) {
      throw new Error(`Duplicate sandbox subscription uid: ${sub.uid}`);
    }
    byUid[sub.uid] = { ...sub };
  }
  return { subscriptions: byUid, appliedPlanKeys: [] };
}

const effectiveStatus = (sub: SandboxRenewalSubscription) => sub.billingStatus ?? sub.status;
const isTerminal = (sub: SandboxRenewalSubscription) => {
  const status = effectiveStatus(sub);
  return status === 'cancelled' || status === 'expired';
};

/** Decision/current-state compatibility; anything else fails closed. */
function compatible(decision: RenewalPlanDecision, sub: SandboxRenewalSubscription): boolean {
  const status = effectiveStatus(sub);
  switch (decision.action) {
    case 'already-terminal':
      return isTerminal(sub);
    case 'expire':
      return !isTerminal(sub);
    case 'grace-period':
      return status === 'past_due' || status === 'grace' || status === 'suspended';
    case 'renewal-due':
      return status === 'active' || status === 'trialing';
    case 'none':
      return !isTerminal(sub);
    default:
      return false;
  }
}

/** Billing-machine transition for an action, when one is legal/needed. */
function billingTransition(
  sub: SandboxRenewalSubscription,
  decision: RenewalPlanDecision
): BillingStatus | undefined {
  if (sub.billingStatus === undefined) return undefined;
  const event: BillingEventType | null =
    decision.action === 'expire'
      ? 'subscription.expired'
      : decision.action === 'grace-period' && sub.billingStatus === 'past_due'
        ? 'grace.started'
        : null;
  if (event === null) return sub.billingStatus;
  return applyBillingEvent(
    { status: sub.billingStatus, cancelAtPeriodEnd: sub.cancelAtPeriodEnd === true },
    event
  ).status;
}

function result(
  outcome: RenewalExecutorOutcome,
  reasons: RenewalExecutorReason[],
  state: SandboxRenewalState,
  decision: RenewalPlanDecision,
  previousStatus: RenewalExecutorResult['previousStatus'],
  nextStatus: RenewalExecutorResult['nextStatus']
): RenewalExecutorResult {
  return {
    outcome,
    reasons,
    state,
    decision,
    previousStatus,
    nextStatus,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
  };
}

/**
 * Apply one planner decision to sandbox state. Refusals and replays return
 * the input state unchanged (same reference); only `applied` creates a
 * new state. Never charges, persists or notifies.
 */
export function applyRenewalPlanDecision(
  state: SandboxRenewalState,
  decision: RenewalPlanDecision,
  options: RenewalExecutorOptions = {}
): RenewalExecutorResult {
  const sub =
    decision && typeof decision.uid === 'string'
      ? state.subscriptions[decision.uid]
      : undefined;
  const previousStatus = sub ? effectiveStatus(sub) : null;
  const refuse = (reasons: RenewalExecutorReason[]) =>
    result('refused', reasons, state, decision, previousStatus, previousStatus);

  if (options.mode === 'live') return refuse(['live-mode-refused']);
  if (
    options.mode !== undefined &&
    options.mode !== 'dry-run' &&
    options.mode !== 'sandbox'
  ) {
    return refuse(['unknown-mode']);
  }
  if (
    !decision ||
    decision.dryRun !== true ||
    decision.chargeAttempted !== false ||
    decision.provider !== 'off' ||
    decision.live !== false ||
    typeof decision.planKey !== 'string' ||
    decision.planKey.length === 0
  ) {
    return refuse(['tampered-decision']);
  }
  if (decision.action === 'refused') return refuse(['planner-refused']);
  if (!sub || decision.uid === null) return refuse(['unknown-subscription']);
  if (!decision.planKey.startsWith(`renewal-plan:v1:${encodeURIComponent(decision.uid)}:`)) {
    return refuse(['plan-key-mismatch']);
  }
  if (state.appliedPlanKeys.includes(decision.planKey)) {
    return result(
      'already-applied',
      ['already-applied'],
      state,
      decision,
      previousStatus,
      previousStatus
    );
  }
  if (!compatible(decision, sub)) return refuse(['state-mismatch']);

  let billingStatus: BillingStatus | undefined;
  try {
    billingStatus = billingTransition(sub, decision);
  } catch {
    return refuse(['state-mismatch']);
  }

  const nextSub: SandboxRenewalSubscription = {
    ...sub,
    ...(billingStatus !== undefined ? { billingStatus } : {}),
    status:
      decision.action === 'expire'
        ? 'expired'
        : decision.action === 'grace-period'
          ? 'past_due'
          : sub.status,
    ...(decision.action === 'grace-period' && decision.graceEndsAt
      ? { graceEndsAt: decision.graceEndsAt }
      : {}),
    ...(decision.action === 'renewal-due' ? { renewalDueAt: decision.dueAt } : {}),
    lastPlanKey: decision.planKey,
    lastAction: decision.action,
    dunningStep: decision.dunningStep,
    accessUntil: decision.accessUntil,
    nextActionAt: decision.nextActionAt,
  };
  const nextState: SandboxRenewalState = {
    subscriptions: { ...state.subscriptions, [sub.uid]: nextSub },
    appliedPlanKeys: [...state.appliedPlanKeys, decision.planKey],
  };
  return result(
    'applied',
    ['applied'],
    nextState,
    decision,
    previousStatus,
    effectiveStatus(nextSub)
  );
}

/** Plan then apply in one step, composing the renewal planner. */
export function planAndExecuteSandboxRenewal(
  state: SandboxRenewalState,
  input: RenewalPlanInput
): RenewalExecutorResult {
  const decision = planSubscriptionRenewal(input);
  return applyRenewalPlanDecision(state, decision, { mode: input.mode });
}

/** Apply decisions sequentially; replays within the batch dedupe by key. */
export function applyRenewalPlanDecisions(
  state: SandboxRenewalState,
  decisions: readonly RenewalPlanDecision[],
  options: RenewalExecutorOptions = {}
): {
  state: SandboxRenewalState;
  results: RenewalExecutorResult[];
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
} {
  const results: RenewalExecutorResult[] = [];
  let current = state;
  for (const decision of decisions) {
    const applied = applyRenewalPlanDecision(current, decision, options);
    results.push(applied);
    current = applied.state;
  }
  return {
    state: current,
    results,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
  };
}

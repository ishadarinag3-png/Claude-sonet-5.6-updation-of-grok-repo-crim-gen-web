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
const RESERVED_UIDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set([
  'trialing', 'active', 'past_due', 'cancelled', 'expired', 'paused',
]);
const BILLING_STATUSES: ReadonlySet<string> = new Set([
  'incomplete', 'trialing', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired',
]);
const PLAN_ACTIONS: ReadonlySet<string> = new Set([
  'none', 'renewal-due', 'grace-period', 'expire', 'already-terminal', 'refused',
]);
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
function validIsoOrNull(value: unknown): boolean {
  return value === null ||
    (typeof value === 'string' && value.length <= 64 && ISO_WITH_ZONE.test(value) &&
      Number.isFinite(Date.parse(value)));
}

export function createSandboxRenewalState(
  subscriptions: readonly SandboxRenewalSubscription[]
): SandboxRenewalState {
  if (!Array.isArray(subscriptions) || subscriptions.length > 100000) {
    throw new Error('Sandbox renewal state requires a bounded array of subscriptions.');
  }
  const byUid: Record<string, SandboxRenewalSubscription> = Object.create(null);
  for (const rawSub of [...subscriptions]) {
    const sub = rawSub && typeof rawSub === 'object' ? { ...rawSub } : null;
    if (!sub || typeof sub.uid !== 'string' || sub.uid.length === 0 ||
        sub.uid.length > 200 || RESERVED_UIDS.has(sub.uid)) {
      throw new Error('Sandbox renewal state requires a bounded non-reserved uid per subscription.');
    }
    if (Object.hasOwn(byUid, sub.uid)) {
      throw new Error(`Duplicate sandbox subscription uid: ${sub.uid}`);
    }
    byUid[sub.uid] = sub;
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
  rawDecision: RenewalPlanDecision,
  rawOptions: RenewalExecutorOptions = {}
): RenewalExecutorResult {
  // Snapshot decision + options + target subscription once; validate the
  // state container shape (a string appliedPlanKeys would substring-match
  // plan keys and fake a replay).
  const decision: RenewalPlanDecision =
    rawDecision && typeof rawDecision === 'object'
      ? { ...rawDecision, reasons: Array.isArray(rawDecision.reasons) ? [...rawDecision.reasons] : rawDecision.reasons }
      : rawDecision;
  const options: RenewalExecutorOptions =
    rawOptions && typeof rawOptions === 'object' ? { ...rawOptions } : {};
  const stateSnap =
    state && typeof state === 'object' ? { ...state } : null;
  const stateMalformed =
    !stateSnap ||
    !stateSnap.subscriptions || typeof stateSnap.subscriptions !== 'object' ||
    Array.isArray(stateSnap.subscriptions) ||
    !Array.isArray(stateSnap.appliedPlanKeys) ||
    stateSnap.appliedPlanKeys.some((k) => typeof k !== 'string');
  const rawSub =
    !stateMalformed && decision && typeof decision.uid === 'string' &&
    !RESERVED_UIDS.has(decision.uid) &&
    Object.hasOwn(stateSnap!.subscriptions, decision.uid)
      ? stateSnap!.subscriptions[decision.uid]
      : undefined;
  const sub =
    rawSub && typeof rawSub === 'object' ? { ...rawSub } : undefined;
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
  if (stateMalformed) return refuse(['tampered-decision']);
  if (
    !decision ||
    decision.dryRun !== true ||
    decision.chargeAttempted !== false ||
    decision.provider !== 'off' ||
    decision.live !== false ||
    (decision.mode !== 'dry-run' && decision.mode !== 'sandbox') ||
    !PLAN_ACTIONS.has(decision.action as string) ||
    !Array.isArray(decision.reasons) ||
    decision.reasons.some((r) => typeof r !== 'string') ||
    typeof decision.planKey !== 'string' ||
    decision.planKey.length === 0 ||
    decision.planKey.length > 512 ||
    !(decision.dunningStep === null ||
      (Number.isSafeInteger(decision.dunningStep) &&
        decision.dunningStep >= 1 && decision.dunningStep <= 12)) ||
    !validIsoOrNull(decision.dueAt) ||
    !validIsoOrNull(decision.graceEndsAt) ||
    !validIsoOrNull(decision.expiresAt) ||
    !validIsoOrNull(decision.accessUntil) ||
    !validIsoOrNull(decision.nextActionAt) ||
    (decision.dunningStep === null) !== (decision.dunningStepKey === null) ||
    (decision.dunningStep !== null &&
      decision.dunningStepKey !== `dunning-${decision.dunningStep}`)
  ) {
    return refuse(['tampered-decision']);
  }
  if (decision.action === 'refused') return refuse(['planner-refused']);
  if (!sub || decision.uid === null || typeof decision.uid !== 'string' ||
      sub.uid !== decision.uid ||
      !SUBSCRIPTION_STATUSES.has(sub.status as string) ||
      (sub.billingStatus !== undefined && !BILLING_STATUSES.has(sub.billingStatus as string)) ||
      (sub.cancelAtPeriodEnd !== undefined && typeof sub.cancelAtPeriodEnd !== 'boolean')) {
    return refuse(['unknown-subscription']);
  }
  // Plan key must encode this uid AND this action/step: a key minted for
  // one action must not replay/confuse another.
  const keyParts = decision.planKey.split(':');
  const expectedTail = String(decision.dunningStep ?? '-');
  if (
    keyParts.length !== 6 ||
    keyParts[0] !== 'renewal-plan' ||
    keyParts[1] !== 'v1' ||
    keyParts[2] !== encodeURIComponent(decision.uid) ||
    keyParts[3].length === 0 ||
    keyParts[4] !== decision.action ||
    keyParts[5] !== expectedTail
  ) {
    return refuse(['plan-key-mismatch']);
  }
  if (stateSnap!.appliedPlanKeys.includes(decision.planKey)) {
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
  const nextSubscriptions: Record<string, SandboxRenewalSubscription> = Object.assign(
    Object.create(null),
    stateSnap!.subscriptions,
    { [sub.uid]: nextSub }
  );
  const nextState: SandboxRenewalState = {
    subscriptions: nextSubscriptions,
    appliedPlanKeys: [...stateSnap!.appliedPlanKeys, decision.planKey],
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
  const mode = input && typeof input === 'object' ? { ...input }.mode : undefined;
  const decision = planSubscriptionRenewal(input);
  return applyRenewalPlanDecision(state, decision, { mode });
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
  const opts =
    options && typeof options === 'object' ? { ...options } : {};
  for (const decision of Array.isArray(decisions) ? [...decisions] : []) {
    const applied = applyRenewalPlanDecision(current, decision, opts);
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

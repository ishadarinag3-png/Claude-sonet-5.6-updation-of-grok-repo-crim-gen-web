import { getSeedPlan, type PlanConfig } from './plans';
import type { SubscriptionRecord } from './entitlements';

/**
 * Sandbox subscription lifecycle policy (PREVIEW defaults).
 *
 * OWNER POLICY DECISIONS STILL REQUIRED before live use — these numbers are
 * configurable preview defaults, NOT owner-approved commercial policy:
 * trial length, past_due grace cap, extra org seats, upgrade proration,
 * downgrade timing, and grandfathering of plan versions. Payments remain
 * OFF; nothing here can charge anyone. Invalid policy values fail closed
 * to the preview defaults (never to unlimited).
 */
export interface LifecyclePolicy {
  mode: 'preview';
  ownerApproved: false;
  trialDays: number;
  pastDueGraceDays: number;
  maxExtraOrgSeats: number;
}

export const PREVIEW_LIFECYCLE_POLICY: LifecyclePolicy = {
  mode: 'preview',
  ownerApproved: false,
  trialDays: 30,
  pastDueGraceDays: 7,
  maxExtraOrgSeats: 20,
};

export type LifecyclePolicyOverrides = Partial<
  Pick<LifecyclePolicy, 'trialDays' | 'pastDueGraceDays' | 'maxExtraOrgSeats'>
>;

const DAY_MS = 86_400_000;

function boundedDays(value: number | undefined, fallback: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : fallback;
}

export function resolveLifecyclePolicy(overrides?: LifecyclePolicyOverrides): LifecyclePolicy {
  return {
    ...PREVIEW_LIFECYCLE_POLICY,
    trialDays: boundedDays(overrides?.trialDays, PREVIEW_LIFECYCLE_POLICY.trialDays, 90),
    pastDueGraceDays: boundedDays(
      overrides?.pastDueGraceDays,
      PREVIEW_LIFECYCLE_POLICY.pastDueGraceDays,
      90
    ),
    maxExtraOrgSeats: boundedDays(
      overrides?.maxExtraOrgSeats,
      PREVIEW_LIFECYCLE_POLICY.maxExtraOrgSeats,
      500
    ),
  };
}

/** Latest instant a trial may grant access, regardless of record period end. */
export function trialAccessEndsAt(periodStartMs: number, policy: LifecyclePolicy): number {
  return periodStartMs + policy.trialDays * DAY_MS;
}

/** Latest instant past_due grace may grant access (cap, not entitlement). */
export function pastDueGraceCapAt(periodEndMs: number, policy: LifecyclePolicy): number {
  return periodEndMs + policy.pastDueGraceDays * DAY_MS;
}

export interface PlanMigrationDecision {
  effective: 'immediate' | 'period-end' | 'none' | 'rejected';
  effectiveAt: string | null;
  reason: string;
}

function monthlyPaise(plan: PlanConfig): number {
  return plan.prices.find((p) => p.interval === 'month')?.amountPaise ?? 0;
}

/**
 * Preview migration rules: upgrade immediate, downgrade and same-plan
 * version bumps grandfathered to period end, archived target rejected.
 * Proration/refund treatment is an owner policy decision, not modelled.
 */
export function planMigrationDecision(
  current: SubscriptionRecord,
  target: PlanConfig,
  now: Date,
  currentPlan?: PlanConfig
): PlanMigrationDecision {
  if (target.status === 'archived') {
    return { effective: 'rejected', effectiveAt: null, reason: 'Target plan is archived.' };
  }
  if (target.id === current.planId && target.version === current.planVersion) {
    return { effective: 'none', effectiveAt: null, reason: 'Already on this plan version.' };
  }
  const periodEnd = current.currentPeriodEnd;
  if (target.id === current.planId) {
    return {
      effective: 'period-end',
      effectiveAt: periodEnd,
      reason: 'Plan version change grandfathers current terms until period end (preview).',
    };
  }
  const resolvedCurrent = currentPlan ?? getSeedPlan(current.planId);
  const currentPrice = resolvedCurrent ? monthlyPaise(resolvedCurrent) : null;
  if (currentPrice !== null && monthlyPaise(target) < currentPrice) {
    return {
      effective: 'period-end',
      effectiveAt: periodEnd,
      reason: 'Downgrade takes effect at period end (preview; proration undecided).',
    };
  }
  void now;
  return {
    effective: 'immediate',
    effectiveAt: now.toISOString(),
    reason: 'Upgrade applies immediately (preview; proration undecided).',
  };
}

export interface OrgSeatEvaluation {
  allowed: boolean;
  seatLimit: number;
  reason: string;
}

/** Org seats: purchased seats bounded by included + preview extra cap. */
export function evaluateOrgSeats(
  plan: PlanConfig,
  sub: SubscriptionRecord,
  memberCount: number,
  overrides?: LifecyclePolicyOverrides
): OrgSeatEvaluation {
  const policy = resolveLifecyclePolicy(overrides);
  const maxLimit = plan.seatsIncluded + policy.maxExtraOrgSeats;
  const purchased = sub.seats ?? plan.seatsIncluded;
  if (!Number.isInteger(purchased) || purchased < 1) {
    return { allowed: false, seatLimit: plan.seatsIncluded, reason: 'Invalid seat count on subscription.' };
  }
  const seatLimit = Math.min(purchased, maxLimit);
  if (!Number.isInteger(memberCount) || memberCount < 1) {
    return { allowed: false, seatLimit, reason: 'Invalid member count.' };
  }
  return memberCount <= seatLimit
    ? { allowed: true, seatLimit, reason: 'Within seat limit.' }
    : { allowed: false, seatLimit, reason: `Member count exceeds seat limit ${seatLimit}.` };
}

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
  // Snapshot each override once; malformed/non-record overrides and stray
  // ownerApproved/mode claims never widen the preview policy.
  const raw: Record<string, unknown> =
    overrides && typeof overrides === 'object' ? { ...(overrides as object) } : {};
  return {
    ...PREVIEW_LIFECYCLE_POLICY,
    trialDays: boundedDays(raw.trialDays as number, PREVIEW_LIFECYCLE_POLICY.trialDays, 90),
    pastDueGraceDays: boundedDays(
      raw.pastDueGraceDays as number,
      PREVIEW_LIFECYCLE_POLICY.pastDueGraceDays,
      90
    ),
    maxExtraOrgSeats: boundedDays(
      raw.maxExtraOrgSeats as number,
      PREVIEW_LIFECYCLE_POLICY.maxExtraOrgSeats,
      500
    ),
  };
}

/** Cap instant: malformed start grants nothing; malformed days extend nothing. */
function capAt(startMs: number, days: unknown, maxDays: number): number {
  if (typeof startMs !== 'number' || !Number.isFinite(startMs)) return Number.NEGATIVE_INFINITY;
  const bounded = boundedDays(days as number, 0, maxDays);
  // boundedDays falls back to 0 only when invalid; a valid 0 also extends 0.
  return startMs + bounded * DAY_MS;
}

/** Latest instant a trial may grant access, regardless of record period end. */
export function trialAccessEndsAt(periodStartMs: number, policy: LifecyclePolicy): number {
  const days = policy && typeof policy === 'object' ? { ...policy }.trialDays : undefined;
  return capAt(periodStartMs, days, 90);
}

/** Latest instant past_due grace may grant access (cap, not entitlement). */
export function pastDueGraceCapAt(periodEndMs: number, policy: LifecyclePolicy): number {
  const days = policy && typeof policy === 'object' ? { ...policy }.pastDueGraceDays : undefined;
  return capAt(periodEndMs, days, 90);
}

export interface PlanMigrationDecision {
  effective: 'immediate' | 'period-end' | 'none' | 'rejected';
  effectiveAt: string | null;
  reason: string;
}

function monthlyPaise(plan: PlanConfig): number | null {
  if (!Array.isArray(plan.prices) || plan.prices.length > 64) return null;
  for (const price of plan.prices) {
    const snap = price && typeof price === 'object' ? { ...price } : null;
    if (snap?.interval === 'month') {
      return typeof snap.amountPaise === 'number' &&
        Number.isSafeInteger(snap.amountPaise) &&
        snap.amountPaise >= 0
        ? snap.amountPaise
        : null;
    }
  }
  return null;
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
function validIso(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value)) return false;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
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
  const rejected = (reason: string): PlanMigrationDecision => ({
    effective: 'rejected',
    effectiveAt: null,
    reason,
  });
  // Snapshot every judged field once (flipping getters cannot split
  // validation from the decision), and fail closed on malformed shapes.
  if (!current || typeof current !== 'object' || !target || typeof target !== 'object') {
    return rejected('Malformed subscription or target plan.');
  }
  const cur = { ...current };
  const tgt = { ...target };
  if (typeof cur.planId !== 'string' || cur.planId.length === 0 ||
      !Number.isSafeInteger(cur.planVersion) || cur.planVersion < 1 ||
      typeof tgt.id !== 'string' || tgt.id.length === 0 ||
      !Number.isSafeInteger(tgt.version) || tgt.version < 1) {
    return rejected('Malformed subscription or target plan.');
  }
  if (tgt.status === 'archived') {
    return rejected('Target plan is archived.');
  }
  if (tgt.status !== 'published') {
    return rejected('Target plan is not published.');
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    return rejected('Invalid evaluation instant.');
  }
  if (tgt.id === cur.planId && tgt.version === cur.planVersion) {
    return { effective: 'none', effectiveAt: null, reason: 'Already on this plan version.' };
  }
  const periodEnd = cur.currentPeriodEnd;
  if (tgt.id === cur.planId) {
    if (!validIso(periodEnd)) return rejected('Invalid current period end.');
    return {
      effective: 'period-end',
      effectiveAt: periodEnd,
      reason: 'Plan version change grandfathers current terms until period end (preview).',
    };
  }
  const resolvedCurrent =
    currentPlan && typeof currentPlan === 'object' ? { ...currentPlan } : getSeedPlan(cur.planId);
  if (!resolvedCurrent || resolvedCurrent.id !== cur.planId) {
    return rejected('Current plan is unknown; cannot classify migration.');
  }
  const currentPrice = monthlyPaise(resolvedCurrent);
  const targetPrice = monthlyPaise(tgt);
  if (currentPrice === null || targetPrice === null) {
    return rejected('Plan pricing is malformed; cannot classify migration.');
  }
  if (targetPrice < currentPrice) {
    if (!validIso(periodEnd)) return rejected('Invalid current period end.');
    return {
      effective: 'period-end',
      effectiveAt: periodEnd,
      reason: 'Downgrade takes effect at period end (preview; proration undecided).',
    };
  }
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
  const planSnap = plan && typeof plan === 'object' ? { ...plan } : null;
  const seatsIncluded = planSnap?.seatsIncluded;
  if (!Number.isSafeInteger(seatsIncluded) || (seatsIncluded as number) < 1 ||
      (seatsIncluded as number) > 100000) {
    return { allowed: false, seatLimit: 0, reason: 'Invalid plan seat allowance.' };
  }
  const policy = resolveLifecyclePolicy(overrides);
  const maxLimit = (seatsIncluded as number) + policy.maxExtraOrgSeats;
  const subSnap = sub && typeof sub === 'object' ? { ...sub } : null;
  const purchased: number = subSnap?.seats ?? (seatsIncluded as number);
  if (!Number.isSafeInteger(purchased) || purchased < 1 || purchased > 1000000) {
    return { allowed: false, seatLimit: seatsIncluded as number, reason: 'Invalid seat count on subscription.' };
  }
  const seatLimit = Math.min(purchased, maxLimit);
  if (!Number.isSafeInteger(memberCount) || memberCount < 1 || memberCount > 1000000) {
    return { allowed: false, seatLimit, reason: 'Invalid member count.' };
  }
  return memberCount <= seatLimit
    ? { allowed: true, seatLimit, reason: 'Within seat limit.' }
    : { allowed: false, seatLimit, reason: `Member count exceeds seat limit ${seatLimit}.` };
}

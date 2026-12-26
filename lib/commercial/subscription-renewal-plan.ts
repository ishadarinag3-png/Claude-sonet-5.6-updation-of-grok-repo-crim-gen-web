import type { BillingStatus } from './billing-state-machine';
import type { SubscriptionRecord, SubscriptionStatus } from './entitlements';
import {
  pastDueGraceCapAt,
  resolveLifecyclePolicy,
  trialAccessEndsAt,
  type LifecyclePolicyOverrides,
} from './subscription-lifecycle';

/**
 * Sandbox subscription renewal / expiry planner (PREVIEW, DRY-RUN ONLY).
 *
 * Pure, deterministic planning over the existing subscription-lifecycle
 * policy and billing-state shapes: given a subscription record and an
 * explicit `now`, it decides whether a renewal is due, whether the
 * subscription is inside its past-due grace window (and which dunning
 * step applies), or whether expiry should be planned. It performs NO
 * provider calls, NO persistence, NO network or clock access, and sends
 * no dunning messages — a decision is a plan for a future, separately
 * approved executor, never an action.
 *
 * Hard limits, on every output: `dryRun: true`, `chargeAttempted: false`,
 * `provider: 'off'`, `live: false`. `mode: 'live'` (and any unknown mode)
 * is refused; payments remain OFF. Dunning offsets, renewal lead time and
 * the grace cap are configurable preview defaults, NOT owner-approved
 * commercial policy. Invalid dates, ranges, states or schedules fail
 * closed as a `refused` decision rather than guessing.
 *
 * Plan keys are idempotent: the same subscription, period end, action and
 * dunning step always produce the same key, so a scheduler can dedupe
 * re-planning the same window. Decisions carry no evaluation timestamp,
 * so identical keys never hide differing content.
 */

export const RENEWAL_PLAN_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  paymentsOff: true,
  dryRunOnly: true,
  chargeAttempted: false,
  /** Preview dunning offsets in whole days after period end. */
  defaultDunningScheduleDays: [1, 3, 5],
  defaultRenewalLeadDays: 0,
} as const;

export type RenewalPlanMode = 'dry-run' | 'sandbox' | 'live';

export type RenewalPlanAction =
  | 'none'
  | 'renewal-due'
  | 'grace-period'
  | 'expire'
  | 'already-terminal'
  | 'refused';

export type RenewalPlanReason =
  | 'live-mode-refused'
  | 'unknown-mode'
  | 'invalid-now'
  | 'invalid-subscription'
  | 'invalid-period'
  | 'invalid-grace-end'
  | 'unknown-status'
  | 'invalid-renewal-lead'
  | 'invalid-dunning-schedule'
  | 'not-yet-due'
  | 'renewal-window-open'
  | 'cancel-at-period-end'
  | 'inside-grace'
  | 'grace-elapsed'
  | 'terminal'
  | 'paused'
  | 'incomplete';

export interface RenewalPlanSubscription extends Pick<
  SubscriptionRecord,
  | 'uid'
  | 'planId'
  | 'planVersion'
  | 'status'
  | 'currentPeriodStart'
  | 'currentPeriodEnd'
  | 'cancelAtPeriodEnd'
  | 'graceEndsAt'
> {
  /** Billing-coordinator state, when known; takes precedence over `status`. */
  billingStatus?: BillingStatus;
}

export interface RenewalPlanInput {
  subscription: RenewalPlanSubscription;
  /** Explicit evaluation instant (ISO timestamp or Date); never read from a clock. */
  now: string | Date;
  /** Only 'dry-run' (default) or 'sandbox'; 'live' is always refused. */
  mode?: RenewalPlanMode;
  policyOverrides?: LifecyclePolicyOverrides;
  /** Whole days before period end the renewal window opens (0–31, preview). */
  renewalLeadDays?: number;
  /** Strictly increasing dunning offsets in whole days after period end (0–90). */
  dunningScheduleDays?: readonly number[];
}

export interface RenewalPlanDecision {
  planKey: string;
  action: RenewalPlanAction;
  reasons: RenewalPlanReason[];
  mode: 'dry-run' | 'sandbox';
  dryRun: true;
  chargeAttempted: false;
  provider: 'off';
  live: false;
  uid: string | null;
  /** Instant the renewal window opens, when applicable. */
  dueAt: string | null;
  /** Capped grace-window end, when applicable. */
  graceEndsAt: string | null;
  /** Instant expiry should take effect, when applicable. */
  expiresAt: string | null;
  /** Latest instant access may continue under this plan. */
  accessUntil: string | null;
  /** 1-based dunning step for the current window, or null before step 1. */
  dunningStep: number | null;
  dunningStepKey: string | null;
  /** Next instant at which re-planning could change the decision. */
  nextActionAt: string | null;
}

const DAY_MS = 86_400_000;
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
  'paused',
];
const BILLING_STATUSES: readonly BillingStatus[] = [
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'grace',
  'suspended',
  'cancelled',
  'expired',
];

function parseIsoMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  // Reject impossible calendar dates that Date.parse would roll over.
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

const iso = (ms: number) => new Date(ms).toISOString();

function planKeyFor(
  uid: string | null,
  periodEndRaw: unknown,
  action: RenewalPlanAction,
  dunningStep: number | null,
  reasons: RenewalPlanReason[]
): string {
  const periodPart =
    typeof periodEndRaw === 'string' && periodEndRaw.length > 0
      ? encodeURIComponent(periodEndRaw.slice(0, 64))
      : 'unknown-period';
  const tail =
    action === 'refused' ? [...reasons].sort().join('+') : String(dunningStep ?? '-');
  return `renewal-plan:v1:${encodeURIComponent(uid ?? 'unknown')}:${periodPart}:${action}:${tail}`;
}

function decision(
  input: RenewalPlanInput,
  mode: 'dry-run' | 'sandbox',
  action: RenewalPlanAction,
  reasons: RenewalPlanReason[],
  fields: Partial<
    Pick<
      RenewalPlanDecision,
      'dueAt' | 'graceEndsAt' | 'expiresAt' | 'accessUntil' | 'dunningStep' | 'nextActionAt'
    >
  > = {}
): RenewalPlanDecision {
  const uid =
    typeof input.subscription?.uid === 'string' && input.subscription.uid.length > 0
      ? input.subscription.uid
      : null;
  const dunningStep = fields.dunningStep ?? null;
  return {
    planKey: planKeyFor(uid, input.subscription?.currentPeriodEnd, action, dunningStep, reasons),
    action,
    reasons,
    mode,
    dryRun: true,
    chargeAttempted: false,
    provider: 'off',
    live: false,
    uid,
    dueAt: fields.dueAt ?? null,
    graceEndsAt: fields.graceEndsAt ?? null,
    expiresAt: fields.expiresAt ?? null,
    accessUntil: fields.accessUntil ?? null,
    dunningStep,
    dunningStepKey: dunningStep === null ? null : `dunning-${dunningStep}`,
    nextActionAt: fields.nextActionAt ?? null,
  };
}

function validDunningSchedule(schedule: readonly number[]): boolean {
  if (schedule.length === 0 || schedule.length > 12) return false;
  let previous = -1;
  for (const offset of schedule) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 90 || offset <= previous) return false;
    previous = offset;
  }
  return true;
}

/** Current 1-based dunning step for `nowMs`, plus the next step instant. */
function dunningAt(
  periodEndMs: number,
  nowMs: number,
  schedule: readonly number[]
): { step: number | null; nextStepAtMs: number | null } {
  let step: number | null = null;
  let nextStepAtMs: number | null = null;
  schedule.forEach((offset, index) => {
    const atMs = periodEndMs + offset * DAY_MS;
    if (nowMs >= atMs) step = index + 1;
    else if (nextStepAtMs === null) nextStepAtMs = atMs;
  });
  return { step, nextStepAtMs };
}

/**
 * Plan one subscription's renewal/grace/expiry decision. Pure and
 * deterministic; never charges, persists, or notifies anyone.
 */
const RESERVED_UIDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export function planSubscriptionRenewal(rawInput: RenewalPlanInput): RenewalPlanDecision {
  // Snapshot input + subscription + schedule + overrides once: the uid /
  // plan key in the decision must be the values that were validated.
  const input: RenewalPlanInput =
    rawInput && typeof rawInput === 'object'
      ? {
          ...rawInput,
          subscription:
            rawInput.subscription && typeof rawInput.subscription === 'object'
              ? { ...rawInput.subscription }
              : rawInput.subscription,
          policyOverrides:
            rawInput.policyOverrides && typeof rawInput.policyOverrides === 'object'
              ? { ...rawInput.policyOverrides }
              : rawInput.policyOverrides,
          dunningScheduleDays: Array.isArray(rawInput.dunningScheduleDays)
            ? [...rawInput.dunningScheduleDays]
            : rawInput.dunningScheduleDays,
        }
      : ({} as RenewalPlanInput);
  const mode = input.mode === 'sandbox' ? 'sandbox' : 'dry-run';
  const refuse = (reasons: RenewalPlanReason[]) => decision(input, mode, 'refused', reasons);

  if (input.mode === 'live') return refuse(['live-mode-refused']);
  if (input.mode !== undefined && input.mode !== 'dry-run' && input.mode !== 'sandbox') {
    return refuse(['unknown-mode']);
  }

  const sub = input.subscription;
  if (
    !sub ||
    typeof sub.uid !== 'string' ||
    sub.uid.length === 0 ||
    sub.uid.length > 200 ||
    sub.uid.trim() !== sub.uid ||
    RESERVED_UIDS.has(sub.uid) ||
    typeof sub.planId !== 'string' ||
    sub.planId.length === 0 ||
    sub.planId.length > 64 ||
    !Number.isSafeInteger(sub.planVersion) ||
    sub.planVersion < 1 ||
    (sub.cancelAtPeriodEnd !== undefined && typeof sub.cancelAtPeriodEnd !== 'boolean')
  ) {
    return refuse(['invalid-subscription']);
  }
  if (!SUBSCRIPTION_STATUSES.includes(sub.status)) return refuse(['unknown-status']);
  if (sub.billingStatus !== undefined && !BILLING_STATUSES.includes(sub.billingStatus)) {
    return refuse(['unknown-status']);
  }

  const nowMs = parseIsoMs(input.now);
  if (nowMs === null) return refuse(['invalid-now']);
  const periodStartMs = parseIsoMs(sub.currentPeriodStart);
  const periodEndMs = parseIsoMs(sub.currentPeriodEnd);
  if (periodStartMs === null || periodEndMs === null || periodEndMs <= periodStartMs) {
    return refuse(['invalid-period']);
  }
  let claimedGraceMs: number | null = null;
  if (sub.graceEndsAt !== undefined) {
    claimedGraceMs = parseIsoMs(sub.graceEndsAt);
    if (claimedGraceMs === null || claimedGraceMs < periodStartMs) {
      return refuse(['invalid-grace-end']);
    }
  }

  const leadDays = input.renewalLeadDays ?? RENEWAL_PLAN_POLICY.defaultRenewalLeadDays;
  if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 31) {
    return refuse(['invalid-renewal-lead']);
  }
  const schedule = input.dunningScheduleDays ?? RENEWAL_PLAN_POLICY.defaultDunningScheduleDays;
  if (!Array.isArray(schedule) || !validDunningSchedule(schedule)) {
    return refuse(['invalid-dunning-schedule']);
  }

  const policy = resolveLifecyclePolicy(input.policyOverrides);
  const status: SubscriptionStatus | BillingStatus = sub.billingStatus ?? sub.status;

  if (status === 'cancelled' || status === 'expired') {
    return decision(input, mode, 'already-terminal', ['terminal'], {
      expiresAt: iso(periodEndMs),
      accessUntil: iso(periodEndMs),
    });
  }
  if (status === 'paused') {
    return decision(input, mode, 'none', ['paused'], { accessUntil: iso(periodEndMs) });
  }
  if (status === 'incomplete') {
    return decision(input, mode, 'none', ['incomplete']);
  }

  // Trial access is capped by preview policy, mirroring entitlements.
  const effectiveEndMs =
    status === 'trialing'
      ? Math.min(periodEndMs, trialAccessEndsAt(periodStartMs, policy))
      : periodEndMs;
  const graceCapMs = pastDueGraceCapAt(effectiveEndMs, policy);
  const graceEndsMs =
    claimedGraceMs === null ? graceCapMs : Math.min(claimedGraceMs, graceCapMs);

  if (sub.cancelAtPeriodEnd === true && status !== 'past_due' && status !== 'grace' && status !== 'suspended') {
    return nowMs >= effectiveEndMs
      ? decision(input, mode, 'expire', ['cancel-at-period-end'], {
          expiresAt: iso(effectiveEndMs),
          accessUntil: iso(effectiveEndMs),
        })
      : decision(input, mode, 'none', ['cancel-at-period-end'], {
          expiresAt: iso(effectiveEndMs),
          accessUntil: iso(effectiveEndMs),
          nextActionAt: iso(effectiveEndMs),
        });
  }

  if (status === 'past_due' || status === 'grace' || status === 'suspended') {
    if (nowMs >= graceEndsMs) {
      return decision(input, mode, 'expire', ['grace-elapsed'], {
        dueAt: iso(effectiveEndMs),
        graceEndsAt: iso(graceEndsMs),
        expiresAt: iso(graceEndsMs),
        accessUntil: iso(graceEndsMs),
      });
    }
    const { step, nextStepAtMs } = dunningAt(effectiveEndMs, nowMs, schedule);
    const nextMs =
      nextStepAtMs === null ? graceEndsMs : Math.min(nextStepAtMs, graceEndsMs);
    return decision(input, mode, 'grace-period', ['inside-grace'], {
      dueAt: iso(effectiveEndMs),
      graceEndsAt: iso(graceEndsMs),
      expiresAt: iso(graceEndsMs),
      accessUntil: iso(graceEndsMs),
      dunningStep: step,
      nextActionAt: iso(nextMs),
    });
  }

  // trialing / active
  const dueMs = effectiveEndMs - leadDays * DAY_MS;
  if (nowMs < dueMs) {
    return decision(input, mode, 'none', ['not-yet-due'], {
      dueAt: iso(dueMs),
      graceEndsAt: iso(graceEndsMs),
      expiresAt: iso(graceEndsMs),
      accessUntil: iso(effectiveEndMs),
      nextActionAt: iso(dueMs),
    });
  }
  if (nowMs >= graceEndsMs) {
    // Period ended and the whole grace window passed with no payment
    // recorded on the record: plan expiry, never a charge.
    return decision(input, mode, 'expire', ['grace-elapsed'], {
      dueAt: iso(dueMs),
      graceEndsAt: iso(graceEndsMs),
      expiresAt: iso(graceEndsMs),
      accessUntil: iso(graceEndsMs),
    });
  }
  const { step, nextStepAtMs } =
    nowMs >= effectiveEndMs
      ? dunningAt(effectiveEndMs, nowMs, schedule)
      : { step: null, nextStepAtMs: null };
  return decision(input, mode, 'renewal-due', ['renewal-window-open'], {
    dueAt: iso(dueMs),
    graceEndsAt: iso(graceEndsMs),
    expiresAt: iso(graceEndsMs),
    accessUntil: iso(graceEndsMs),
    dunningStep: step,
    nextActionAt: iso(
      nowMs < effectiveEndMs
        ? effectiveEndMs
        : nextStepAtMs === null
          ? graceEndsMs
          : Math.min(nextStepAtMs, graceEndsMs)
    ),
  });
}

/**
 * Plan a batch deterministically: identical plan keys are deduped and the
 * result is sorted by next action instant, then plan key, regardless of
 * input order. Refused decisions are included, never silently dropped.
 */
export function planSubscriptionRenewals(
  inputs: readonly RenewalPlanInput[]
): RenewalPlanDecision[] {
  if (!Array.isArray(inputs)) return [];
  const byKey = new Map<string, RenewalPlanDecision>();
  for (const input of [...inputs]) {
    const planned = planSubscriptionRenewal(input);
    if (!byKey.has(planned.planKey)) byKey.set(planned.planKey, planned);
  }
  return [...byKey.values()].sort((a, b) => {
    const aNext = a.nextActionAt ?? a.expiresAt ?? '';
    const bNext = b.nextActionAt ?? b.expiresAt ?? '';
    if (aNext !== bNext) return aNext < bNext ? -1 : 1;
    return a.planKey < b.planKey ? -1 : a.planKey > b.planKey ? 1 : 0;
  });
}

import { FEATURE_KEYS, creditCostForFeature, type FeatureKey } from './features';
import {
  FREE_PLAN,
  cheapestPlanForFeature,
  getSeedPlan,
  type PlanConfig,
  type PlanId,
  type PlanQuotas,
} from './plans';
import {
  pastDueGraceCapAt,
  resolveLifecyclePolicy,
  trialAccessEndsAt,
  type LifecyclePolicyOverrides,
} from './subscription-lifecycle';

/**
 * Server-side entitlement resolution (pure logic).
 *
 * Authoritative subscription state will live in Firestore, written only by a
 * trusted server process (never by clients; see firestore.rules). Until that
 * store is wired, callers resolve to the free plan, except the verified sole
 * owner who bypasses plan limits for administration/testing. Deny by
 * default: unknown/expired/paused subscriptions fall back to free features.
 */

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired'
  | 'paused';

export interface SubscriptionRecord {
  uid: string;
  planId: PlanId;
  planVersion: number;
  status: SubscriptionStatus;
  currentPeriodStart: string; // ISO timestamp
  currentPeriodEnd: string; // ISO timestamp
  cancelAtPeriodEnd?: boolean;
  /** End of failed-payment grace window for past_due subscriptions. */
  graceEndsAt?: string;
  orgId?: string;
  seats?: number;
}

export interface EntitlementCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTimeSeconds?: number;
  /** Token `iat`, epoch seconds. */
  issuedAtSeconds?: number;
  ownerClaim?: unknown;
  secondFactor?: string;
  signInProvider?: string;
}

export type EntitlementSource = 'owner' | 'subscription' | 'free-default' | 'free-fallback';

export interface EntitlementSnapshot {
  uid: string;
  planId: PlanId;
  planVersion: number;
  status: SubscriptionStatus | 'free' | 'owner';
  source: EntitlementSource;
  isOwner: boolean;
  features: FeatureKey[];
  /** null quota value = unlimited (owner only). */
  quotas: { [K in keyof PlanQuotas]: number | null };
  validUntil: string | null;
  orgId: string | null;
}

export class EntitlementError extends Error {
  readonly status = 403;
  readonly code: 'ENTITLEMENT_REQUIRED' | 'INSUFFICIENT_CREDITS';
  readonly feature: FeatureKey;
  readonly upgradePlanId?: PlanId;

  constructor(
    code: EntitlementError['code'],
    feature: FeatureKey,
    message: string,
    upgradePlanId?: PlanId
  ) {
    super(message);
    this.name = 'EntitlementError';
    this.code = code;
    this.feature = feature;
    this.upgradePlanId = upgradePlanId;
  }
}

function snapshotFromPlan(
  caller: EntitlementCaller,
  plan: PlanConfig,
  source: EntitlementSource,
  status: EntitlementSnapshot['status'],
  validUntil: string | null,
  orgId: string | null = null
): EntitlementSnapshot {
  return {
    uid: caller.uid,
    planId: plan.id,
    planVersion: plan.version,
    status,
    source,
    isOwner: false,
    features: [...plan.features],
    quotas: { ...plan.quotas },
    validUntil,
    orgId,
  };
}

function freeSnapshot(
  caller: EntitlementCaller,
  source: 'free-default' | 'free-fallback'
): EntitlementSnapshot {
  return snapshotFromPlan(caller, FREE_PLAN, source, 'free', null);
}

function parseTime(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface ResolveEntitlementOptions {
  ownerEmail: string;
  subscription?: SubscriptionRecord | null;
  /** Plan lookup override (e.g. versioned Firestore plans). Defaults to seeds. */
  getPlan?: (id: string, version?: number) => PlanConfig | undefined;
  now?: Date;
  /** Preview lifecycle caps; owner policy approval still required for live. */
  lifecyclePolicy?: LifecyclePolicyOverrides;
  /** False denies owner bypass (identity hardening); undefined = legacy email check. */
  ownerIdentityVerified?: boolean;
}

export function resolveEntitlement(
  caller: EntitlementCaller,
  options: ResolveEntitlementOptions
): EntitlementSnapshot {
  const nowMs = (options.now ?? new Date()).getTime();

  if (
    // Only explicit true (or legacy undefined) counts as verified: a
    // non-boolean flag ('false', 0, 1, null) must never grant owner.
    (options.ownerIdentityVerified === undefined ||
      options.ownerIdentityVerified === true) &&
    caller.emailVerified === true &&
    typeof caller.email === 'string' &&
    typeof options.ownerEmail === 'string' &&
    caller.email.trim().toLowerCase() === options.ownerEmail.trim().toLowerCase()
  ) {
    return {
      uid: caller.uid,
      planId: 'institutional',
      planVersion: getSeedPlan('institutional')?.version ?? 1,
      status: 'owner',
      source: 'owner',
      isOwner: true,
      features: [...FEATURE_KEYS],
      quotas: {
        aiCreditsPerMonth: null,
        draftingTemplates: null,
        researchFolders: null,
        judgmentSearchesPerDay: null,
        exportsPerMonth: null,
      },
      validUntil: null,
      orgId: null,
    };
  }

  const sub = options.subscription ?? null;
  if (!sub || sub.uid !== caller.uid) {
    return freeSnapshot(caller, sub ? 'free-fallback' : 'free-default');
  }

  const getPlan = options.getPlan ?? ((id: string) => getSeedPlan(id));
  const plan = getPlan(sub.planId, sub.planVersion);
  // A version mismatch must not silently grant current plan terms: the
  // subscriber bought a specific plan version, and an unknown/future
  // version is a data-integrity failure that falls back to free.
  if (!plan || plan.status === 'archived' || plan.version !== sub.planVersion) {
    return freeSnapshot(caller, 'free-fallback');
  }

  const periodStartMs = parseTime(sub.currentPeriodStart);
  const periodEndMs = parseTime(sub.currentPeriodEnd);
  // Future-dated, malformed or inverted periods grant nothing yet.
  if (
    periodStartMs === null ||
    periodEndMs === null ||
    periodStartMs > nowMs ||
    periodStartMs >= periodEndMs
  ) {
    return freeSnapshot(caller, 'free-fallback');
  }

  const policy = resolveLifecyclePolicy(options.lifecyclePolicy);
  switch (sub.status) {
    case 'trialing': {
      // Trial access is capped from period start; a record claiming a
      // year-long trial grants only the preview policy window.
      const trialEndMs = Math.min(periodEndMs, trialAccessEndsAt(periodStartMs, policy));
      return trialEndMs > nowMs
        ? snapshotFromPlan(caller, plan, 'subscription', 'trialing', new Date(trialEndMs).toISOString(), sub.orgId ?? null)
        : freeSnapshot(caller, 'free-fallback');
    }
    case 'active':
      return periodEndMs > nowMs
        ? snapshotFromPlan(caller, plan, 'subscription', sub.status, sub.currentPeriodEnd, sub.orgId ?? null)
        : freeSnapshot(caller, 'free-fallback');
    case 'cancelled':
      // Access continues until the paid period ends.
      return periodEndMs > nowMs
        ? snapshotFromPlan(caller, plan, 'subscription', 'cancelled', sub.currentPeriodEnd, sub.orgId ?? null)
        : freeSnapshot(caller, 'free-fallback');
    case 'past_due': {
      // Grace is capped by preview policy: a record-driven graceEndsAt
      // years ahead must not grant indefinite paid access.
      const claimedGraceMs = parseTime(sub.graceEndsAt) ?? periodEndMs;
      const graceEndMs = Math.min(claimedGraceMs, pastDueGraceCapAt(periodEndMs, policy));
      return graceEndMs > nowMs
        ? snapshotFromPlan(
            caller,
            plan,
            'subscription',
            'past_due',
            new Date(graceEndMs).toISOString(),
            sub.orgId ?? null
          )
        : freeSnapshot(caller, 'free-fallback');
    }
    case 'expired':
    case 'paused':
    default:
      return freeSnapshot(caller, 'free-fallback');
  }
}

export function hasFeature(snapshot: EntitlementSnapshot, feature: FeatureKey): boolean {
  return Array.isArray(snapshot?.features) && snapshot.features.includes(feature);
}

/**
 * Throws EntitlementError (403) when the snapshot does not grant the feature
 * or the feature's credit cost exceeds the whole monthly allowance. Actual
 * remaining-balance enforcement is the usage ledger's job at reserve time.
 */
export function requireEntitlement(
  snapshot: EntitlementSnapshot,
  feature: FeatureKey,
  quotaCost: number = creditCostForFeature(feature)
): EntitlementSnapshot {
  if (!hasFeature(snapshot, feature)) {
    throw new EntitlementError(
      'ENTITLEMENT_REQUIRED',
      feature,
      `Your current plan (${snapshot.planId}) does not include this feature.`,
      cheapestPlanForFeature(feature)
    );
  }
  if (!Number.isInteger(quotaCost) || quotaCost < 0) {
    // NaN/negative/fractional costs must fail closed: NaN comparisons are
    // always false and would otherwise bypass the credit check entirely.
    throw new EntitlementError(
      'INSUFFICIENT_CREDITS',
      feature,
      'Invalid AI credit cost for this feature.',
      cheapestPlanForFeature(feature)
    );
  }
  const allowance = snapshot.quotas?.aiCreditsPerMonth;
  if (
    quotaCost > 0 &&
    allowance !== null &&
    // A bogus allowance (undefined, string, NaN, negative) must fail
    // closed: comparisons against it are false and would otherwise
    // bypass the credit check entirely.
    (typeof allowance !== 'number' ||
      !Number.isFinite(allowance) ||
      allowance < 0 ||
      quotaCost > allowance)
  ) {
    throw new EntitlementError(
      'INSUFFICIENT_CREDITS',
      feature,
      `This feature costs ${quotaCost} AI credits, above your plan allowance of ${allowance} per month.`,
      cheapestPlanForFeature(feature)
    );
  }
  return snapshot;
}

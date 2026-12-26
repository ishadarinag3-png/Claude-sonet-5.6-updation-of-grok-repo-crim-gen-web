import { FEATURE_KEYS, creditCostForFeature, isFeatureKey, type FeatureKey } from './features';
import {
  FREE_PLAN,
  cheapestPlanForFeature,
  getSeedPlan,
  validatePlanConfig,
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
    // Status/code/feature are the denial contract: not caller-rewritable.
    Object.freeze(this);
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

const ISO_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function parseTime(value: unknown): number | null {
  // Only strict ISO timestamps with a zone declare a period: loose
  // strings ('Jan 1 2027'), non-strings and impossible dates grant nothing.
  if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value)) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
    ? parsed
    : null;
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Snapshot a plan declaration exactly once (nested copies included) so
 * validation and the grant read the same values: flipping getters
 * cannot validate as one plan and grant another. Throwing getters or
 * malformed shapes snapshot to null and fall back to free.
 */
function snapshotPlan(plan: unknown): PlanConfig | null {
  try {
    if (!isRecordValue(plan)) return null;
    const text = (value: unknown): unknown =>
      isRecordValue(value) ? { en: value.en, pa: value.pa, hi: value.hi } : value;
    const prices = plan.prices;
    const features = plan.features;
    const quotas = plan.quotas;
    return {
      id: plan.id,
      version: plan.version,
      status: plan.status,
      name: text(plan.name),
      tagline: text(plan.tagline),
      prices: Array.isArray(prices)
        ? prices.map((price) =>
            isRecordValue(price)
              ? {
                  currency: price.currency,
                  interval: price.interval,
                  taxInclusive: price.taxInclusive,
                  amountPaise: price.amountPaise,
                }
              : price
          )
        : prices,
      trialDays: plan.trialDays,
      seatsIncluded: plan.seatsIncluded,
      features: Array.isArray(features) ? [...features] : features,
      quotas: isRecordValue(quotas) ? { ...quotas } : quotas,
      visibility: plan.visibility,
    } as PlanConfig;
  } catch {
    return null;
  }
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
  // Snapshot caller/options exactly once, inside a guard: flipping
  // getters cannot verify as the owner and resolve as someone else
  // (or vice versa), and throwing getters/proxies fall back to free
  // instead of throwing. Malformed uid resolves as an empty uid.
  let uid = '';
  let email: unknown;
  let emailVerified: unknown;
  let ownerEmail: unknown;
  let ownerIdentityVerified: unknown;
  let subscription: unknown;
  let getPlanOption: unknown;
  let lifecyclePolicy: LifecyclePolicyOverrides | undefined;
  let nowMs = Number.NaN;
  try {
    const c: Record<string, unknown> = isRecordValue(caller) ? caller : {};
    const o: Record<string, unknown> = isRecordValue(options) ? options : {};
    uid = typeof c.uid === 'string' && c.uid.trim() ? c.uid : '';
    email = c.email;
    emailVerified = c.emailVerified;
    ownerEmail = o.ownerEmail;
    ownerIdentityVerified = o.ownerIdentityVerified;
    subscription = o.subscription;
    getPlanOption = o.getPlan;
    lifecyclePolicy = o.lifecyclePolicy as LifecyclePolicyOverrides | undefined;
    const now = o.now;
    nowMs =
      now === undefined ? Date.now() : now instanceof Date ? now.getTime() : Number.NaN;
  } catch {
    return freeSnapshot({ uid } as EntitlementCaller, 'free-fallback');
  }
  const callerSnap = { uid } as EntitlementCaller;

  // Bound before trim/lowercase/regex: an oversized declaration can
  // never be a real mailbox and must not be scanned whole.
  const normalizedEmail =
    typeof email === 'string' && email.length <= 320 ? email.trim().toLowerCase() : '';
  const normalizedOwner =
    typeof ownerEmail === 'string' && ownerEmail.length <= 320
      ? ownerEmail.trim().toLowerCase()
      : '';
  if (
    // Only explicit true (or legacy undefined) counts as verified: a
    // non-boolean flag ('false', 0, 1, null) must never grant owner.
    // Blank or non-email declarations never match each other into owner.
    (ownerIdentityVerified === undefined || ownerIdentityVerified === true) &&
    emailVerified === true &&
    uid !== '' &&
    /^[^\s@]+@[^\s@]+$/.test(normalizedEmail) &&
    normalizedEmail === normalizedOwner
  ) {
    return {
      uid,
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

  // Snapshot the subscription record exactly once, guarded.
  let sub: Record<string, unknown> | null = null;
  try {
    if (isRecordValue(subscription)) {
      sub = {
        uid: subscription.uid,
        planId: subscription.planId,
        planVersion: subscription.planVersion,
        status: subscription.status,
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
        graceEndsAt: subscription.graceEndsAt,
        orgId: subscription.orgId,
      };
    }
  } catch {
    return freeSnapshot(callerSnap, 'free-fallback');
  }
  if (!sub || uid === '' || sub.uid !== uid) {
    const declared = subscription !== null && subscription !== undefined;
    return freeSnapshot(callerSnap, declared ? 'free-fallback' : 'free-default');
  }
  const orgId = typeof sub.orgId === 'string' && sub.orgId.trim() ? sub.orgId : null;

  let rawPlan: unknown;
  try {
    const getPlan =
      typeof getPlanOption === 'function'
        ? (getPlanOption as (id: string, version?: number) => PlanConfig | undefined)
        : (id: string) => getSeedPlan(id);
    rawPlan = getPlan(sub.planId as string, sub.planVersion as number);
  } catch {
    return freeSnapshot(callerSnap, 'free-fallback');
  }
  const plan = snapshotPlan(rawPlan);
  // A version mismatch must not silently grant current plan terms: the
  // subscriber bought a specific plan version, and an unknown/future
  // version is a data-integrity failure that falls back to free. The
  // returned plan must also be the declared plan, published, and a
  // fully valid declaration (bogus features/quotas/prices grant free).
  if (
    !plan ||
    plan.id !== sub.planId ||
    plan.status !== 'published' ||
    plan.version !== sub.planVersion ||
    validatePlanConfig(plan).length > 0
  ) {
    return freeSnapshot(callerSnap, 'free-fallback');
  }

  const periodStartMs = parseTime(sub.currentPeriodStart);
  const periodEndMs = parseTime(sub.currentPeriodEnd);
  const periodEndIso = sub.currentPeriodEnd as string;
  // Future-dated, malformed or inverted periods grant nothing yet; a
  // malformed clock (NaN) grants nothing either.
  if (
    periodStartMs === null ||
    periodEndMs === null ||
    !Number.isFinite(nowMs) ||
    periodStartMs > nowMs ||
    periodStartMs >= periodEndMs
  ) {
    return freeSnapshot(callerSnap, 'free-fallback');
  }

  let policy;
  try {
    policy = resolveLifecyclePolicy(lifecyclePolicy);
  } catch {
    policy = resolveLifecyclePolicy(undefined);
  }
  switch (sub.status) {
    case 'trialing': {
      // Trial access is capped from period start; a record claiming a
      // year-long trial grants only the preview policy window.
      const trialEndMs = Math.min(periodEndMs, trialAccessEndsAt(periodStartMs, policy));
      return trialEndMs > nowMs
        ? snapshotFromPlan(
            callerSnap,
            plan,
            'subscription',
            'trialing',
            new Date(trialEndMs).toISOString(),
            orgId
          )
        : freeSnapshot(callerSnap, 'free-fallback');
    }
    case 'active':
      return periodEndMs > nowMs
        ? snapshotFromPlan(callerSnap, plan, 'subscription', 'active', periodEndIso, orgId)
        : freeSnapshot(callerSnap, 'free-fallback');
    case 'cancelled':
      // Access continues until the paid period ends.
      return periodEndMs > nowMs
        ? snapshotFromPlan(callerSnap, plan, 'subscription', 'cancelled', periodEndIso, orgId)
        : freeSnapshot(callerSnap, 'free-fallback');
    case 'past_due': {
      // Grace is capped by preview policy: a record-driven graceEndsAt
      // years ahead must not grant indefinite paid access.
      const claimedGraceMs = parseTime(sub.graceEndsAt) ?? periodEndMs;
      const graceEndMs = Math.min(claimedGraceMs, pastDueGraceCapAt(periodEndMs, policy));
      return graceEndMs > nowMs
        ? snapshotFromPlan(
            callerSnap,
            plan,
            'subscription',
            'past_due',
            new Date(graceEndMs).toISOString(),
            orgId
          )
        : freeSnapshot(callerSnap, 'free-fallback');
    }
    case 'expired':
    case 'paused':
    default:
      return freeSnapshot(callerSnap, 'free-fallback');
  }
}

export function hasFeature(snapshot: EntitlementSnapshot, feature: FeatureKey): boolean {
  // A bogus feature key never matches, even if a malformed snapshot
  // declares it; flipping/throwing features getters deny, never throw.
  if (!isFeatureKey(feature)) return false;
  try {
    const features =
      snapshot && typeof snapshot === 'object'
        ? (snapshot as unknown as Record<string, unknown>).features
        : undefined;
    return Array.isArray(features) && [...features].includes(feature);
  } catch {
    return false;
  }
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
  // Snapshot the grant-relevant fields exactly once, guarded: flipping
  // getters cannot pass one check and read differently in the next,
  // and a null/throwing snapshot denies with EntitlementError.
  let features: unknown;
  let quotas: unknown;
  let planId: unknown;
  try {
    const snap =
      snapshot && typeof snapshot === 'object'
        ? (snapshot as unknown as Record<string, unknown>)
        : {};
    features = snap.features;
    quotas = snap.quotas;
    planId = snap.planId;
  } catch {
    features = undefined;
    quotas = undefined;
    planId = undefined;
  }
  const granted =
    isFeatureKey(feature) && Array.isArray(features) && [...features].includes(feature);
  if (!granted) {
    throw new EntitlementError(
      'ENTITLEMENT_REQUIRED',
      feature,
      `Your current plan (${typeof planId === 'string' ? planId : 'free'}) does not include this feature.`,
      cheapestPlanForFeature(feature)
    );
  }
  if (!Number.isSafeInteger(quotaCost) || quotaCost < 0) {
    // NaN/negative/fractional costs must fail closed: NaN comparisons are
    // always false and would otherwise bypass the credit check entirely.
    throw new EntitlementError(
      'INSUFFICIENT_CREDITS',
      feature,
      'Invalid AI credit cost for this feature.',
      cheapestPlanForFeature(feature)
    );
  }
  let allowance: unknown;
  try {
    allowance = isRecordValue(quotas) ? quotas.aiCreditsPerMonth : undefined;
  } catch {
    allowance = undefined;
  }
  if (
    quotaCost > 0 &&
    allowance !== null &&
    // A bogus allowance (undefined, string, NaN, negative, fractional)
    // must fail closed: comparisons against it are false and would
    // otherwise bypass the credit check entirely. Only null (owner)
    // is unlimited.
    (!Number.isSafeInteger(allowance) ||
      (allowance as number) < 0 ||
      quotaCost > (allowance as number))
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

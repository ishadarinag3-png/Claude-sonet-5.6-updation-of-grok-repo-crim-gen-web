import { ACADEMY_IDENTITY } from '@/lib/env';
import { creditCostForFeature, type FeatureKey } from './features';
import {
  DurableStoreUnavailableError,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from './durable-store.server';
import { FREE_PLAN } from './plans';
import {
  requireEntitlement,
  resolveEntitlement,
  type EntitlementCaller,
  type EntitlementSnapshot,
  type SubscriptionRecord,
} from './entitlements';

/**
 * Server entitlement resolution.
 *
 * Subscription state comes from the entitlement/quota store boundary
 * (./durable-store.server). No durable adapter is wired yet, so:
 * - development/test resolve through the in-memory store (empty by
 *   default: non-owners resolve to the free plan);
 * - production fails closed for paid / AI-quota features with
 *   DurableStoreUnavailableError (503) instead of silently treating a
 *   paying caller as free or enforcing quota from per-instance memory;
 * - free-plan features and the verified sole owner keep working in
 *   production preview, because neither grants paid access or spends AI
 *   credits.
 * Nothing here enables payments or external AI.
 */
export type SubscriptionLookup = (
  uid: string
) => Promise<SubscriptionRecord | null> | SubscriptionRecord | null;

export interface EntitlementResolutionOptions {
  /** Explicit lookup override (tests / future durable adapter). */
  lookup?: SubscriptionLookup;
  /** Explicit store override; production requires a durable store. */
  store?: EntitlementQuotaStore;
  env?: Record<string, string | undefined>;
  now?: Date;
}

function isVerifiedOwner(caller: EntitlementCaller): boolean {
  return (
    caller.emailVerified &&
    caller.email.trim().toLowerCase() ===
      ACADEMY_IDENTITY.soleOwnerEmail.trim().toLowerCase()
  );
}

function storeFor(options: EntitlementResolutionOptions): EntitlementQuotaStore {
  if (options.store) {
    const env = options.env ?? process.env;
    if (env.NODE_ENV === 'production' && !options.store.durable) {
      throw new DurableStoreUnavailableError(
        'In-memory entitlement/quota store is development/test only; production requires a durable store.'
      );
    }
    return options.store;
  }
  return resolveEntitlementQuotaStore({ env: options.env });
}

function freeFeature(feature: FeatureKey): boolean {
  return FREE_PLAN.features.includes(feature);
}

export async function resolveEntitlementForCaller(
  caller: EntitlementCaller,
  lookupOrOptions?: SubscriptionLookup | EntitlementResolutionOptions,
  now: Date = new Date()
): Promise<EntitlementSnapshot> {
  const options: EntitlementResolutionOptions =
    typeof lookupOrOptions === 'function'
      ? { lookup: lookupOrOptions, now }
      : { ...lookupOrOptions, now: lookupOrOptions?.now ?? now };

  // Owner bypass never depends on subscription state.
  if (isVerifiedOwner(caller)) {
    return resolveEntitlement(caller, {
      ownerEmail: ACADEMY_IDENTITY.soleOwnerEmail,
      subscription: null,
      now: options.now,
    });
  }

  let subscription: SubscriptionRecord | null;
  if (options.lookup) {
    subscription = await options.lookup(caller.uid);
  } else {
    try {
      const store = storeFor(options);
      subscription = await store.getSubscription(caller.uid);
    } catch (error) {
      if (error instanceof DurableStoreUnavailableError) {
        // Production preview without a durable store: a free snapshot
        // grants no paid feature and no AI credits, so resolving free is
        // deny-by-default. Paid/quota gating below re-checks and throws
        // the 503 explicitly instead of a misleading plan denial.
        subscription = null;
      } else {
        throw error;
      }
    }
  }
  return resolveEntitlement(caller, {
    ownerEmail: ACADEMY_IDENTITY.soleOwnerEmail,
    subscription,
    now: options.now,
  });
}

/**
 * Throws EntitlementError (403) when the plan denies access, and
 * DurableStoreUnavailableError (503) in production when a paid or
 * credit-costing feature is requested but no durable store is configured.
 */
export async function requireEntitlementForCaller(
  caller: EntitlementCaller,
  feature: FeatureKey,
  quotaCost: number = creditCostForFeature(feature),
  lookupOrOptions?: SubscriptionLookup | EntitlementResolutionOptions
): Promise<EntitlementSnapshot> {
  const options: EntitlementResolutionOptions =
    typeof lookupOrOptions === 'function'
      ? { lookup: lookupOrOptions }
      : (lookupOrOptions ?? {});

  const needsDurableStore = quotaCost > 0 || !freeFeature(feature);
  if (needsDurableStore && !options.lookup && !isVerifiedOwner(caller)) {
    // Throws in production without an injected durable adapter; returns
    // the in-memory store in development/test.
    storeFor(options);
  }

  const snapshot = await resolveEntitlementForCaller(caller, options);
  return requireEntitlement(snapshot, feature, quotaCost);
}

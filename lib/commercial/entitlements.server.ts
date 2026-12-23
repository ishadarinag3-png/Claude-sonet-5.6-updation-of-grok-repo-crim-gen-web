import { ACADEMY_IDENTITY } from '@/lib/env';
import { creditCostForFeature, type FeatureKey } from './features';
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
 * No subscription store is wired yet (no Admin SDK / webhook in this repo),
 * so the default lookup returns null and every non-owner caller resolves to
 * the free plan. That is the safe preview behaviour: paid AI features are
 * denied by default, the verified sole owner bypasses, and nothing here
 * enables payments or external AI. When the Firestore subscription store
 * lands, pass a lookup that reads server-written records only.
 */
export type SubscriptionLookup = (
  uid: string
) => Promise<SubscriptionRecord | null> | SubscriptionRecord | null;

const noSubscriptionStore: SubscriptionLookup = () => null;

export async function resolveEntitlementForCaller(
  caller: EntitlementCaller,
  lookup: SubscriptionLookup = noSubscriptionStore,
  now: Date = new Date()
): Promise<EntitlementSnapshot> {
  const subscription = await lookup(caller.uid);
  return resolveEntitlement(caller, {
    ownerEmail: ACADEMY_IDENTITY.soleOwnerEmail,
    subscription,
    now,
  });
}

/** Throws EntitlementError (403, structured code) when access is denied. */
export async function requireEntitlementForCaller(
  caller: EntitlementCaller,
  feature: FeatureKey,
  quotaCost: number = creditCostForFeature(feature),
  lookup: SubscriptionLookup = noSubscriptionStore
): Promise<EntitlementSnapshot> {
  const snapshot = await resolveEntitlementForCaller(caller, lookup);
  return requireEntitlement(snapshot, feature, quotaCost);
}

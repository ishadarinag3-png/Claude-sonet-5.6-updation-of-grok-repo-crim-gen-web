import { withVerifiedUidApiRateLimit } from '@/lib/authenticated-api-rate-limit.server';
import { NextRequest } from 'next/server';
import {
  guardErrorToResponse,
  jsonNoStore,
  type VerifiedAiCaller,
} from '@/lib/ai-route-guard.server';
import { resolveEntitlementForCaller } from '@/lib/commercial/entitlements.server';
import { resolveCommercialMode } from '@/lib/commercial/plans';

/**
 * Returns the caller's own entitlement snapshot for UI paywall rendering.
 * Read-only; grants nothing. In preview mode non-owners resolve to free.
 */
async function handleGET(caller: VerifiedAiCaller) {
  try {
    const snapshot = await resolveEntitlementForCaller(caller);
    const commercial = resolveCommercialMode();
    return jsonNoStore({
      ok: true,
      commercialMode: commercial.mode,
      paymentsEnabled: commercial.paymentsEnabled,
      entitlement: snapshot,
    });
  } catch (error) {
    const guardResponse = guardErrorToResponse(error);
    if (guardResponse) return guardResponse;
    return jsonNoStore({ error: 'Unable to resolve entitlements.' }, { status: 503 });
  }
}

// Verified uid keys the rate limiter (lib/authenticated-api-rate-limit
// .server.ts); production fails closed without a durable shared store.
export async function GET(req: NextRequest) {
  return withVerifiedUidApiRateLimit(req, {}, (caller) => handleGET(caller));
}

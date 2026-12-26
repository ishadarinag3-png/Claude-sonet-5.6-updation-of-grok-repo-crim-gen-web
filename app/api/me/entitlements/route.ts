import { withVerifiedUidApiRateLimit } from '@/lib/authenticated-api-rate-limit.server';
import { NextRequest, NextResponse } from 'next/server';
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
      // No live provider is wired: an env request for live payments must
      // never report payments as enabled to the paywall UI (checkout
      // itself stays 503 PAYMENTS_DISABLED outside sandbox).
      paymentsEnabled: false,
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
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED' },
      {
        status: 405,
        headers: { 'Cache-Control': 'no-store, max-age=0', Allow: 'GET' },
      }
    );
  }
  return withVerifiedUidApiRateLimit(req, {}, (caller) => handleGET(caller));
}

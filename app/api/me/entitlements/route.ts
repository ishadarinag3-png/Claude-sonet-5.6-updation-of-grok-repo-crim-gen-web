import { NextRequest } from 'next/server';
import {
  guardErrorToResponse,
  jsonNoStore,
  requireVerifiedAiCaller,
} from '@/lib/ai-route-guard.server';
import { resolveEntitlementForCaller } from '@/lib/commercial/entitlements.server';
import { resolveCommercialMode } from '@/lib/commercial/plans';

/**
 * Returns the caller's own entitlement snapshot for UI paywall rendering.
 * Read-only; grants nothing. In preview mode non-owners resolve to free.
 */
export async function GET(req: NextRequest) {
  try {
    const caller = await requireVerifiedAiCaller(req);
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

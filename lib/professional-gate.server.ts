import type { NextResponse } from 'next/server';
import {
  guardErrorToResponse,
  jsonNoStore,
  requireAiEntitlement,
  requireSoleOwner,
  requireVerifiedAiCaller,
} from '@/lib/ai-route-guard.server';
import type { FeatureKey } from '@/lib/commercial/features';

/**
 * Professional-tool route gates (preview mode).
 * Returns a denial response, or null when the caller may proceed.
 * Owner gate: verified sole-owner token only.
 * Feature gate: verified caller + server-side entitlement (free plan grants
 * no professional features; verified sole owner bypasses). Neither gate
 * enables payments or external AI.
 */
export async function ownerGate(request: Request): Promise<NextResponse | null> {
  try {
    await requireSoleOwner(request);
    return null;
  } catch (error) {
    return guardErrorToResponse(error) ?? jsonNoStore({ ok: false, error: 'Owner verification failed.' }, { status: 503 });
  }
}

export async function featureGate(request: Request, feature: FeatureKey): Promise<NextResponse | null> {
  try {
    const caller = await requireVerifiedAiCaller(request);
    await requireAiEntitlement(caller, feature, 0);
    return null;
  } catch (error) {
    return guardErrorToResponse(error) ?? jsonNoStore({ ok: false, error: 'Entitlement verification failed.' }, { status: 503 });
  }
}

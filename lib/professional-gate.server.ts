import type { NextResponse } from 'next/server';
import {
  guardErrorToResponse,
  jsonNoStore,
  requireAiEntitlement,
  requireSoleOwner,
  requireVerifiedAiCaller,
} from '@/lib/ai-route-guard.server';
import {
  auditDescriptorForRequest,
  recordGovernanceAudit,
} from '@/lib/audit-wire.server';
import type { FeatureKey } from '@/lib/commercial/features';

/**
 * Professional-tool route gates (preview mode).
 * Returns a denial response, or null when the caller may proceed.
 * Owner gate: verified sole-owner token only.
 * Feature gate: verified caller + server-side entitlement (free plan grants
 * no professional features; verified sole owner bypasses). Neither gate
 * enables payments or external AI.
 *
 * Owner-gate checks are recorded on the tamper-evident audit hash
 * chain (lib/audit-wire.server.ts): a verified owner proceeds only
 * after the success entry appends — fail-closed, so production
 * without a durable audit adapter returns 503 here and the handler
 * never runs unaudited. Denied attempts append a denied entry with a
 * constant actor reference (never the presented token); if that
 * append fails the original denial still stands, since denial is
 * already the closed state.
 */
export async function ownerGate(request: Request): Promise<NextResponse | null> {
  let caller;
  try {
    caller = await requireSoleOwner(request);
  } catch (error) {
    const denial =
      guardErrorToResponse(error) ??
      jsonNoStore({ ok: false, error: 'Owner verification failed.' }, { status: 503 });
    try {
      await recordGovernanceAudit({
        ...auditDescriptorForRequest(request, 'unauthenticated-or-non-owner'),
        outcome: 'denied',
        metadata: {
          method: (request.method || 'GET').toUpperCase().slice(0, 16),
          status: denial.status,
        },
      });
    } catch {
      // Denial is already fail-closed; never convert it into access.
    }
    return denial;
  }
  try {
    await recordGovernanceAudit({
      ...auditDescriptorForRequest(request, caller.uid),
      outcome: 'success',
    });
  } catch {
    return jsonNoStore(
      {
        ok: false,
        error:
          'Governance audit log unavailable; owner route refused unaudited (fail-closed preview).',
        code: 'GOVERNANCE_AUDIT_UNAVAILABLE',
      },
      { status: 503 },
    );
  }
  return null;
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

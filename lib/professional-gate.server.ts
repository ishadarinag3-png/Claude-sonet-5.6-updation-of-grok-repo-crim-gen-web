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
import { isFeatureKey, type FeatureKey } from '@/lib/commercial/features';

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
function safeMethod(request: Request): string {
  try {
    const method: unknown = (request as { method?: unknown })?.method;
    return typeof method === 'string' && /^[A-Za-z]{1,16}$/.test(method)
      ? method.toUpperCase()
      : 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}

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
          method: safeMethod(request),
          status: Number.isSafeInteger(denial.status) ? denial.status : 503,
        },
      });
    } catch {
      // Denial is already fail-closed; never convert it into access.
    }
    return denial;
  }
  // A malformed caller declaration never proceeds, audited or not.
  const callerUid: unknown = (caller as { uid?: unknown })?.uid;
  if (typeof callerUid !== 'string' || !callerUid) {
    return jsonNoStore({ ok: false, error: 'Owner verification failed.' }, { status: 503 });
  }
  try {
    const entry: unknown = await recordGovernanceAudit({
      ...auditDescriptorForRequest(request, callerUid),
      outcome: 'success',
    });
    // Only a well-formed appended entry releases the handler: a bogus
    // resolution is not audit evidence.
    const e = entry as { outcome?: unknown; entryHash?: unknown; seq?: unknown } | null;
    if (!e || typeof e !== 'object' || e.outcome !== 'success' ||
        typeof e.entryHash !== 'string' || !/^[0-9a-f]{64}$/.test(e.entryHash) ||
        typeof e.seq !== 'number' || !Number.isSafeInteger(e.seq) || e.seq < 0) {
      throw new Error('malformed governance audit entry');
    }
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
  // A bogus feature kind is denied here, never resolved against plans.
  if (!isFeatureKey(feature)) {
    return jsonNoStore({ ok: false, error: 'Unknown professional feature.' }, { status: 403 });
  }
  try {
    const caller = await requireVerifiedAiCaller(request);
    await requireAiEntitlement(caller, feature, 0);
    return null;
  } catch (error) {
    return guardErrorToResponse(error) ?? jsonNoStore({ ok: false, error: 'Entitlement verification failed.' }, { status: 503 });
  }
}

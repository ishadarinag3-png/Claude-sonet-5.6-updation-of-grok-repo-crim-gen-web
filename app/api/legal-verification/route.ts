import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { ownerGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  canPersistToUnencryptedLocalStorage,
  canTransitionEditorialStage,
  evaluateBriefExportReadiness,
  validateFourPartVerification,
  validatePrecedentRelationship,
  validatePrecedentTreatment,
  type BriefCandidateItem,
  type EditorialStage,
  type FourPartVerificationRecord,
  type OfflineStorageRecordType,
  type PrecedentRelationshipInput,
} from '@/lib/legal-verification';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handlePOST(request: NextRequest) {
  const denied = await ownerGate(request); if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Malformed JSON body.'] },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  try {
  if (action === 'validate_four_part') {
    const res = validateFourPartVerification(
      body.verification as Partial<FourPartVerificationRecord> | undefined
    );
    return NextResponse.json(res, { status: res.ok ? 200 : 422, headers: NO_STORE_HEADERS });
  }

  if (action === 'validate_treatment') {
    // Raw pass-through: the lib's strict type/integer checks reject
    // malformed declarations instead of the route coercing them.
    const res = validatePrecedentTreatment({
      status: body.status as string,
      evidenceCount: body.evidenceCount as number,
      verification: body.verification as FourPartVerificationRecord | undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 422, headers: NO_STORE_HEADERS });
  }

  if (action === 'validate_relationship') {
    const res = validatePrecedentRelationship(body.relationship as PrecedentRelationshipInput);
    return NextResponse.json(res, { status: res.ok ? 200 : 422, headers: NO_STORE_HEADERS });
  }

  if (action === 'check_editorial_transition') {
    // No draft fallback: missing/empty/non-string stages are malformed
    // and the lib rejects them as an invalid editorial stage.
    const res = canTransitionEditorialStage({
      from: body.from as EditorialStage,
      to: body.to as EditorialStage,
      actorIsSoleOwner: true, // ownerGate above verified sole owner
      verification: body.verification as FourPartVerificationRecord | undefined,
    });
    return NextResponse.json(res, { status: res.allowed ? 200 : 422, headers: NO_STORE_HEADERS });
  }

  if (action === 'check_storage_policy') {
    // Raw pass-through, never Boolean() coercion: Boolean("false") is
    // true and previously let a string flag claim encryption for a
    // confidential client note. The lib applies strict-boolean rules
    // (only === true encrypts; any non-false confidentiality flag is
    // confidential; unknown record types are refused).
    const res = canPersistToUnencryptedLocalStorage({
      recordType: body.recordType as OfflineStorageRecordType,
      containsConfidentialClientData: body.containsConfidentialClientData as boolean,
      isEncrypted: body.isEncrypted as boolean,
    });
    return NextResponse.json(res, { status: res.allowed ? 200 : 422, headers: NO_STORE_HEADERS });
  }

  if (action === 'evaluate_brief_export') {
    // Bounded input: a non-array, an oversized list, or oversized item
    // ids (echoed back in the readiness lists) fail closed.
    const items = body.items;
    const bounded =
      Array.isArray(items) &&
      items.length <= 100 &&
      items.every(
        (item) =>
          typeof item !== 'object' ||
          item === null ||
          typeof (item as { id?: unknown }).id !== 'string' ||
          ((item as { id: string }).id.length <= 128)
      );
    if (!bounded) {
      return NextResponse.json(
        {
          ok: false,
          filingReady: false,
          errors: ['items must be an array of at most 100 entries with ids of at most 128 characters.'],
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    const res = evaluateBriefExportReadiness(items as BriefCandidateItem[]);
    return NextResponse.json(res, { status: 200, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json(
    { ok: false, errors: ['Unknown verification action.'] },
    { status: 400, headers: NO_STORE_HEADERS }
  );
  } catch {
    // Fail closed with a generic response; internals never leak.
    return NextResponse.json(
      { ok: false, errors: ['Verification evaluation unavailable.'] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function POST(request: NextRequest) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

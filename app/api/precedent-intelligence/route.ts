import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { requireSoleOwner, ownerAuthorizationError } from '@/lib/ai-route-guard.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import {
  PRECEDENT_INTELLIGENCE_DISCLAIMER,
  queryPrecedentIntelligence,
  validatePrecedentRelationshipSubmission,
  type PrecedentSubmissionPayload,
} from '@/lib/precedent-intelligence';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

async function handleGET(request: Request) {
  if (isKillSwitchActive('judgmentSearch')) {
    return NextResponse.json(
      { ok: false, code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const { searchParams } = new URL(request.url);
  const caseId = searchParams.get('caseId')?.slice(0, 200) ?? undefined;
  const relationshipType = searchParams.get('relationshipType')?.slice(0, 80) ?? undefined;
  const derivedStatus = searchParams.get('derivedStatus')?.slice(0, 80) ?? undefined;

  const result = queryPrecedentIntelligence({
    caseId,
    relationshipType,
    derivedStatus,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        storagePolicy: result.storagePolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ...result,
      disclaimer: PRECEDENT_INTELLIGENCE_DISCLAIMER,
      verificationPolicy: {
        goodLawForbidden: true,
        officialUrlAloneInsufficient: true,
        evidenceMetadataRequired: [
          'citingCaseId',
          'targetCaseId',
          'relationshipType',
          'sourceReference',
          'paragraphOrExcerptRef',
          'verificationRecordId',
          'reviewerId',
          'reviewedAt',
        ],
        fourPartPillarsRequired: [
          'documentVerified',
          'caseIdentityVerified',
          'relevantParagraphsVerified',
          'subsequentTreatmentChecked',
        ],
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

async function handlePOST(request: Request) {
  let body: PrecedentSubmissionPayload;
  try {
    body = (await readJsonObject(request)) as unknown as PrecedentSubmissionPayload;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'] },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Owner authorisation precedes validation: an anonymous caller must
  // not probe submission-validation detail (errors / derived-status
  // preview / storage policy) for this owner-only staging route.
  try { await requireSoleOwner(request); }
  catch (error) { return ownerAuthorizationError(error); }

  const validation = validatePrecedentRelationshipSubmission(body);
  if (!validation.ok) {
    return NextResponse.json(
      {
        ok: false,
        errors: validation.errors,
        storagePolicy: validation.storagePolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      stagingOnly: true,
      approvalGranted: false,
      derivedStatusPreview: validation.derivedStatusPreview,
      storagePolicy: validation.storagePolicy,
      verificationPolicy: {
        goodLawForbidden: true,
        officialUrlAloneInsufficient: true,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

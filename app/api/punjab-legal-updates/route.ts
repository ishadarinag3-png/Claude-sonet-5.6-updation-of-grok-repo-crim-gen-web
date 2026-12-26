import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { requireSoleOwner, ownerAuthorizationError } from '@/lib/ai-route-guard.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import {
  evaluateLegalUpdatePublication,
  queryPunjabLegalUpdates,
  type LegalUpdatePublicationPayload,
} from '@/lib/punjab-legal-updates';

async function handleGET(request: Request) {
  const { searchParams } = new URL(request.url);
  const result = queryPunjabLegalUpdates({
    q: searchParams.get('q') ?? undefined,
    court: searchParams.get('court') ?? undefined,
    topic: searchParams.get('topic') ?? undefined,
    editorialStage: searchParams.get('editorialStage') ?? undefined,
    statutoryMappingId: searchParams.get('statutoryMappingId') ?? undefined,
    caseId: searchParams.get('caseId') ?? undefined,
    treatment: searchParams.get('treatment') ?? undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        errors: result.errors,
        storagePolicy: result.storagePolicy,
        editorialPolicy: result.editorialPolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      items: result.items,
      totalCount: result.totalCount,
      facets: result.facets,
      storagePolicy: result.storagePolicy,
      editorialPolicy: result.editorialPolicy,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

async function handlePOST(request: Request) {
  let body: LegalUpdatePublicationPayload;
  try {
    body = (await readJsonObject(request)) as unknown as LegalUpdatePublicationPayload;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'] },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Owner authorisation precedes any verified-transition evaluation:
  // a request touching the verified stage (either direction) or claiming
  // positively-verified treatment is gated on the raw declared fields
  // first, so an anonymous caller cannot probe the 4-part evaluation
  // (previously evaluation ran with a forced actorIsSoleOwner: true and
  // the owner check only fired after a successful evaluation). Case /
  // whitespace variants fail closed into the gate as well. Only after
  // the gate (or for a plainly non-verified preview, where the lib never
  // consults the actor flag) is the evaluation run.
  const declared = (value: unknown): string =>
    typeof value === 'string' ? value.trim().toLowerCase() : '';
  const touchesVerified =
    declared(body.toStage) === 'verified' ||
    declared(body.fromStage) === 'verified' ||
    declared(body.precedentTreatment) === 'positively_verified_with_evidence';
  if (touchesVerified) {
    try { await requireSoleOwner(request); }
    catch (error) { return ownerAuthorizationError(error); }
  }

  const evaluation = evaluateLegalUpdatePublication({ ...body, actorIsSoleOwner: true });
  if (!evaluation.ok) {
    return NextResponse.json(
      {
        ok: false,
        errors: evaluation.errors,
        resultingStage: evaluation.resultingStage,
        storagePolicy: evaluation.storagePolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      stagingOnly: true,
      approvalGranted: false,
      resultingStage: evaluation.resultingStage,
      storagePolicy: evaluation.storagePolicy,
      editorialPolicy: {
        goodLawForbidden: true,
        officialUrlAloneInsufficient: true,
        soleOwnerRequiredForVerification: true,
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

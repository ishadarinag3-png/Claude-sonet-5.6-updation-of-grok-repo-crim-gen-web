import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { ownerGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  searchStatutoryMappings,
  validateStatutoryMappingSubmission,
  type LookupDirection,
  type StatuteAxis,
} from '@/lib/statutory-comparison';
import {
  STATUTORY_CORRESPONDENCE_CATEGORIES,
  type EditorialStage,
  type FourPartVerificationRecord,
  type StatutoryCorrespondenceCategory,
} from '@/lib/legal-verification';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const VALID_AXES = new Set<StatuteAxis | 'all'>(['all', 'ipc-bns', 'crpc-bnss', 'iea-bsa']);
const VALID_DIRECTIONS = new Set<LookupDirection>(['both', 'legacy-to-new', 'new-to-legacy']);

async function handleGET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('q') || '').slice(0, 120);
  const rawAxis = (searchParams.get('axis') || 'all') as StatuteAxis | 'all';
  const rawDirection = (searchParams.get('direction') || 'both') as LookupDirection;
  const rawCorrespondence = searchParams.get('correspondence') || 'all';
  const onlyVerified = searchParams.get('onlyVerified') === 'true';

  if (!VALID_AXES.has(rawAxis)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid axis parameter.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!VALID_DIRECTIONS.has(rawDirection)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid direction parameter.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (
    rawCorrespondence !== 'all' &&
    !(STATUTORY_CORRESPONDENCE_CATEGORIES as readonly string[]).includes(rawCorrespondence)
  ) {
    return NextResponse.json(
      { ok: false, error: 'Invalid correspondence category.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const results = searchStatutoryMappings({
    query,
    axis: rawAxis,
    direction: rawDirection,
    correspondence: rawCorrespondence as StatutoryCorrespondenceCategory | 'all',
    onlyVerified,
  });

  return NextResponse.json(
    {
      ok: true,
      count: results.length,
      results,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Malformed JSON request body.'] },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const correspondence = typeof body.correspondence === 'string' ? body.correspondence : '';
  // Present-but-invalid stage declarations (including case variants
  // like 'Verified') are refused, never downgraded to a draft
  // submission that skips the owner gate; absent keeps draft default.
  const VALID_STAGES: readonly unknown[] = ['draft', 'legal_review', 'verified'];
  if (
    (body.editorialStage !== undefined && !VALID_STAGES.includes(body.editorialStage)) ||
    (body.previousStage !== undefined && !VALID_STAGES.includes(body.previousStage))
  ) {
    return NextResponse.json(
      { ok: false, errors: ['Invalid editorial stage declaration.'] },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }
  const editorialStage = (body.editorialStage === undefined
    ? 'draft'
    : body.editorialStage) as EditorialStage;
  const previousStage = body.previousStage as EditorialStage | undefined;

  const isTransition = editorialStage !== 'draft' || previousStage !== undefined;
  if (isTransition) {
    const denied = await ownerGate(request); if (denied) return denied;
  }
  // Fail closed: anonymous/unauthenticated callers can never assert Sole-Owner authority
  const validation = validateStatutoryMappingSubmission({
    correspondence,
    editorialStage,
    previousStage,
    actorIsSoleOwner: isTransition, // true only after ownerGate above
    verification: body.verification as FourPartVerificationRecord | undefined,
  });

  if (!validation.ok) {
    return NextResponse.json(
      { ok: false, errors: validation.errors },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, editorialStage, correspondence },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: NextRequest) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

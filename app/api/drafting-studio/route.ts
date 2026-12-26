import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { featureGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  COURT_FORUM_PROFILES,
  DRAFTING_TEMPLATES_PHASE56,
  assertDraftStorageSafety,
  compilePracticeDraft,
  type CourtForumId,
} from '@/lib/drafting-studio';
import type { LanguageMode } from '@/lib/legal-data';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      filingReadyAllowed: false,
      storagePolicy: assertDraftStorageSafety(),
      forums: COURT_FORUM_PROFILES,
      templates: DRAFTING_TEMPLATES_PHASE56,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const denied = await featureGate(request, 'drafting.studio'); if (denied) return denied;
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

  // Fail-closed declarations: present flags must be strict booleans
  // (a truthy string is a declaration, never dropped by `=== true`),
  // present language must be a valid mode (never downgraded to 'en'),
  // and echoed template/forum ids are bounded before the lib sees them.
  if (
    (body.filingReady !== undefined && typeof body.filingReady !== 'boolean') ||
    (body.bypassVerification !== undefined &&
      typeof body.bypassVerification !== 'boolean') ||
    (body.language !== undefined &&
      !(['en', 'pa', 'hi', 'bilingual'] as string[]).includes(body.language as string)) ||
    (body.templateId !== undefined &&
      (typeof body.templateId !== 'string' || body.templateId.length > 128)) ||
    (body.forumId !== undefined &&
      (typeof body.forumId !== 'string' || body.forumId.length > 128))
  ) {
    return NextResponse.json(
      {
        ok: false,
        errors: [
          'filingReady/bypassVerification must be strict booleans; language, templateId and forumId must be valid and bounded.',
        ],
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Strictly block any attempt to mark generated drafts as filing-ready
  if (body.filingReady === true || body.bypassVerification === true) {
    return NextResponse.json(
      {
        ok: false,
        errors: [
          'Generated practice drafts can never be marked filingReady: true or bypass advocate verification.',
        ],
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const language: LanguageMode =
    body.language === 'pa' || body.language === 'hi' || body.language === 'bilingual'
      ? body.language
      : 'en';

  const result = compilePracticeDraft({
    templateId: typeof body.templateId === 'string' ? body.templateId : '',
    forumId: (typeof body.forumId === 'string' ? body.forumId : 'sangrur-sessions') as CourtForumId,
    language,
    petitionerAlias: typeof body.petitionerAlias === 'string' ? body.petitionerAlias : '',
    respondentAlias: typeof body.respondentAlias === 'string' ? body.respondentAlias : 'State of Punjab (Placeholder)',
    firReference: typeof body.firReference === 'string' ? body.firReference : '',
    policeStation: typeof body.policeStation === 'string' ? body.policeStation : '',
    briefFacts: typeof body.briefFacts === 'string' ? body.briefFacts : '',
    reliefGrounds: typeof body.reliefGrounds === 'string' ? body.reliefGrounds : '',
  });

  if (!result.ok) {
    return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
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
  return withApiRateLimit(request, {}, () => handleGET());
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

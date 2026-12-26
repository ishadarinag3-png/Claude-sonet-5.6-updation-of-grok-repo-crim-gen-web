import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { ownerGate } from '@/lib/professional-gate.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import {
  compilePracticeBulletinBrief,
  evaluateBulletinStageTransition,
  getPracticeBulletinStoragePolicy,
  queryPunjabPracticeBulletins,
} from '@/lib/punjab-practice-bulletin';
import { EDITORIAL_STAGES, type EditorialStage, type FourPartVerificationRecord } from '@/lib/legal-verification';
import type { LanguageMode } from '@/lib/legal-data';

const VALID_LANGUAGES: readonly LanguageMode[] = ['en', 'pa', 'hi', 'bilingual'];

async function handleGET(request: Request) {
  const { searchParams } = new URL(request.url);
  const compileId = searchParams.get('compile');

  if (compileId) {
    const denied = await ownerGate(request); if (denied) return denied;
    const rawLang = (searchParams.get('lang') ?? 'en') as LanguageMode;
    const lang: LanguageMode = VALID_LANGUAGES.includes(rawLang) ? rawLang : 'en';
    const compiled = compilePracticeBulletinBrief(compileId, lang);
    if (!compiled.ok || !compiled.brief) {
      return NextResponse.json(
        { ok: false, errors: compiled.errors, filingReady: false },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        brief: compiled.brief,
        storagePolicy: getPracticeBulletinStoragePolicy(),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const result = queryPunjabPracticeBulletins({
    jurisdiction: searchParams.get('jurisdiction') ?? undefined,
    editorialStage: searchParams.get('editorialStage') ?? undefined,
    treatment: searchParams.get('treatment') ?? undefined,
    q: searchParams.get('q') ?? undefined,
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
      storagePolicy: result.storagePolicy,
      editorialPolicy: result.editorialPolicy,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

interface BulletinPostBody {
  action?: 'evaluate_transition' | 'compile_brief';
  bulletinId?: string;
  targetStage?: EditorialStage;
  actorIsSoleOwner?: boolean;
  precedentTreatment?: string;
  evidenceCount?: number;
  verification?: FourPartVerificationRecord;
  language?: LanguageMode;
  filingReady?: boolean;
}

async function handlePOST(request: Request) {
  let body: BulletinPostBody;
  try {
    body = (await readJsonObject(request)) as unknown as BulletinPostBody;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'], filingReady: false },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Strict boolean only: a truthy "true"/1 declaration is malformed,
  // never a filing-ready claim the route silently ignores.
  if (body.filingReady !== undefined && typeof body.filingReady !== 'boolean') {
    return NextResponse.json(
      {
        ok: false,
        filingReady: false,
        errors: ['filingReady must be a strict boolean when declared; practice bulletins are never filing-ready.'],
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (body.filingReady === true) {
    return NextResponse.json(
      {
        ok: false,
        filingReady: false,
        errors: ['filingReady: true is strictly forbidden. Practice bulletins are study drafts and require independent advocate verification.'],
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (body.action === 'compile_brief') {
    const denied = await ownerGate(request); if (denied) return denied;
    const lang: LanguageMode =
      body.language && VALID_LANGUAGES.includes(body.language) ? body.language : 'en';
    const compiled = compilePracticeBulletinBrief((typeof body.bulletinId === 'string' ? body.bulletinId : ''), lang);
    if (!compiled.ok || !compiled.brief) {
      return NextResponse.json(
        { ok: false, errors: compiled.errors, filingReady: false },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        filingReady: false,
        brief: compiled.brief,
        storagePolicy: getPracticeBulletinStoragePolicy(),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (body.action === 'evaluate_transition') {
    if (!body.targetStage || !(EDITORIAL_STAGES as readonly string[]).includes(body.targetStage)) {
      return NextResponse.json(
        { ok: false, filingReady: false, errors: ['targetStage must be draft, legal_review, or verified.'] },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Malformed treatment/evidence declarations fail closed instead of
    // silently defaulting to unverified/0.
    if (
      (body.precedentTreatment !== undefined && typeof body.precedentTreatment !== 'string') ||
      (body.evidenceCount !== undefined && typeof body.evidenceCount !== 'number')
    ) {
      return NextResponse.json(
        { ok: false, filingReady: false, errors: ['precedentTreatment must be a string and evidenceCount a number when declared.'] },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Owner authorisation precedes verified-transition evaluation
    // (previously evaluation ran with a forced actorIsSoleOwner: true
    // and the gate only fired afterwards).
    let ownerGated = false;
    if (body.targetStage === 'verified' || body.precedentTreatment === 'positively_verified_with_evidence') {
      const denied = await ownerGate(request); if (denied) return denied;
      ownerGated = true;
    }

    const evaluation = evaluateBulletinStageTransition({
      bulletinId: (typeof body.bulletinId === 'string' ? body.bulletinId : ''),
      targetStage: body.targetStage,
      actorIsSoleOwner: true,
      precedentTreatment: (typeof body.precedentTreatment === 'string' ? body.precedentTreatment : 'unverified'),
      evidenceCount: typeof body.evidenceCount === 'number' ? body.evidenceCount : 0,
      verification: body.verification,
    });

    // The stored stage is data-derived: leaving the verified stage is
    // likewise owner-only, gated before the result is released.
    if (!ownerGated && evaluation.fromStage === 'verified') {
      const denied = await ownerGate(request); if (denied) return denied;
    }
    return NextResponse.json({ ...evaluation, stagingOnly: true, approvalGranted: false }, {
      status: evaluation.ok ? 200 : 422,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  return NextResponse.json(
    { ok: false, filingReady: false, errors: ['Unsupported action. Use "evaluate_transition" or "compile_brief".'] },
    { status: 422, headers: { 'Cache-Control': 'no-store' } }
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

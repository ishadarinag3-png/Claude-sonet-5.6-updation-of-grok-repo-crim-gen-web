import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  COMPLAINT_TO_POLICE_REPORT_STAGES,
  PHASE11_ASSESSMENT_QUESTIONS,
  PHASE11_POLICY_LOCKS,
  PHASE11_STATUTORY_CROSSWALK,
  compilePhase11StudyBrief,
  evaluatePhase11Assessment,
  validatePhase11VerificationSubmission,
} from '@/lib/phase11-complaint-to-police-report';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      phase: 11,
      title: 'Complaint to Police Report (Subject Phase)',
      policy: PHASE11_POLICY_LOCKS,
      statutoryCrosswalk: PHASE11_STATUTORY_CROSSWALK,
      stages: COMPLAINT_TO_POLICE_REPORT_STAGES,
      assessmentQuestions: PHASE11_ASSESSMENT_QUESTIONS.map((q) => ({
        id: q.id,
        stageId: q.stageId,
        promptEn: q.promptEn,
        promptPa: q.promptPa,
        promptHi: q.promptHi,
        options: q.options,
        statutoryRef: q.statutoryRef,
      })),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(req)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Fail-closed declarations: a present hard-lock flag must be a
  // strict boolean — a truthy string ('yes'/'true') is a declaration
  // and is refused, never silently dropped by `=== true` below. A
  // non-string or good_law-variant treatmentStatus is likewise refused
  // instead of downgrading to undefined.
  const HARD_LOCK_FLAGS = [
    'filingReady',
    'persistClientNoteUnencrypted',
    'enableExternalPaidAi',
    'enableLivePayments',
    'enableRealClientData',
    'officialUrlOnlyApproval',
  ] as const;
  if (
    HARD_LOCK_FLAGS.some(
      (flag) => body[flag] !== undefined && typeof body[flag] !== 'boolean'
    ) ||
    (body.treatmentStatus !== undefined &&
      (typeof body.treatmentStatus !== 'string' ||
        (body.treatmentStatus.trim().toLowerCase().replace(/[\s-]+/g, '_') ===
          'good_law' &&
          body.treatmentStatus !== 'good_law')))
  ) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_HARD_LOCK_DECLARATION', error: 'Hard-lock flags must be strict booleans and treatmentStatus must be a valid string.', policy: PHASE11_POLICY_LOCKS },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Global hard-lock rejection regardless of action
  if (
    body.treatmentStatus === 'good_law' ||
    body.filingReady === true ||
    body.persistClientNoteUnencrypted === true ||
    body.enableExternalPaidAi === true ||
    body.enableLivePayments === true ||
    body.enableRealClientData === true
  ) {
    return NextResponse.json(
      {
        ok: false,
        code: 'POLICY_HARD_LOCK_VIOLATION',
        error:
          'Rejected by CLPAV4 Phase 11 hard locks: good_law, filingReady=true, unencrypted client storage, paid AI, live payments, and real client data are permanently blocked.',
        policy: PHASE11_POLICY_LOCKS,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'evaluate_assessment') {
    // Present-but-invalid answers are refused, never downgraded to an
    // empty assessment; entries and values are bounded.
    if (
      body.answers !== undefined &&
      (!body.answers ||
        typeof body.answers !== 'object' ||
        Array.isArray(body.answers) ||
        Object.entries(body.answers).length > 100 ||
        Object.entries(body.answers).some(
          ([key, value]) =>
            key.length > 128 || typeof value !== 'string' || value.length > 128
        ))
    ) {
      return NextResponse.json(
      { ok: false, code: 'INVALID_ANSWERS', error: 'answers must be an object of at most 100 short string entries.', policy: PHASE11_POLICY_LOCKS },
      { status: 422, headers: NO_STORE_HEADERS }
    );
    }
    const rawAnswers = (body.answers ?? {}) as Record<string, string | undefined>;
    const result = evaluatePhase11Assessment(rawAnswers);
    return NextResponse.json(
      { ok: true, action, result, policy: PHASE11_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'compile_study_brief') {
    // Present-but-invalid brief inputs are refused, never downgraded
    // (language to bilingual, id lists filtered, note dropped); the
    // echoed studyNote is bounded.
    if (
      (body.stageIds !== undefined && (!Array.isArray(body.stageIds) || body.stageIds.length > 50 || body.stageIds.some((v) => typeof v !== 'string' || v.length > 128))) ||
      (body.language !== undefined &&
        !( ['en', 'pa', 'hi', 'bilingual'] as string[]).includes(body.language as string)) ||
      (body.studyNote !== undefined &&
        (typeof body.studyNote !== 'string' || body.studyNote.length > 2000))
    ) {
      return NextResponse.json(
      { ok: false, code: 'INVALID_STUDY_BRIEF_INPUT', error: 'Study brief id lists, language and studyNote must be valid and bounded.', policy: PHASE11_POLICY_LOCKS },
      { status: 422, headers: NO_STORE_HEADERS }
    );
    }
    const stageIds = Array.isArray(body.stageIds)
      ? body.stageIds.filter((s): s is string => typeof s === 'string')
      : [];
    const language =
      body.language === 'en' ||
      body.language === 'pa' ||
      body.language === 'hi' ||
      body.language === 'bilingual'
        ? body.language
        : 'bilingual';
    const studyNote = typeof body.studyNote === 'string' ? body.studyNote : '';

    const compiled = compilePhase11StudyBrief({
      stageIds,
      studyNote,
      language,
      filingReady: body.filingReady === true,
      persistClientNoteUnencrypted: body.persistClientNoteUnencrypted === true,
    });

    if (!compiled.ok) {
      return NextResponse.json(
        { ok: false, code: compiled.code, error: compiled.error, policy: PHASE11_POLICY_LOCKS },
        { status: compiled.httpStatus, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, action, brief: compiled.brief, policy: PHASE11_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'validate_stage_verification') {
    // Bounded stageId (echoed by the lib on unknown stage), strict
    // officialSourceUrl, and a strict four-part shape: truthy strings
    // or a string verifiedParagraphRefs must not satisfy the lib's
    // truthiness checks.
    const fourPart = body.fourPartVerification;
    if (
      (body.stageId !== undefined &&
        (typeof body.stageId !== 'string' || body.stageId.length > 128)) ||
      (body.officialSourceUrl !== undefined &&
        (typeof body.officialSourceUrl !== 'string' ||
          body.officialSourceUrl.length > 600)) ||
      (fourPart !== undefined &&
        (!fourPart ||
          typeof fourPart !== 'object' ||
          Array.isArray(fourPart) ||
          [
            'documentVerified',
            'caseIdentityVerified',
            'relevantParagraphsVerified',
            'subsequentTreatmentChecked',
          ].some((key) => {
            const value = (fourPart as Record<string, unknown>)[key];
            return value !== undefined && typeof value !== 'boolean';
          }) ||
          ((fourPart as Record<string, unknown>).verifiedParagraphRefs !==
            undefined &&
            (!Array.isArray(
              (fourPart as Record<string, unknown>).verifiedParagraphRefs
            ) ||
              ((fourPart as Record<string, unknown>)
                .verifiedParagraphRefs as unknown[]).length > 50 ||
              ((fourPart as Record<string, unknown>)
                .verifiedParagraphRefs as unknown[]).some(
                (ref) => typeof ref !== 'string' || ref.length > 256
              )))))
    ) {
      return NextResponse.json(
      { ok: false, code: 'INVALID_VERIFICATION_INPUT', error: 'Verification stageId, officialSourceUrl and four-part verification must be valid and bounded.', policy: PHASE11_POLICY_LOCKS },
      { status: 422, headers: NO_STORE_HEADERS }
    );
    }
    const stageId = typeof body.stageId === 'string' ? body.stageId : '';
    const check = validatePhase11VerificationSubmission({
      stageId,
      treatmentStatus: typeof body.treatmentStatus === 'string' ? body.treatmentStatus : undefined,
      filingReady: body.filingReady === true,
      officialUrlOnlyApproval: body.officialUrlOnlyApproval === true,
      officialSourceUrl:
        typeof body.officialSourceUrl === 'string' ? body.officialSourceUrl : undefined,
      persistClientNoteUnencrypted: body.persistClientNoteUnencrypted === true,
      enableExternalPaidAi: body.enableExternalPaidAi === true,
      enableLivePayments: body.enableLivePayments === true,
      enableRealClientData: body.enableRealClientData === true,
      fourPartVerification:
        body.fourPartVerification && typeof body.fourPartVerification === 'object'
          ? (body.fourPartVerification as Parameters<
              typeof validatePhase11VerificationSubmission
            >[0]['fourPartVerification'])
          : undefined,
    });

    if (!check.ok) {
      return NextResponse.json(
        { ok: false, code: check.code, error: check.error, policy: PHASE11_POLICY_LOCKS },
        { status: check.httpStatus, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, action, verification: check, policy: PHASE11_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      error:
        'Unsupported action. Use evaluate_assessment, compile_study_brief, or validate_stage_verification.',
    },
    { status: 400, headers: NO_STORE_HEADERS }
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
  return withApiRateLimit(request, {}, () => handleGET());
}

export async function POST(req: NextRequest) {
  if (req.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(req, {}, () => handlePOST(req));
}

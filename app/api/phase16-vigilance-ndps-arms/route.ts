import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  PHASE16_ASSESSMENT_QUESTIONS,
  PHASE16_MEMORY_ONLY_CHECKLIST,
  PHASE16_POLICY_LOCKS,
  PHASE16_STATUTORY_CROSSWALK,
  PHASE16_TRACKS,
  VIGILANCE_NDPS_ARMS_JOURNEY_STAGES,
  classifyPhase16NdpsQuantityBand,
  compilePhase16StudyBrief,
  evaluatePhase16Assessment,
  evaluatePhase16StoragePolicy,
  validatePhase16VerificationSubmission,
} from '@/lib/phase16-vigilance-ndps-arms';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      phase: 16,
      title: 'Vigilance, NDPS & Arms Act (Subject Phase)',
      policy: PHASE16_POLICY_LOCKS,
      tracks: PHASE16_TRACKS,
      statutoryCrosswalk: PHASE16_STATUTORY_CROSSWALK,
      stages: VIGILANCE_NDPS_ARMS_JOURNEY_STAGES,
      memoryOnlyChecklist: PHASE16_MEMORY_ONLY_CHECKLIST,
      assessmentQuestions: PHASE16_ASSESSMENT_QUESTIONS.map((q) => ({
        id: q.id,
        trackId: q.trackId,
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

function reject(code: string, error: string, status: number) {
  return NextResponse.json(
    { ok: false, code, error, policy: PHASE16_POLICY_LOCKS },
    { status, headers: NO_STORE_HEADERS }
  );
}

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];

async function handlePOST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await readJsonObject(req);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return reject('INVALID_JSON_BODY', 'Request body must be a JSON object.', 400);
    }
    body = parsed as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return reject('INVALID_JSON_BODY', 'Invalid JSON request body.', 400);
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
    return reject('INVALID_HARD_LOCK_DECLARATION', 'Hard-lock flags must be strict booleans and treatmentStatus must be a valid string.', 422);
  }

  // Global hard-lock rejection regardless of action
  if (
    body.treatmentStatus === 'good_law' ||
    body.filingReady === true ||
    body.persistClientNoteUnencrypted === true ||
    body.enableExternalPaidAi === true ||
    body.enableLivePayments === true ||
    body.enableRealClientData === true ||
    body.officialUrlOnlyApproval === true
  ) {
    return reject(
      'POLICY_HARD_LOCK_VIOLATION',
      'Rejected by CLPAV4 Phase 16 hard locks: good_law, filingReady=true, official-URL-only approval, unencrypted client storage, paid AI, live payments, and real client data are permanently blocked.',
      422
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
      return reject('INVALID_ANSWERS', 'answers must be an object of at most 100 short string entries.', 422);
    }
    const rawAnswers = (body.answers ?? {}) as Record<string, string | undefined>;
    return NextResponse.json(
      { ok: true, action, result: evaluatePhase16Assessment(rawAnswers), policy: PHASE16_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'classify_ndps_quantity') {
    const computed = classifyPhase16NdpsQuantityBand(body.quantityBand);
    if (!computed.ok) return reject(computed.code, computed.error, computed.httpStatus);
    return NextResponse.json(
      { ok: true, action, classification: computed.classification, policy: PHASE16_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'persist_checklist') {
    const storage = evaluatePhase16StoragePolicy({
      storage: body.storage,
      confidential: body.confidential,
      content: body.content,
    });
    if (!storage.allowed) return reject('STORAGE_POLICY_BLOCKED', storage.reason, 422);
    return NextResponse.json(
      { ok: true, action, storage, policy: PHASE16_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'compile_study_brief') {
    // Present-but-invalid brief inputs are refused, never downgraded
    // (language to bilingual, id lists filtered, note dropped); the
    // echoed studyNote is bounded.
    if (
      (body.stageIds !== undefined && (!Array.isArray(body.stageIds) || body.stageIds.length > 50 || body.stageIds.some((v) => typeof v !== 'string' || v.length > 128))) ||
      (body.trackIds !== undefined && (!Array.isArray(body.trackIds) || body.trackIds.length > 50 || body.trackIds.some((v) => typeof v !== 'string' || v.length > 128))) ||
      (body.language !== undefined &&
        !( ['en', 'pa', 'hi', 'bilingual'] as string[]).includes(body.language as string)) ||
      (body.studyNote !== undefined &&
        (typeof body.studyNote !== 'string' || body.studyNote.length > 2000))
    ) {
      return reject('INVALID_STUDY_BRIEF_INPUT', 'Study brief id lists, language and studyNote must be valid and bounded.', 422);
    }
    const language =
      body.language === 'en' || body.language === 'pa' || body.language === 'hi' || body.language === 'bilingual'
        ? body.language
        : 'bilingual';
    const compiled = compilePhase16StudyBrief({
      stageIds: strArray(body.stageIds),
      trackIds: strArray(body.trackIds),
      studyNote: typeof body.studyNote === 'string' ? body.studyNote : '',
      language,
      filingReady: body.filingReady === true,
      persistClientNoteUnencrypted: body.persistClientNoteUnencrypted === true,
    });
    if (!compiled.ok) return reject(compiled.code, compiled.error, compiled.httpStatus);
    return NextResponse.json(
      { ok: true, action, brief: compiled.brief, policy: PHASE16_POLICY_LOCKS },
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
      return reject('INVALID_VERIFICATION_INPUT', 'Verification stageId, officialSourceUrl and four-part verification must be valid and bounded.', 422);
    }
    const check = validatePhase16VerificationSubmission({
      stageId: typeof body.stageId === 'string' ? body.stageId : '',
      treatmentStatus: typeof body.treatmentStatus === 'string' ? body.treatmentStatus : undefined,
      filingReady: body.filingReady === true,
      officialUrlOnlyApproval: body.officialUrlOnlyApproval === true,
      officialSourceUrl: typeof body.officialSourceUrl === 'string' ? body.officialSourceUrl : undefined,
      persistClientNoteUnencrypted: body.persistClientNoteUnencrypted === true,
      enableExternalPaidAi: body.enableExternalPaidAi === true,
      enableLivePayments: body.enableLivePayments === true,
      enableRealClientData: body.enableRealClientData === true,
      fourPartVerification:
        body.fourPartVerification && typeof body.fourPartVerification === 'object'
          ? (body.fourPartVerification as Parameters<typeof validatePhase16VerificationSubmission>[0]['fourPartVerification'])
          : undefined,
    });
    if (!check.ok) return reject(check.code, check.error, check.httpStatus);
    return NextResponse.json(
      { ok: true, action, verification: check, policy: PHASE16_POLICY_LOCKS },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return reject(
    'UNSUPPORTED_ACTION',
    'Unsupported action. Use evaluate_assessment, classify_ndps_quantity, persist_checklist, compile_study_brief, or validate_stage_verification.',
    400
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

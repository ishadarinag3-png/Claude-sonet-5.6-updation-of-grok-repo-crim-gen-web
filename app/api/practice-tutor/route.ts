import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_STUDY_TRACK_SCORES,
  PRACTICE_TUTOR_DISCLAIMER,
  PRACTICE_TUTOR_DRILLS,
  PRACTICE_TUTOR_POLICY,
  TUTOR_DEMO_BADGE,
  computeGuidedStudyAnalytics,
  evaluateTutorResponse,
  getTutorDrill,
  type TutorLanguageMode,
} from '@/lib/practice-tutor-analytics';
import type { OfflineStorageRecordType } from '@/lib/legal-verification';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

function parseLanguage(raw: unknown): TutorLanguageMode {
  if (raw === 'pa' || raw === 'hi' || raw === 'en-pa') return raw;
  return 'en';
}

async function handleGET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const drillParam = searchParams.get('drill')?.trim() || '';
  const language = parseLanguage(searchParams.get('lang'));

  const selectedDrill =
    (drillParam ? getTutorDrill(drillParam) : undefined) ?? PRACTICE_TUTOR_DRILLS[0];

  const analytics = computeGuidedStudyAnalytics(DEFAULT_STUDY_TRACK_SCORES);

  return NextResponse.json(
    {
      ok: true,
      demoLabel: TUTOR_DEMO_BADGE,
      policy: PRACTICE_TUTOR_POLICY,
      disclaimer: PRACTICE_TUTOR_DISCLAIMER,
      language,
      drills: PRACTICE_TUTOR_DRILLS,
      selectedDrill,
      defaultTrackScores: DEFAULT_STUDY_TRACK_SCORES,
      analytics,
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
      { ok: false, errors: ['Invalid JSON request body.'] },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  // Raw flag pass-through: the lib refuses truthy non-boolean
  // declarations; `=== true` here would silently drop them (a
  // 'yes' confidential declaration becoming non-confidential).
  // Either confidential declaration counts; a malformed one is
  // passed through raw so the lib refuses it, never dropped.
  const confidentialDeclaration =
    body.containsConfidentialClientData !== undefined &&
    typeof body.containsConfidentialClientData !== 'boolean'
      ? body.containsConfidentialClientData
      : body.containsConfidentialClientNotes !== undefined &&
          typeof body.containsConfidentialClientNotes !== 'boolean'
        ? body.containsConfidentialClientNotes
        : body.containsConfidentialClientData === true ||
            body.containsConfidentialClientNotes === true
          ? true
          : body.containsConfidentialClientData;
  const sharedPolicyFlags = {
    paidAiEnabled: body.paidAiEnabled as boolean | undefined,
    externalAiCallsAllowed: body.externalAiCallsAllowed as boolean | undefined,
    paymentProcessingEnabled: body.paymentProcessingEnabled as boolean | undefined,
    filingReady: body.filingReady as boolean | undefined,
    treatmentStatus:
      typeof body.treatmentStatus === 'string' ? body.treatmentStatus : undefined,
    recordType: body.recordType as OfflineStorageRecordType | undefined,
    containsConfidentialClientData: confidentialDeclaration as boolean | undefined,
    isEncrypted: body.isEncrypted as boolean | undefined,
  };

  if (action === 'evaluate_drill') {
    const drillId = typeof body.drillId === 'string' ? body.drillId : '';
    const selectedIssueIds = Array.isArray(body.selectedIssueIds)
      ? body.selectedIssueIds.filter((item): item is string => typeof item === 'string')
      : [];
    const advocateNote =
      typeof body.advocateNote === 'string' ? body.advocateNote : undefined;
    const language = parseLanguage(body.language);

    const evaluation = evaluateTutorResponse(drillId, selectedIssueIds, advocateNote, {
      ...sharedPolicyFlags,
      language,
    });

    if (!evaluation.ok) {
      return NextResponse.json(
        { ok: false, errors: evaluation.errors, policy: PRACTICE_TUTOR_POLICY },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, evaluation, policy: PRACTICE_TUTOR_POLICY },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'compute_analytics') {
    const rawScores =
      body.completedTrackScores && typeof body.completedTrackScores === 'object'
        ? (body.completedTrackScores as Record<string, number>)
        : {};

    const analytics = computeGuidedStudyAnalytics(rawScores, sharedPolicyFlags);
    if (!analytics.ok) {
      return NextResponse.json(
        { ok: false, errors: analytics.errors, policy: PRACTICE_TUTOR_POLICY },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, analytics, policy: PRACTICE_TUTOR_POLICY },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      errors: [
        'Unsupported action. Use action: "evaluate_drill" or "compute_analytics".',
      ],
      policy: PRACTICE_TUTOR_POLICY,
    },
    { status: 422, headers: NO_STORE_HEADERS }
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

import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  PRACTICE_HUB_DOMAINS,
  PRACTICE_HUB_POLICY,
  TOPIC_HUB_SLUGS,
  compileTopicHubStudyPack,
  getCriminalPracticeTopicHub,
  listCriminalPracticeTopicHubs,
  searchCrossAcademy,
  type HubLanguageMode,
  type PracticeHubDomain,
  type TopicHubSlug,
} from '@/lib/practice-hub-search';
import type { OfflineStorageRecordType } from '@/lib/legal-verification';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

const VALID_LANGUAGES: readonly HubLanguageMode[] = ['en', 'pa', 'hi', 'bilingual', 'en-pa'];

async function handleGET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const q = (searchParams.get('q') ?? '').slice(0, 200);
  const rawDomain = searchParams.get('domain') ?? 'all';
  const rawHub = searchParams.get('hub') ?? 'all';
  const rawLang = searchParams.get('lang') ?? 'bilingual';

  if (
    rawDomain !== 'all' &&
    !(PRACTICE_HUB_DOMAINS as readonly string[]).includes(rawDomain)
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unsupported domain facet "' + rawDomain.slice(0, 80) + '".',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  if (rawHub !== 'all' && !(TOPIC_HUB_SLUGS as readonly string[]).includes(rawHub)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unknown criminal-practice topic hub "' + rawHub.slice(0, 80) + '".',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const language: HubLanguageMode = VALID_LANGUAGES.includes(rawLang as HubLanguageMode)
    ? (rawLang as HubLanguageMode)
    : 'bilingual';

  const domain = rawDomain as PracticeHubDomain | 'all';
  const hub = rawHub as TopicHubSlug | 'all';

  const search = searchCrossAcademy({ query: q, domain, hub, language });
  const hubs = listCriminalPracticeTopicHubs();
  const selectedHub = hub === 'all' ? null : getCriminalPracticeTopicHub(hub);

  return NextResponse.json(
    {
      ok: true,
      policy: PRACTICE_HUB_POLICY,
      search,
      hubs,
      selectedHub,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed = await readJsonObject(request);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Request body must be a JSON object.',
          policy: PRACTICE_HUB_POLICY,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      {
        ok: false,
        error: 'Invalid JSON payload.',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Strict booleans only: truthy string flags are malformed, never
  // silently treated as disabled.
  for (const flag of [
    'paidAiEnabled',
    'paymentProcessingEnabled',
    'filingReady',
    'assertGoodLaw',
  ] as const) {
    if (body[flag] !== undefined && typeof body[flag] !== 'boolean') {
      return NextResponse.json(
        {
          ok: false,
          error: `${flag} must be a strict boolean when declared.`,
          policy: PRACTICE_HUB_POLICY,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (body.paidAiEnabled === true) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Paid AI providers are hard-disabled (paidAiEnabled: false) across CLPAV4.',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  if (body.paymentProcessingEnabled === true) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Payment processing is hard-disabled (paymentProcessingEnabled: false) across CLPAV4.',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  if (body.filingReady === true) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Generated study packs and courtroom briefs can never be marked filingReady: true.',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  if (
    body.assertGoodLaw === true ||
    body.treatmentStatus === 'good_law' ||
    body.verificationStatus === 'good_law'
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Status "good_law" is forbidden; use "unverified", "no_negative_treatment_found", or evidence-backed verification.',
        policy: PRACTICE_HUB_POLICY,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Present-but-invalid recordType is refused downstream, not
  // downgraded to ui_preference; absent keeps that default.
  const rawRecordType = (body.recordType === undefined
    ? 'ui_preference'
    : body.recordType) as OfflineStorageRecordType;

  const language: HubLanguageMode =
    typeof body.language === 'string' && VALID_LANGUAGES.includes(body.language as HubLanguageMode)
      ? (body.language as HubLanguageMode)
      : 'bilingual';

  const action = typeof body.action === 'string' ? body.action : 'search';

  if (action === 'compile_study_pack') {
    const hubSlug = typeof body.hubSlug === 'string' ? body.hubSlug : '';
    const result = compileTopicHubStudyPack({
      hubSlug,
      language,
      recordType: rawRecordType,
      // Raw pass-through: Boolean('false') must not claim encryption.
      containsConfidentialClientData: body.containsConfidentialClientData as
        | boolean
        | undefined,
      isEncrypted: body.isEncrypted as boolean | undefined,
      paidAiEnabled: body.paidAiEnabled as boolean | undefined,
      paymentProcessingEnabled: body.paymentProcessingEnabled as boolean | undefined,
      filingReady: body.filingReady as boolean | undefined,
      assertGoodLaw: body.assertGoodLaw as boolean | undefined,
      treatmentStatus: typeof body.treatmentStatus === 'string' ? body.treatmentStatus : undefined,
    });

    if (!result.ok || !result.studyPack) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error ?? 'Unable to compile topic-hub study pack.',
          policy: PRACTICE_HUB_POLICY,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        policy: PRACTICE_HUB_POLICY,
        studyPack: result.studyPack,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'search') {
    // Anything other than strict false is a confidential declaration;
    // only strict true counts as encrypted.
    if (
      body.containsConfidentialClientData !== undefined &&
      body.containsConfidentialClientData !== false &&
      body.isEncrypted !== true
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Confidential client data must never be persisted to unencrypted localStorage.',
          policy: PRACTICE_HUB_POLICY,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const q = typeof body.query === 'string' ? body.query.slice(0, 200) : '';
    // Present-but-invalid facets are refused (as in GET), never
    // silently widened to 'all'.
    if (
      (body.domain !== undefined &&
        body.domain !== 'all' &&
        !(PRACTICE_HUB_DOMAINS as readonly unknown[]).includes(body.domain)) ||
      (body.hub !== undefined &&
        body.hub !== 'all' &&
        !(TOPIC_HUB_SLUGS as readonly unknown[]).includes(body.hub))
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Unsupported domain or topic-hub facet.',
          policy: PRACTICE_HUB_POLICY,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    const domain = (body.domain === undefined ? 'all' : body.domain) as
      | PracticeHubDomain
      | 'all';
    const hub = (body.hub === undefined ? 'all' : body.hub) as TopicHubSlug | 'all';

    const search = searchCrossAcademy({ query: q, domain, hub, language });
    return NextResponse.json(
      {
        ok: true,
        policy: PRACTICE_HUB_POLICY,
        search,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      error:
        'Unsupported action "' + action.slice(0, 80) + '". Use "search" or "compile_study_pack".',
      policy: PRACTICE_HUB_POLICY,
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

import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { ownerGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  RELEASE_READINESS_POLICY,
  compileReleaseReadinessDossier,
  evaluateReleaseGateOverride,
  evaluateReleaseReadinessGate,
  type ReleaseLanguageMode,
} from '@/lib/release-readiness-gate';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

const ALLOWED_LANGUAGES: ReadonlySet<string> = new Set(['en', 'pa', 'hi', 'en-pa']);

const COMPILE_KEYS: ReadonlySet<string> = new Set([
  'action',
  'language',
  'preparedFor',
  'filingReady',
  'readyForProductionDeploy',
]);
const OVERRIDE_KEYS: ReadonlySet<string> = new Set([
  'action',
  'readyForProductionDeploy',
  'filingReady',
  'paymentProcessingEnabled',
  'paidAiEnabled',
  'realClientDataProcessingEnabled',
  'paidClientReferralsAllowed',
  'advocateAdvertisingAllowed',
  'targetStatus',
  'storageType',
  'unencryptedLocalStorage',
  'reviewerNote',
]);
// Bounded free-text declarations: oversized strings are malformed, never
// echoed or compiled into a dossier.
const MAX_STRING_LENGTHS: Record<string, number> = {
  preparedFor: 200,
  reviewerNote: 2000,
  targetStatus: 64,
  storageType: 64,
};

function malformed(reason: string) {
  return NextResponse.json(
    { ok: false, reasons: [reason], policy: RELEASE_READINESS_POLICY },
    { status: 422, headers: NO_STORE_HEADERS }
  );
}

/** The readiness surface is sensitive: denials are no-store too. */
async function ownerDenied(request: NextRequest) {
  const denied = await ownerGate(request);
  if (denied) denied.headers.set('Cache-Control', 'no-store, max-age=0');
  return denied;
}

async function handleGET(request: NextRequest) {
  const denied = await ownerDenied(request); if (denied) return denied;
  const report = evaluateReleaseReadinessGate();
  return NextResponse.json(
    {
      ok: true,
      policy: RELEASE_READINESS_POLICY,
      report,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const denied = await ownerDenied(request); if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await readJsonObject(request, 64 * 1024);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return malformed('Request body must be a JSON object.');
    }
    body = parsed as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return malformed('Malformed JSON payload.');
  }

  // A present-but-non-string action is malformed, never defaulted into a
  // validation the caller did not ask for. Absent keeps the legacy default.
  if (body.action !== undefined && typeof body.action !== 'string') {
    return malformed('Unsupported action. Use "compile_dossier" or "validate_override".');
  }
  const action = typeof body.action === 'string' ? body.action : 'validate_override';

  if (action !== 'compile_dossier' && action !== 'validate_override') {
    return malformed('Unsupported action. Use "compile_dossier" or "validate_override".');
  }
  // Unknown keys are rejected, never stripped: a smuggled payments flag in
  // a dossier request must not compile as if it were absent.
  const allowedKeys = action === 'compile_dossier' ? COMPILE_KEYS : OVERRIDE_KEYS;
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) {
      return malformed('Unsupported field in release-readiness request.');
    }
    const max = MAX_STRING_LENGTHS[key];
    if (max !== undefined && typeof body[key] === 'string' && (body[key] as string).length > max) {
      return malformed('Release-readiness field exceeds its maximum length.');
    }
  }

  if (action === 'compile_dossier') {
    // A present-but-invalid language is malformed, never silently English.
    if (
      body.language !== undefined &&
      (typeof body.language !== 'string' || !ALLOWED_LANGUAGES.has(body.language))
    ) {
      return malformed('Unsupported language mode.');
    }
    const language = (typeof body.language === 'string'
      ? body.language
      : 'en') as ReleaseLanguageMode;

    // Raw declarations pass through: the gate rejects truthy non-boolean
    // flags and non-string preparedFor instead of the route stripping
    // them into an ok.
    const result = compileReleaseReadinessDossier({
      language,
      preparedFor: body.preparedFor as string | undefined,
      filingReady: body.filingReady as boolean | undefined,
      readyForProductionDeploy: body.readyForProductionDeploy as boolean | undefined,
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  }

  const result = evaluateReleaseGateOverride({
    readyForProductionDeploy: body.readyForProductionDeploy as boolean | undefined,
    filingReady: body.filingReady as boolean | undefined,
    paymentProcessingEnabled: body.paymentProcessingEnabled as boolean | undefined,
    paidAiEnabled: body.paidAiEnabled as boolean | undefined,
    realClientDataProcessingEnabled:
      body.realClientDataProcessingEnabled as boolean | undefined,
    paidClientReferralsAllowed: body.paidClientReferralsAllowed as boolean | undefined,
    advocateAdvertisingAllowed: body.advocateAdvertisingAllowed as boolean | undefined,
    targetStatus: body.targetStatus as string | undefined,
    storageType: body.storageType as string | undefined,
    unencryptedLocalStorage: body.unencryptedLocalStorage as boolean | undefined,
    reviewerNote: body.reviewerNote as string | undefined,
  });

  if (!result.ok) {
    return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED' },
      { status: 405, headers: { ...NO_STORE_HEADERS, Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: NextRequest) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED' },
      { status: 405, headers: { ...NO_STORE_HEADERS, Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

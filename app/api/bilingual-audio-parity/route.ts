import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import {
  BILINGUAL_AUDIO_PARITY_POLICY,
  SUPPORTED_NARRATION_LOCALES,
  buildAccessibleNarrationPayload,
  compileBilingualAudioStudySheet,
  evaluateBilingualParityReport,
  listNarrationItems,
  validateBilingualAudioRequest,
} from '@/lib/bilingual-audio-parity';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Phase 52 — Bilingual Punjabi (Gurmukhi) / Hindi (Devanagari) & Audio Accessibility Parity API.
 * Deterministic and fully local. External TTS, paid AI, payments, good_law and filingReady are hard-locked.
 */

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      phase: 52,
      parityReport: evaluateBilingualParityReport(),
      narrationItems: listNarrationItems(),
      supportedLocales: [...SUPPORTED_NARRATION_LOCALES],
      speechRateRange: { min: 0.75, max: 1.5 },
      policy: BILINGUAL_AUDIO_PARITY_POLICY,
    },
    { status: 200, headers: NO_STORE }
  );
}

async function handlePOST(request: Request) {
  let body: unknown;
  try {
    body = await readJsonObject(request);
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'], filingReady: false },
      { status: 422, headers: NO_STORE }
    );
  }

  const validation = validateBilingualAudioRequest(body);
  if (!validation.ok) {
    return NextResponse.json(
      { ok: false, errors: validation.errors, storageDecision: validation.storageDecision, filingReady: false },
      { status: 422, headers: NO_STORE }
    );
  }

  const payload = body as Record<string, unknown>;
  const action = payload.action;

  if (action === 'build_narration') {
    const narration = buildAccessibleNarrationPayload({
      // No String() coercion: a non-string itemId is malformed.
      itemId: typeof payload.itemId === 'string' ? payload.itemId.slice(0, 200) : '',
      locale: payload.locale,
      rate: payload.rate,
    });
    if (!narration.ok) {
      return NextResponse.json(
        { ok: false, errors: narration.errors, filingReady: false },
        { status: 422, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { ok: true, narration, policy: BILINGUAL_AUDIO_PARITY_POLICY, filingReady: false },
      { status: 200, headers: NO_STORE }
    );
  }

  if (action === 'compile_study_sheet') {
    const studySheet = compileBilingualAudioStudySheet({
      itemId: typeof payload.itemId === 'string' ? payload.itemId.slice(0, 200) : '',
      locale: payload.locale,
    });
    if (!studySheet.ok) {
      return NextResponse.json(
        { ok: false, errors: studySheet.errors, filingReady: false },
        { status: 422, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { ok: true, studySheet, policy: BILINGUAL_AUDIO_PARITY_POLICY, filingReady: false },
      { status: 200, headers: NO_STORE }
    );
  }

  if (action === 'validate_storage') {
    return NextResponse.json(
      { ok: true, storageDecision: validation.storageDecision, policy: BILINGUAL_AUDIO_PARITY_POLICY, filingReady: false },
      { status: 200, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      errors: ['Unknown action. Supported actions: build_narration, compile_study_sheet, validate_storage.'],
      filingReady: false,
    },
    { status: 422, headers: NO_STORE }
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

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

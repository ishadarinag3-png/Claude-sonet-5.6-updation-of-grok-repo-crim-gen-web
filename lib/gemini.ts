import { GoogleGenAI } from '@google/genai';
import { AiGuardError } from '@/lib/ai-route-guard.server';
import { resolveFeatureFlags } from '@/lib/staging-readiness.server';
import { EXTERNAL_AI_DISABLED_MESSAGE } from '@/lib/external-ai-disabled';
import {
  alertOnAiProviderFailure,
  type AiProviderFailureCategory,
  type AlertDispatcher,
  type AlertDispatchResult,
} from '@/lib/ops-alerting.server';
import {
  CorpusEmbeddingsIncompleteError,
  CorpusEmbeddingsTimeoutError,
} from '@/lib/corpus-embeddings.server';

/**
 * Fail-closed gate on the actual provider call path: every Gemini
 * client factory below calls this before touching the API key, and no
 * provider client is constructed outside this module (unit-locked).
 * External AI requires BOTH CLPA_EXTERNAL_AI_ENABLED=true AND
 * CLPA_OWNER_LIVE_APPROVAL=true, and CLPA_KILL_EXTERNAL_AI must not
 * be set: the kill switch overrides both enable flags, and an
 * invalid kill value also kills (fail-closed). Resolved through
 * resolveFeatureFlags().externalAi.effective so this gate can never
 * drift from the staging-readiness flag resolution — the enable flag
 * alone, approval alone, a set/invalid kill switch, or any
 * non-strict enable value keeps external AI off with the expected
 * OFF outcome (503, EXTERNAL_AI_DISABLED_MESSAGE). The kill value
 * itself is never echoed.
 */
export function assertExternalAiEnabled(): void {
  if (!resolveFeatureFlags().externalAi.effective) {
    throw new AiGuardError(EXTERNAL_AI_DISABLED_MESSAGE, 503);
  }
}

/**
 * The configured key, or a refusal. A blank/whitespace or placeholder
 * key is not configured: no provider client is constructed with it,
 * even when strict enable + owner approval are both present. The key
 * value itself is never echoed.
 */
function requireGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey.toLowerCase() === 'my_gemini_api_key') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.'
    );
  }
  return apiKey;
}

export function getGeminiClient(): GoogleGenAI {
  assertExternalAiEnabled();
  const apiKey = requireGeminiApiKey();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getGeminiBetaImageClient(): GoogleGenAI {
  assertExternalAiEnabled();
  const apiKey = requireGeminiApiKey();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: 300_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/** Stable client-visible code for an empty/unusable provider payload. */
export const AI_EMPTY_PROVIDER_RESPONSE_CODE = 'AI_EMPTY_PROVIDER_RESPONSE';

/**
 * Error text for classification only. A malformed error (throwing
 * message getter, Symbol, hostile toString) yields empty text and the
 * generic provider-failure outcome — classification never throws and
 * never echoes the value.
 */
function errorText(error: unknown): string {
  try {
    if (error instanceof Error) {
      const message: unknown = error.message;
      return typeof message === 'string' ? message : '';
    }
    return typeof error === 'string' ? error : '';
  } catch {
    return '';
  }
}

/**
 * Well-formed alert routing input, snapshotted with each field read
 * exactly once; anything else (including flipping/throwing getters)
 * alerts nothing.
 */
function snapshotAlertInput(
  input: unknown
): { operation: string; method: string; pathname: string; status: number } | null {
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
    const candidate = input as Record<string, unknown>;
    const operation = candidate.operation;
    const method = candidate.method;
    const pathname = candidate.pathname;
    const status = candidate.status;
    if (
      typeof operation !== 'string' || operation.trim().length === 0 ||
      typeof method !== 'string' || method.trim().length === 0 ||
      typeof pathname !== 'string' || pathname.trim().length === 0 ||
      !Number.isInteger(status) || (status as number) < 100 || (status as number) > 599
    ) {
      return null;
    }
    return { operation, method, pathname, status: status as number };
  } catch {
    return null;
  }
}

export function formatGeminiError(
  error: unknown
): { status: number; message: string; code?: string } {
  // Typed corpus-embedding failures (semantic-search shared cache)
  // classify like their route equivalents, checked before the string
  // matching below so counts/indexes in their internal messages can
  // never be misread as a 403/429/404 provider error, and no internal
  // detail leaks: the shared-computation timeout is the route
  // time-budget timeout (504, guard-style message, no code — the
  // guard 504 body carries none either), and incomplete corpus
  // vectors are an empty/unusable provider payload (502 with the
  // stable empty-provider code, like the route's empty query vector).
  if (error instanceof CorpusEmbeddingsTimeoutError) {
    // A malformed timeout declaration must not print NaN/Infinity.
    let timeoutMs: unknown;
    try { timeoutMs = error.timeoutMs; } catch { timeoutMs = undefined; }
    const seconds =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? ` (${Math.round(timeoutMs / 1000)}s)`
        : '';
    return {
      status: 504,
      message: `Semantic legal search exceeded the server time budget${seconds}. Please narrow your request and retry.`,
    };
  }
  if (error instanceof CorpusEmbeddingsIncompleteError) {
    return {
      status: 502,
      message: 'Unable to compute embedding vectors for search.',
      code: AI_EMPTY_PROVIDER_RESPONSE_CODE,
    };
  }
  const raw = errorText(error);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || /\b403\b/.test(raw)) {
    return {
      status: 403,
      message:
        'The Gemini API key could not authorize this request. Please check your key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || /\b429\b/.test(raw)) {
    return {
      status: 429,
      message:
        'Rate limit or paid-model quota reached. Switch to the Standard Free Tier mode or attach a billing-enabled API key in Settings > Secrets.',
    };
  }
  if (raw.includes('NOT_FOUND') || /\b404\b/.test(raw)) {
    return {
      status: 404,
      message:
        'The requested model is unavailable on this API key tier. Try the Standard Free Tier mode (Gemini 4 Hydrogen).',
    };
  }
  return {
    status: 500,
    message: 'An unexpected error occurred while contacting Gemini.',
  };
}


/**
 * Classify a route-catch error as an external-AI provider failure for
 * ops alerting, or null when it is not one. Mirrors the
 * formatGeminiError branches (whose 403/429/404 mappings are invisible
 * to the generic API 5xx alert) plus the missing-key error, the
 * route time-budget timeout and the typed corpus-embedding failures
 * (timeout as provider_timeout, incomplete vectors as
 * provider_empty_response — both warning, not the critical generic
 * provider_unavailable). Guard outcomes that are expected while
 * external AI is OFF (503 disabled), client disconnect (499), auth,
 * entitlement and quota-lease rejections are never provider failures.
 * Classification only: no provider call is made, external AI stays
 * OFF, and only the category label ever reaches an alert — never the
 * error message, prompt text or user content.
 */
export function classifyAiProviderFailure(
  error: unknown
): AiProviderFailureCategory | null {
  if (error instanceof CorpusEmbeddingsTimeoutError) {
    return 'provider_timeout';
  }
  if (error instanceof CorpusEmbeddingsIncompleteError) {
    return 'provider_empty_response';
  }
  if (error instanceof AiGuardError) {
    let status: unknown;
    try { status = error.status; } catch { status = undefined; }
    return status === 504 &&
      errorText(error).includes('exceeded the server time budget')
      ? 'provider_timeout'
      : null;
  }
  const raw = errorText(error);
  if (raw.startsWith('GEMINI_API_KEY is not configured')) {
    return 'provider_not_configured';
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || /\b403\b/.test(raw)) {
    return 'provider_auth_rejected';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || /\b429\b/.test(raw)) {
    return 'provider_quota_exhausted';
  }
  if (raw.includes('NOT_FOUND') || /\b404\b/.test(raw)) {
    return 'provider_model_unavailable';
  }
  return 'provider_unavailable';
}

/**
 * AI-route catch-block alerting hook. Classifies the error, stays
 * silent for non-provider guard outcomes, and claims the generic
 * api-server-error dedupe slot when the response is 5xx so the
 * observability wrapper does not double-alert the same failure
 * (provider failures mapped to 403/429/404 claim no slot: the generic
 * alert never fires for them). Never throws and never changes the
 * response the route is about to return; the alert provider stays
 * OFF (local log sink or fail-closed no-send).
 */
export async function alertOnAiRouteProviderFailure(
  error: unknown,
  input: { operation: string; method: string; pathname: string; status: number },
  alertDispatcher?: AlertDispatcher
): Promise<AlertDispatchResult | null> {
  try {
    const snapshot = snapshotAlertInput(input);
    if (!snapshot) return null;
    const category = classifyAiProviderFailure(error);
    if (!category) return null;
    return await alertOnAiProviderFailure(
      {
        category,
        operation: snapshot.operation,
        error,
        ...(snapshot.status >= 500
          ? {
              claimApiServerErrorSlot: {
                method: snapshot.method,
                pathname: snapshot.pathname,
                status: snapshot.status,
              },
            }
          : {}),
      },
      alertDispatcher
    );
  } catch {
    return null;
  }
}

/**
 * Empty/unusable provider payload returned as a 5xx by an AI route
 * (no SVG payload, no research interaction id, no embedding vector,
 * no answer/analysis text): reason-coded warning claiming the
 * generic api-server-error slot so the observability wrapper does
 * not double-alert. Never throws; the route response is unchanged.
 */
export async function alertOnAiEmptyProviderResponse(
  input: { operation: string; method: string; pathname: string; status: number },
  alertDispatcher?: AlertDispatcher
): Promise<AlertDispatchResult | null> {
  try {
    const snapshot = snapshotAlertInput(input);
    if (!snapshot) return null;
    return await alertOnAiProviderFailure(
      {
        category: 'provider_empty_response',
        operation: snapshot.operation,
        claimApiServerErrorSlot: {
          method: snapshot.method,
          pathname: snapshot.pathname,
          status: snapshot.status,
        },
      },
      alertDispatcher
    );
  } catch {
    return null;
  }
}

export type AiProviderTextResult =
  | { ok: true; text: string }
  | {
      ok: false;
      status: 502;
      code: typeof AI_EMPTY_PROVIDER_RESPONSE_CODE;
      error: string;
    };

/**
 * Gate a text-generating provider response: missing or
 * whitespace-only text is a provider failure, not an answer. Alerts
 * via alertOnAiEmptyProviderResponse (claiming the generic 5xx slot)
 * and returns a 502 result the route sends as a jsonNoStore error,
 * so clients can distinguish failure from a real answer. Non-empty
 * text is returned byte-identical. Usage commit/release is the
 * caller's concern and is untouched here: the provider did the work.
 */
export async function requireAiProviderText(
  input: {
    text: string | null | undefined;
    operation: string;
    method: string;
    pathname: string;
    error: string;
  },
  alertDispatcher?: AlertDispatcher
): Promise<AiProviderTextResult> {
  // Malformed input is an empty/unusable provider payload outcome
  // (502), never a throw and never a fabricated answer. Every field
  // is read exactly once: a flipping getter cannot pass the non-empty
  // check and then hand back empty/non-string text.
  let text: unknown;
  let operation: unknown;
  let method: unknown;
  let pathname: unknown;
  let errorMessage: unknown;
  let readable = false;
  try {
    if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
      const candidate = input as Record<string, unknown>;
      text = candidate.text;
      operation = candidate.operation;
      method = candidate.method;
      pathname = candidate.pathname;
      errorMessage = candidate.error;
      readable = true;
    }
  } catch {
    readable = false;
  }
  if (readable && typeof text === 'string' && text.trim().length > 0) {
    return { ok: true, text };
  }
  if (readable) {
    await alertOnAiEmptyProviderResponse(
      {
        operation: operation as string,
        method: method as string,
        pathname: pathname as string,
        status: 502,
      },
      alertDispatcher
    );
  }
  return {
    ok: false,
    status: 502,
    code: AI_EMPTY_PROVIDER_RESPONSE_CODE,
    error:
      readable && typeof errorMessage === 'string' && errorMessage.trim()
        ? errorMessage
        : 'Unable to generate a response.',
  };
}

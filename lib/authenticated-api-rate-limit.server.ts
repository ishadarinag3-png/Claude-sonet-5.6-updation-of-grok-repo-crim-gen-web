import {
  guardErrorToResponse,
  jsonNoStore,
  requireVerifiedAiCaller,
  type VerifiedAiCaller,
} from '@/lib/ai-route-guard.server';
import {
  withApiRateLimit,
  type EnforceApiRateLimitOptions,
} from '@/lib/api-rate-limit.server';

/**
 * Verified-identity wrapper for authenticated NON-AI API routes.
 *
 * The general limiter accepts a `uid` option, but that value is only as
 * trustworthy as its caller. This wrapper is the wiring that makes it
 * trustworthy: the Firebase ID token is verified first and the uid from
 * the verified token — never a header, query parameter or body field —
 * becomes the rate-limit identity (hashed inside the limiter before it
 * reaches the store). The verified caller is handed to the handler so
 * routes verify exactly once.
 *
 * Modes:
 * - `required` (default): no/invalid token → auth error before the
 *   handler and before any limiter bucket is consumed.
 * - `optional`: no Authorization header → anonymous IP/anon limiting and
 *   `null` caller, preserving routes whose disabled-state response must
 *   not depend on sign-in (billing checkout). A presented token is always
 *   verified; an invalid one is rejected, never downgraded to anonymous.
 *
 * This enables nothing: payments/external AI stay OFF, production still
 * fails closed without a durable shared store, and AI routes keep their
 * own guard (the general limiter refuses /api/ai/*).
 */

export interface VerifiedUidRateLimitConfig {
  mode?: 'required' | 'optional';
  /** Injectable for tests; defaults to Firebase token verification. */
  verifyCaller?: (req: Request) => Promise<VerifiedAiCaller>;
}

export async function withVerifiedUidApiRateLimit<
  M extends 'required' | 'optional' = 'required',
>(
  req: Request,
  options: EnforceApiRateLimitOptions,
  handler: (
    caller: M extends 'optional' ? VerifiedAiCaller | null : VerifiedAiCaller
  ) => Promise<Response>,
  config: VerifiedUidRateLimitConfig & { mode?: M } = {}
): Promise<Response> {
  const mode = config.mode ?? 'required';
  const hasAuthorization = Boolean(req.headers.get('authorization')?.trim());

  let caller: VerifiedAiCaller | null = null;
  if (mode === 'required' || hasAuthorization) {
    try {
      caller = await (config.verifyCaller ?? requireVerifiedAiCaller)(req);
    } catch (error) {
      return (
        guardErrorToResponse(error) ??
        jsonNoStore({ error: 'Unable to verify caller identity.' }, { status: 503 })
      );
    }
    if (!caller?.uid) {
      return jsonNoStore({ error: 'Unable to verify caller identity.' }, { status: 503 });
    }
  }

  // Strip any uid a route might pass: identity comes only from the
  // verified token above.
  const { uid: _ignoredCallerSuppliedUid, ...rest } = options;
  return withApiRateLimit(
    req,
    caller ? { ...rest, uid: caller.uid } : rest,
    () => handler(caller as M extends 'optional' ? VerifiedAiCaller | null : VerifiedAiCaller)
  );
}

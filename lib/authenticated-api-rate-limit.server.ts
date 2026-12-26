import net from 'node:net';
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identityUnavailable(): Response {
  return jsonNoStore({ error: 'Unable to verify caller identity.' }, { status: 503 });
}

/**
 * Snapshot and validate the verified principal exactly once. A malformed
 * declaration (non-string/blank/whitespace uid, truthy-string
 * emailVerified, non-string email/ip, NaN timestamps) or flipping
 * getters must never reach the handler, share a bucket with other
 * malformed principals, or key the limiter by one uid while the handler
 * acts on another. Email must be address-shaped, ip must be 'unknown'
 * or a plain IP (no comma lists/brackets/zone ids), factor/provider
 * must be plain tokens, timestamps whole seconds with auth not after
 * issue (+skew), and ownerClaim is normalised to a plain boolean so a
 * truthy declaration can never act as an owner signal. Returns a plain
 * snapshot, or null to fail closed.
 */
function snapshotVerifiedCaller(raw: unknown): VerifiedAiCaller | null {
  if (!isRecord(raw)) return null;
  let uid: unknown;
  let email: unknown;
  let emailVerified: unknown;
  let ip: unknown;
  let authTimeSeconds: unknown;
  let issuedAtSeconds: unknown;
  let ownerClaim: unknown;
  let secondFactor: unknown;
  let signInProvider: unknown;
  try {
    uid = raw.uid;
    email = raw.email;
    emailVerified = raw.emailVerified;
    ip = raw.ip;
    authTimeSeconds = raw.authTimeSeconds;
    issuedAtSeconds = raw.issuedAtSeconds;
    ownerClaim = raw.ownerClaim;
    secondFactor = raw.secondFactor;
    signInProvider = raw.signInProvider;
  } catch {
    return null;
  }
  if (
    typeof uid !== 'string' ||
    !uid ||
    uid.length > 128 ||
    uid !== uid.trim() ||
    /[\s\u0000-\u001f\u007f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/.test(uid) ||
    typeof email !== 'string' ||
    !email.trim() ||
    email.length > 320 ||
    /[\s\u0000-\u001f\u007f]/.test(email) ||
    // A verified principal's email must at least be address-shaped:
    // exactly one @, non-empty local/domain, no empty domain labels.
    !/^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/.test(
      email
    ) ||
    email.includes('..') ||
    email.startsWith('.') ||
    email.includes('.@') ||
    emailVerified !== true ||
    typeof ip !== 'string' ||
    !ip ||
    ip.length > 64 ||
    /[\s\u0000-\u001f\u007f%]/.test(ip) ||
    // The verifier produces 'unknown' or a canonical plain IP; a
    // comma list, bracketed or zone-scoped value is a forged shape.
    (ip !== 'unknown' && net.isIP(ip) === 0)
  ) {
    return null;
  }
  for (const stamp of [authTimeSeconds, issuedAtSeconds]) {
    // Whole seconds in a sane epoch range only: 0/negative or a
    // far-future declaration (year 2286+) is a bogus principal, not
    // a verified token time. Freshness/expiry stays the verifier's
    // job; this only refuses impossible declarations.
    if (
      stamp !== undefined &&
      (typeof stamp !== 'number' ||
        !Number.isInteger(stamp) ||
        stamp <= 0 ||
        stamp > 4_102_444_800)
    ) {
      return null;
    }
  }
  if (
    typeof authTimeSeconds === 'number' &&
    typeof issuedAtSeconds === 'number' &&
    authTimeSeconds > issuedAtSeconds + 300
  ) {
    return null;
  }
  for (const field of [secondFactor, signInProvider]) {
    if (
      field !== undefined &&
      (typeof field !== 'string' ||
        field.length < 1 ||
        field.length > 128 ||
        !/^[A-Za-z0-9._\-+/:=]+$/.test(field))
    ) {
      return null;
    }
  }
  return {
    uid,
    email,
    emailVerified: true,
    ip,
    authTimeSeconds: authTimeSeconds as number | undefined,
    issuedAtSeconds: issuedAtSeconds as number | undefined,
    // Normalise to a plain boolean: a truthy string/object claim must
    // never reach the handler as a flipping/truthy owner signal.
    ownerClaim: ownerClaim === true,
    secondFactor: secondFactor as string | undefined,
    signInProvider: signInProvider as string | undefined,
  };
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
  // Snapshot declarations once and allowlist them: a bogus mode
  // ('Optional', true, null) previously fell through to the anonymous
  // path, silently downgrading a required route; explicit-null or
  // non-function verifyCaller, malformed options/handler/req likewise
  // refuse 503 before any verification, bucket or handler work.
  let mode: unknown;
  let verifyCaller: unknown;
  try {
    if (!isRecord(config) || !isRecord(options) || typeof handler !== 'function') {
      return identityUnavailable();
    }
    mode = config.mode;
    verifyCaller = config.verifyCaller;
  } catch {
    return identityUnavailable();
  }
  if (mode !== undefined && mode !== 'required' && mode !== 'optional') {
    return identityUnavailable();
  }
  if (verifyCaller !== undefined && typeof verifyCaller !== 'function') {
    return identityUnavailable();
  }
  const resolvedMode = mode ?? 'required';

  let hasAuthorization: boolean;
  try {
    const headers: unknown = isRecord(req) ? req.headers : undefined;
    if (!isRecord(headers) && typeof headers !== 'function') {
      return identityUnavailable();
    }
    const get: unknown = (headers as { get?: unknown }).get;
    if (typeof get !== 'function') return identityUnavailable();
    const authorization: unknown = (get as (name: string) => unknown).call(
      headers,
      'authorization'
    );
    if (authorization !== null && authorization !== undefined && typeof authorization !== 'string') {
      return identityUnavailable();
    }
    // A presented-but-blank Authorization header is a malformed
    // credential, never an anonymous request: downgrading it would
    // let a presented token evade verification in optional mode.
    if (typeof authorization === 'string' && !authorization.trim()) {
      return identityUnavailable();
    }
    hasAuthorization = Boolean(authorization?.trim());
  } catch {
    return identityUnavailable();
  }

  let caller: VerifiedAiCaller | null = null;
  if (resolvedMode === 'required' || hasAuthorization) {
    let verified: unknown;
    try {
      verified = await (
        (verifyCaller as ((request: Request) => Promise<unknown>) | undefined) ??
        requireVerifiedAiCaller
      )(req);
    } catch (error) {
      return guardErrorToResponse(error) ?? identityUnavailable();
    }
    caller = snapshotVerifiedCaller(verified);
    if (!caller) return identityUnavailable();
  }

  // Strip any uid a route might pass: identity comes only from the
  // verified token above. Snapshot options once so flipping getters
  // cannot swap declarations between here and the limiter.
  let rest: EnforceApiRateLimitOptions;
  try {
    const { uid: _ignoredCallerSuppliedUid, ...snapshot } = options;
    // Snapshot nested env/policy declarations once too: flipping
    // getters inside them must not declare NODE_ENV=test / a tight
    // policy to one limiter read and production / a loose policy to
    // the next. Store/dispatcher/signal stay by reference (they are
    // behaviour, not declarations).
    if (isRecord(snapshot.env)) {
      snapshot.env = { ...snapshot.env };
    }
    if (isRecord(snapshot.policy)) {
      snapshot.policy = { ...snapshot.policy };
    }
    rest = snapshot;
  } catch {
    return identityUnavailable();
  }
  return withApiRateLimit(
    req,
    caller ? { ...rest, uid: caller.uid } : rest,
    async () => {
      const response: unknown = await handler(
        caller as M extends 'optional' ? VerifiedAiCaller | null : VerifiedAiCaller
      );
      // A handler resolving to a non-response must not mask as success.
      if (!(response instanceof Response)) {
        return jsonNoStore({ error: 'Internal error.' }, { status: 503 });
      }
      return response;
    }
  );
}

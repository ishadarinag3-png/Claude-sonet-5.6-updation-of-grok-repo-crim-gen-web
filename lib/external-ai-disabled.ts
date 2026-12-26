/**
 * Expected external-AI-OFF outcome marker (pure, dependency-free).
 *
 * While external AI is OFF pending owner authorization, every AI route
 * fails closed with an AiGuardError carrying exactly this message at
 * status 503, which guardErrorToResponse serializes as the sole-key
 * JSON body `{ error: <message> }` (no code field). That outcome is
 * the designed state, not a server fault, so the API observability
 * wrapper exempts exactly it from the generic api-server-error 5xx
 * alert — mirroring the /api/health exemption, whose dedicated alert
 * covers it. The match is deliberately exact (AI pathname, status 503,
 * sole `error` key, byte-identical message): arbitrary 503s on the
 * same routes (certificate fetch, durable/shared quota store, owner
 * identity — all of which carry a different message and/or a `code`)
 * and the marker at any other status or path still alert generically.
 */

export const EXTERNAL_AI_DISABLED_MESSAGE =
  'External AI is disabled pending explicit owner authorization.';

export function isExpectedExternalAiOffOutcome(
  pathname: string,
  status: number,
  body: unknown
): boolean {
  // No env value is consulted here: external AI stays OFF and this
  // exemption can never be widened by a truthy/bogus flag. Malformed
  // declarations (non-string pathname, string status, throwing body
  // getters) fail toward alerting, never throw and never exempt.
  if (status !== 503 || typeof pathname !== 'string') return false;
  if (
    pathname.length <= '/api/ai/'.length ||
    pathname.length > 512 ||
    !pathname.startsWith('/api/ai/') ||
    /[\\?#;\s\u0000-\u001f\u007f]/.test(pathname) ||
    pathname.includes('//') ||
    // Any percent-encoding (incl. double-encoded %252e) is a bogus
    // declaration for a plain AI pathname: decoding layers downstream
    // must never reinterpret an exempted path into another route.
    pathname.includes('%') ||
    pathname.split('/').some((segment) => segment === '.' || segment === '..')
  ) {
    return false;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  try {
    // Reflect.ownKeys, not Object.keys: a non-enumerable or
    // symbol-keyed extra field (e.g. a hidden `code`) defeats the
    // sole-key shape just as an enumerable one does.
    const keys = Reflect.ownKeys(body);
    if (keys.length !== 1 || keys[0] !== 'error') return false;
    const error: unknown = (body as { error?: unknown }).error;
    return error === EXTERNAL_AI_DISABLED_MESSAGE;
  } catch {
    return false;
  }
}

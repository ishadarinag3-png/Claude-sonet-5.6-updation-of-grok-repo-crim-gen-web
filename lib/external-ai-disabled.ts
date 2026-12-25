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
  if (status !== 503 || !pathname.startsWith('/api/ai/')) return false;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return (
    keys.length === 1 &&
    keys[0] === 'error' &&
    (body as { error?: unknown }).error === EXTERNAL_AI_DISABLED_MESSAGE
  );
}

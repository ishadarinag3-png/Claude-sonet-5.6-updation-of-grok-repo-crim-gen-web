/**
 * Edge-safe request-ID helpers shared by middleware (edge runtime) and
 * the server observability logger. No Node imports: middleware cannot
 * load the Node crypto module, so ID minting uses the Web Crypto global available
 * in both runtimes. Incoming IDs are correlation identifiers only and
 * are accepted solely when they match a strict bounded charset —
 * anything else (whitespace, header-injection shapes, overlong values)
 * is replaced with a fresh ID, never echoed.
 *
 * Malformed dependencies fail closed the same way: a throwing headers
 * object, a non-string header value, or a bogus/throwing
 * crypto.randomUUID (which could otherwise mint an invalid or shared
 * constant ID for every request) all fall back to a freshly generated
 * bounded ID instead of throwing into middleware/observability or
 * masking the request outcome.
 */

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

export function sanitizeRequestId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : null;
}

let fallbackCounter = 0;

function fallbackRequestId(): string {
  // Best-effort correlation only, but never invalid and never a shared
  // constant: time + monotonic counter + bounded random hex. Each random
  // draw is validated because a stubbed Math.random returning NaN/>=1
  // would otherwise index outside the hex alphabet.
  fallbackCounter = (fallbackCounter + 1) % 0xffffff;
  let random = '';
  for (let i = 0; i < 16; i += 1) {
    let draw = Number.NaN;
    try {
      draw = Math.random();
    } catch {
      draw = Number.NaN;
    }
    const index =
      typeof draw === 'number' && Number.isFinite(draw)
        ? Math.min(15, Math.max(0, Math.floor(draw * 16)))
        : (fallbackCounter + i) % 16;
    random += '0123456789abcdef'[index];
  }
  const stamp = Date.now().toString(36);
  const counter = fallbackCounter.toString(36).padStart(4, '0');
  return `req_${stamp}${counter}${random}`.slice(0, 128);
}

export function generateRequestId(): string {
  try {
    const cryptoGlobal: unknown = globalThis.crypto;
    if (
      cryptoGlobal !== null &&
      (typeof cryptoGlobal === 'object' || typeof cryptoGlobal === 'function')
    ) {
      // Read the method once: a flipping getter must not swap the
      // implementation between the typeof check and the call.
      const randomUUID: unknown = (
        cryptoGlobal as { randomUUID?: unknown }
      ).randomUUID;
      if (typeof randomUUID === 'function') {
        const minted: unknown = (randomUUID as () => unknown).call(cryptoGlobal);
        const valid = sanitizeRequestId(minted);
        // A minted ID must also not be a trivially shared constant shape
        // (all one repeated character) from a bogus polyfill.
        if (valid && !/^(.)\1+$/.test(valid.replace(/[-_.]/g, ''))) return valid;
      }
      const getRandomValues: unknown = (
        cryptoGlobal as { getRandomValues?: unknown }
      ).getRandomValues;
      if (typeof getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        (getRandomValues as (array: Uint8Array) => unknown).call(cryptoGlobal, bytes);
        let hex = '';
        for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
        if (!/^(.)\1+$/.test(hex)) return `req_${hex}`;
      }
    }
  } catch {
    // Fall through to the bounded fallback; minting must never throw.
  }
  return fallbackRequestId();
}

export function getOrCreateRequestId(headers?: Headers | null): string {
  try {
    const raw: unknown = headers;
    if (
      raw !== null &&
      raw !== undefined &&
      (typeof raw === 'object' || typeof raw === 'function')
    ) {
      const get: unknown = (raw as { get?: unknown }).get;
      if (typeof get === 'function') {
        const value: unknown = (get as (name: string) => unknown).call(
          raw,
          'x-request-id'
        );
        const valid = sanitizeRequestId(value);
        if (valid) return valid;
      }
    }
  } catch {
    // Malformed headers declaration: mint fresh, never throw or echo.
  }
  return generateRequestId();
}

export function requestIdHeaders(requestId: string): Record<string, string> {
  return { 'x-request-id': sanitizeRequestId(requestId) ?? generateRequestId() };
}

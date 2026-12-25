/**
 * Edge-safe request-ID helpers shared by middleware (edge runtime) and
 * the server observability logger. No Node imports: middleware cannot
 * load the Node crypto module, so ID minting uses the Web Crypto global available
 * in both runtimes. Incoming IDs are correlation identifiers only and
 * are accepted solely when they match a strict bounded charset —
 * anything else (whitespace, header-injection shapes, overlong values)
 * is replaced with a fresh ID, never echoed.
 */

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

export function sanitizeRequestId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export function generateRequestId(): string {
  const cryptoGlobal = globalThis.crypto;
  if (cryptoGlobal && typeof cryptoGlobal.randomUUID === 'function') {
    return cryptoGlobal.randomUUID();
  }
  // Last-resort fallback for exotic runtimes without Web Crypto UUIDs.
  // Still bounded/charset-safe; uniqueness is best-effort correlation only.
  let out = '';
  for (let i = 0; i < 32; i += 1) {
    out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    if (i === 7 || i === 11 || i === 15 || i === 19) out += '-';
  }
  return out;
}

export function getOrCreateRequestId(headers?: Headers | null): string {
  return sanitizeRequestId(headers?.get('x-request-id')) ?? generateRequestId();
}

export function requestIdHeaders(requestId: string): Record<string, string> {
  return { 'x-request-id': sanitizeRequestId(requestId) ?? generateRequestId() };
}

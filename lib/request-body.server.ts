// Server-only bounded JSON parsing. Do not trust Content-Length as the actual size.
export class RequestBodyError extends Error {
  readonly status: 400 | 413 | 415;
  constructor(message: string, status: 400 | 413 | 415) {
    super(message);
    this.name = 'RequestBodyError';
    this.status = status;
  }
}

export function assertJsonContentType(request: Request): void {
  const parts = (request.headers.get('content-type') || '').split(';');
  const mediaType = parts[0].trim().toLowerCase();
  const charset = parts.slice(1).map((v) => v.trim().toLowerCase()).find((v) => v.startsWith('charset='));
  if (charset && charset !== 'charset=utf-8' && charset !== 'charset="utf-8"') {
    throw new RequestBodyError('JSON request body must use UTF-8 charset.', 415);
  }
  if (mediaType !== 'application/json' && !mediaType.endsWith('+json')) {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
}

export async function readJsonObject(
  request: Request,
  maxBytes = 512 * 1024,
): Promise<Record<string, unknown>> {
  assertJsonContentType(request);
  const length = request.headers.get('content-length');
  if (length !== null && Number(length) > maxBytes) {
    throw new RequestBodyError('Request payload exceeds the maximum allowed size.', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestBodyError('Missing JSON request body.', 400);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        // Cancellation must not delay the rejection response.
        void reader.cancel().catch(() => {});
        throw new RequestBodyError('Request payload exceeds the maximum allowed size.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new RequestBodyError('Expected a JSON object.', 400);
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError('Malformed JSON request body.', 400);
  } finally {
    reader.releaseLock();
  }
}

export function bodyTooLargeResponse(error: unknown): Response | null {
  if (!(error instanceof RequestBodyError) || (error.status !== 413 && error.status !== 415)) return null;
  // Preserve the real status: 415 (wrong Content-Type/charset) must not be
  // reported as 413 (payload too large) — clients and monitors act on it.
  return Response.json({ ok: false, error: error.message, errors: [error.message] }, {
    status: error.status, headers: { 'Cache-Control': 'no-store' },
  });
}

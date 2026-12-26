// Server-only bounded JSON parsing. Do not trust Content-Length as the actual size.
//
// Fail-closed residuals (61ed956 pattern): a NaN/string/Infinity size
// bound silently unbounded the read (every comparison against NaN is
// false), bogus content-type kinds (`text/foo+json`, `application/+json`)
// and bogus/duplicate charset declarations were accepted, a malformed
// Content-Length was ignored, truthy non-boolean `done`/non-Uint8Array
// chunks could truncate-or-coerce the body, endless empty chunks looped
// forever, and a throwing reader cancel/releaseLock masked the real
// 413/success outcome. Malformed declarations now refuse with
// RequestBodyError; cleanup is best-effort and never masks the outcome.

const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024;
const MAX_JSON_DEPTH = 128;

export class RequestBodyError extends Error {
  readonly status: 400 | 413 | 415;
  constructor(message: string, status: 400 | 413 | 415) {
    // Normalise bogus declarations fail-closed instead of carrying a
    // forged status/message into response mapping.
    const safeMessage =
      typeof message === 'string' && message.trim() && message.length <= 512
        ? message
        : 'Malformed JSON request body.';
    super(safeMessage);
    this.name = 'RequestBodyError';
    this.status = status === 413 || status === 415 ? status : 400;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a header once; malformed request/headers declarations refuse. */
function headerValue(request: unknown, name: string): string | null {
  const headers: unknown = isRecord(request) ? request.headers : undefined;
  if (!isRecord(headers) && typeof headers !== 'function') {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
  const get: unknown = (headers as { get?: unknown }).get;
  if (typeof get !== 'function') {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
  let value: unknown;
  try {
    value = (get as (header: string) => unknown).call(headers, name);
  } catch {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
  return value;
}

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export function assertJsonContentType(request: Request): void {
  const contentType = headerValue(request, 'content-type') ?? '';
  const parts = contentType.split(';');
  const mediaType = parts[0].trim().toLowerCase();
  const slash = mediaType.indexOf('/');
  const type = slash === -1 ? '' : mediaType.slice(0, slash);
  const subtype = slash === -1 ? '' : mediaType.slice(slash + 1);
  const isJsonKind =
    type === 'application' &&
    TOKEN.test(subtype) &&
    (subtype === 'json' ||
      (subtype.endsWith('+json') && subtype.length > '+json'.length));
  if (!isJsonKind) {
    throw new RequestBodyError('Expected an application/json request body.', 415);
  }
  const seenParams = new Set<string>();
  for (const rawParam of parts.slice(1)) {
    const param = rawParam.trim();
    const eq = param.indexOf('=');
    if (!param || eq === -1) {
      throw new RequestBodyError('Expected an application/json request body.', 415);
    }
    const name = param.slice(0, eq).trim().toLowerCase();
    let value = param.slice(eq + 1).trim();
    if (!TOKEN.test(name) || seenParams.has(name)) {
      throw new RequestBodyError('Expected an application/json request body.', 415);
    }
    seenParams.add(name);
    if (value.startsWith('"') || value.endsWith('"')) {
      if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) {
        throw new RequestBodyError('Expected an application/json request body.', 415);
      }
      value = value.slice(1, -1);
    }
    if (!value || /[\s;"]/.test(value)) {
      throw new RequestBodyError('Expected an application/json request body.', 415);
    }
    if (name === 'charset' && value.toLowerCase() !== 'utf-8') {
      throw new RequestBodyError('JSON request body must use UTF-8 charset.', 415);
    }
  }
}

function assertBoundedJsonDepth(root: Record<string, unknown>): void {
  // Iterative walk: deeply nested JSON must not hand downstream code a
  // structure that overflows recursive validators/serialisers.
  const stack: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  while (stack.length > 0) {
    const { value, depth } = stack.pop() as { value: unknown; depth: number };
    if (depth > MAX_JSON_DEPTH) {
      throw new RequestBodyError('JSON request body is nested too deeply.', 400);
    }
    if (Array.isArray(value)) {
      for (const item of value) stack.push({ value: item, depth: depth + 1 });
    } else if (isRecord(value)) {
      for (const item of Object.values(value)) stack.push({ value: item, depth: depth + 1 });
    }
  }
}

export async function readJsonObject(
  request: Request,
  maxBytes = 512 * 1024,
): Promise<Record<string, unknown>> {
  // A NaN/string/Infinity/fractional bound would silently unbound (or
  // coerce) the read; refuse the declaration before touching the body.
  if (
    typeof maxBytes !== 'number' ||
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > MAX_JSON_BODY_BYTES
  ) {
    throw new RequestBodyError('Request size bound declaration is malformed; failing closed.', 400);
  }
  assertJsonContentType(request);
  const length = headerValue(request, 'content-length');
  if (length !== null) {
    const declared = length.trim();
    if (!/^(0|[1-9]\d{0,14})$/.test(declared)) {
      throw new RequestBodyError('Malformed Content-Length declaration.', 400);
    }
    if (Number(declared) > maxBytes) {
      throw new RequestBodyError('Request payload exceeds the maximum allowed size.', 413);
    }
  }

  let reader: {
    read: () => Promise<unknown>;
    cancel?: unknown;
    releaseLock?: unknown;
  };
  try {
    const body: unknown = isRecord(request) ? request.body : undefined;
    if (body === null || body === undefined) {
      throw new RequestBodyError('Missing JSON request body.', 400);
    }
    const getReader: unknown = (body as { getReader?: unknown }).getReader;
    if (typeof getReader !== 'function') {
      throw new RequestBodyError('Missing JSON request body.', 400);
    }
    const acquired: unknown = (getReader as () => unknown).call(body);
    if (!isRecord(acquired) && typeof acquired !== 'function') {
      throw new RequestBodyError('Missing JSON request body.', 400);
    }
    const read: unknown = (acquired as { read?: unknown }).read;
    if (typeof read !== 'function') {
      throw new RequestBodyError('Missing JSON request body.', 400);
    }
    reader = acquired as typeof reader;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError('Missing JSON request body.', 400);
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let bytes = 0;
  // Every non-empty chunk contributes >= 1 byte, so reads beyond
  // maxBytes + slack can only be empty-chunk looping.
  const maxReads = maxBytes + 1024;
  let reads = 0;
  try {
    while (true) {
      reads += 1;
      if (reads > maxReads) {
        throw new RequestBodyError('Malformed JSON request body.', 400);
      }
      const chunk: unknown = await reader.read();
      if (!isRecord(chunk)) {
        throw new RequestBodyError('Malformed JSON request body.', 400);
      }
      // Snapshot once; truthy non-boolean done must not truncate the body.
      const done: unknown = chunk.done;
      const value: unknown = chunk.value;
      if (done === true) break;
      if (done !== false || !(value instanceof Uint8Array)) {
        throw new RequestBodyError('Malformed JSON request body.', 400);
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        // Cancellation must not delay or mask the rejection response.
        try {
          const cancel: unknown = reader.cancel;
          if (typeof cancel === 'function') {
            const pending: unknown = (cancel as () => unknown).call(reader);
            if (
              pending !== null &&
              (typeof pending === 'object' || typeof pending === 'function') &&
              typeof (pending as { catch?: unknown }).catch === 'function'
            ) {
              void (pending as Promise<unknown>).catch(() => {});
            }
          }
        } catch {
          // Best-effort only; the 413 below is the outcome.
        }
        throw new RequestBodyError('Request payload exceeds the maximum allowed size.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new RequestBodyError('Expected a JSON object.', 400);
    }
    assertBoundedJsonDepth(parsed as Record<string, unknown>);
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError('Malformed JSON request body.', 400);
  } finally {
    try {
      const releaseLock: unknown = reader.releaseLock;
      if (typeof releaseLock === 'function') {
        (releaseLock as () => unknown).call(reader);
      }
    } catch {
      // Releasing the lock must never mask success or the real error.
    }
  }
}

export function bodyTooLargeResponse(error: unknown): Response | null {
  if (!(error instanceof RequestBodyError)) return null;
  // Snapshot once: a flipping status/message getter on a forged instance
  // must not change the mapped response or throw into the caller.
  let status: unknown;
  let message: unknown;
  try {
    status = error.status;
  } catch {
    return null;
  }
  if (status !== 413 && status !== 415) return null;
  try {
    message = error.message;
  } catch {
    message = undefined;
  }
  const safeMessage =
    typeof message === 'string' && message.trim() && message.length <= 512
      ? message
      : status === 413
        ? 'Request payload exceeds the maximum allowed size.'
        : 'Expected an application/json request body.';
  return Response.json({ ok: false, error: safeMessage, errors: [safeMessage] }, {
    status, headers: { 'Cache-Control': 'no-store' },
  });
}

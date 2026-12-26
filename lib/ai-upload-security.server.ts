import { detectConfidentialOrPiiContent } from '@/lib/storage-privacy-guard';

/**
 * Fail-closed gate for user uploads that may leave this server for external
 * AI. Client-declared MIME type and filename are never trusted on their own:
 * the byte signature (and, for OOXML, required internal parts) must agree
 * with both. Nothing here enables external AI; callers must still pass the
 * existing AI kill-switch/entitlement/quota guards.
 */
export const MAX_AI_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_AI_SVG_BYTES = 512 * 1024;

// Maps, not plain records: prototype-shaped extensions ('constructor',
// '__proto__', 'toString') must never resolve to inherited members.
const MIME_BY_EXTENSION = new Map<string, string>([
  ['pdf', 'application/pdf'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['txt', 'text/plain'],
  ['csv', 'text/csv'],
]);

const OOXML_REQUIRED_PART = new Map<string, string>([
  ['docx', 'word/document.xml'],
  ['xlsx', 'xl/workbook.xml'],
  ['pptx', 'ppt/presentation.xml'],
]);

const MAX_AI_UPLOAD_PROMPT_CHARS = 20_000;
const MAX_AI_UPLOAD_FILENAME_CHARS = 255;

export type AiUploadValidation =
  | { ok: true; mimeType: string; extension: string }
  | { ok: false; status: number; code: string; error: string };

function reject(status: number, code: string, error: string): AiUploadValidation {
  return { ok: false, status, code, error };
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function latin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 32_768;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function decodeUtf8Text(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Reject NUL and C0 controls other than tab/newline/carriage-return:
    // binary payloads renamed to .txt/.csv fail closed here.
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
    return text;
  } catch {
    return null;
  }
}

export interface AiUploadInput {
  bytes: Uint8Array;
  fileName: string;
  declaredMime: string;
  prompt?: string;
  externalAiConsent?: string | null;
  piiAttestation?: string | null;
}

export function validateAiUpload(input: AiUploadInput): AiUploadValidation {
  // Snapshot every declared field exactly once, inside a guard: a
  // flipping/throwing getter, a non-record input or a non-Uint8Array
  // `bytes` (string/array/DataView coercions) must refuse, never throw
  // into the route or validate one declaration and scan another.
  let rawBytes: unknown;
  let fileName: unknown;
  let declaredMimeRaw: unknown;
  let prompt: unknown;
  let externalAiConsent: unknown;
  let piiAttestation: unknown;
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return reject(400, 'AI_UPLOAD_MALFORMED', 'Uploaded file declaration is malformed.');
    }
    rawBytes = input.bytes;
    fileName = input.fileName;
    declaredMimeRaw = input.declaredMime;
    prompt = input.prompt;
    externalAiConsent = input.externalAiConsent;
    piiAttestation = input.piiAttestation;
  } catch {
    return reject(400, 'AI_UPLOAD_MALFORMED', 'Uploaded file declaration is malformed.');
  }
  if (!(rawBytes instanceof Uint8Array)) {
    return reject(400, 'AI_UPLOAD_MALFORMED', 'Uploaded file declaration is malformed.');
  }
  let bytes: Uint8Array;
  try {
    if (rawBytes.byteLength === 0) {
      return reject(400, 'AI_UPLOAD_EMPTY', 'Uploaded file is empty.');
    }
    if (rawBytes.byteLength > MAX_AI_UPLOAD_BYTES) {
      return reject(413, 'AI_UPLOAD_TOO_LARGE', 'File must be under 12 MB.');
    }
    // Private copy: later mutation/proxy traps on the caller's buffer
    // cannot change what was signature- and PII-checked.
    bytes = Uint8Array.from(rawBytes);
  } catch {
    return reject(400, 'AI_UPLOAD_MALFORMED', 'Uploaded file declaration is malformed.');
  }
  if (bytes.length === 0) {
    return reject(400, 'AI_UPLOAD_EMPTY', 'Uploaded file is empty.');
  }

  // Consent/PII gate runs before any content is accepted for external AI.
  // Exact string declarations only: truthy booleans/numbers/lookalikes
  // ('TRUE', ' true') are not consent.
  if (
    externalAiConsent !== 'true' ||
    piiAttestation !== 'no-confidential-pii'
  ) {
    return reject(
      403,
      'AI_UPLOAD_CONSENT_REQUIRED',
      'Explicit consent to external AI processing and attestation that the file contains no confidential client data or PII are required.'
    );
  }

  if (
    typeof fileName !== 'string' ||
    !fileName ||
    fileName.length > MAX_AI_UPLOAD_FILENAME_CHARS ||
    fileName !== fileName.trim() ||
    /[\\/\u0000-\u001f\u007f]/.test(fileName)
  ) {
    return reject(
      415,
      'AI_UPLOAD_TYPE_MISMATCH',
      'File extension and declared type must match an allowed document format.'
    );
  }
  if (prompt !== undefined && typeof prompt !== 'string') {
    return reject(400, 'AI_UPLOAD_MALFORMED', 'Uploaded file declaration is malformed.');
  }
  if (typeof prompt === 'string' && prompt.length > MAX_AI_UPLOAD_PROMPT_CHARS) {
    return reject(413, 'AI_UPLOAD_PROMPT_TOO_LARGE', 'Prompt is too large.');
  }

  const dot = fileName.lastIndexOf('.');
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  const expectedMime = MIME_BY_EXTENSION.get(extension);
  // Declared MIME: exact kind, optionally one well-formed UTF-8 charset
  // parameter. Bogus/duplicate/empty parameters are refused, not ignored.
  let declaredMime = '';
  let mimeParamsOk = typeof declaredMimeRaw === 'string';
  if (typeof declaredMimeRaw === 'string') {
    const parts = declaredMimeRaw.split(';');
    declaredMime = parts[0].trim().toLowerCase();
    const seen = new Set<string>();
    for (const rawParam of parts.slice(1)) {
      const param = rawParam.trim();
      const eq = param.indexOf('=');
      const name = eq === -1 ? '' : param.slice(0, eq).trim().toLowerCase();
      let value = eq === -1 ? '' : param.slice(eq + 1).trim();
      if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
        value = value.slice(1, -1);
      }
      if (
        name !== 'charset' ||
        seen.has(name) ||
        value.toLowerCase() !== 'utf-8'
      ) {
        mimeParamsOk = false;
      }
      seen.add(name);
    }
  }
  if (!expectedMime || !mimeParamsOk || declaredMime !== expectedMime) {
    return reject(
      415,
      'AI_UPLOAD_TYPE_MISMATCH',
      'File extension and declared type must match an allowed document format.'
    );
  }

  let textContent: string | null = null;
  const ooxmlRequiredPart = OOXML_REQUIRED_PART.get(extension);
  if (extension === 'pdf') {
    if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      return reject(415, 'AI_UPLOAD_SIGNATURE_MISMATCH', 'File bytes are not a PDF document.');
    }
    // PDF names may hex-escape characters (/Java#53cript); normalise
    // before the active-content scan so escapes cannot evade it.
    const body = latin1(bytes).replace(/#([0-9a-fA-F]{2})/g, (_m, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
    if (/\/(?:JavaScript|JS|OpenAction|AA|Launch|EmbeddedFile)\b/.test(body)) {
      return reject(415, 'AI_UPLOAD_ACTIVE_CONTENT', 'PDFs with scripts, launch actions or embedded files are not accepted for AI analysis.');
    }
  } else if (ooxmlRequiredPart !== undefined) {
    if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
      return reject(415, 'AI_UPLOAD_SIGNATURE_MISMATCH', 'File bytes are not an Office Open XML document.');
    }
    const body = latin1(bytes);
    const entryCount = body.split('PK\x03\x04').length - 1;
    if (entryCount > 2_000) {
      return reject(415, 'AI_UPLOAD_TOO_MANY_ENTRIES', 'Office document contains too many entries.');
    }
    if (
      !body.includes('[Content_Types].xml') ||
      !body.includes(ooxmlRequiredPart) ||
      /(?:^|[/\\])vbaProject\.bin/i.test(body) ||
      /macroEnabled/i.test(body)
    ) {
      return reject(415, 'AI_UPLOAD_SIGNATURE_MISMATCH', 'Office document structure does not match its declared format, or macros are present.');
    }
  } else {
    textContent = decodeUtf8Text(bytes);
    if (textContent === null) {
      return reject(415, 'AI_UPLOAD_SIGNATURE_MISMATCH', 'Text uploads must be valid UTF-8 without binary control bytes.');
    }
  }

  // Detectable PII/confidential markers block even with consent. Binary
  // document internals cannot be reliably text-scanned here, which is why
  // the explicit no-confidential-PII attestation above is mandatory. A
  // detector failure/malformed result blocks rather than passing.
  const scanned = [fileName, typeof prompt === 'string' ? prompt : '', textContent ?? ''].join('\n');
  let piiBlocked: boolean;
  try {
    const pii: unknown = detectConfidentialOrPiiContent(scanned);
    piiBlocked =
      typeof pii !== 'object' ||
      pii === null ||
      typeof (pii as { hasConfidentialOrPii?: unknown }).hasConfidentialOrPii !== 'boolean' ||
      (pii as { hasConfidentialOrPii: boolean }).hasConfidentialOrPii;
  } catch {
    piiBlocked = true;
  }
  if (piiBlocked || /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/.test(scanned)) {
    return reject(
      422,
      'AI_UPLOAD_PII_BLOCKED',
      'Possible confidential client data or PII was detected. Remove it or use an anonymised practice document; nothing was sent to external AI.'
    );
  }

  return { ok: true, mimeType: expectedMime, extension };
}

const DANGEROUS_SVG_ELEMENTS =
  'script|foreignObject|iframe|object|embed|link|meta|base|form|input|button|audio|video|image|use|animate|animateTransform|animateMotion|set|handler|listener';

/**
 * Conservative server-side sanitisation for AI-generated SVG. Dangerous
 * elements, event handlers, external references and style URLs are removed;
 * anything that is not a single bounded <svg> document fails closed. The
 * client still applies DOMPurify before rendering (defence in depth).
 */
export function sanitizeAiSvg(
  svg: string
): { ok: true; svg: string } | { ok: false; status: number; code: string; error: string } {
  // Non-string declarations refuse instead of coercing through
  // TextEncoder/toString or throwing on .trim. Length is checked before
  // encoding: UTF-8 bytes are never fewer than UTF-16 code units, so an
  // overlong string is over the byte bound without materialising it.
  if (typeof svg !== 'string') {
    return { ok: false, status: 502, code: 'AI_SVG_INVALID', error: 'Generated diagram was not a single valid SVG document.' };
  }
  if (svg.length > MAX_AI_SVG_BYTES || new TextEncoder().encode(svg).length > MAX_AI_SVG_BYTES) {
    return { ok: false, status: 502, code: 'AI_SVG_TOO_LARGE', error: 'Generated SVG exceeded the size limit.' };
  }
  const trimmed = svg.trim();
  if (!/^<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed) || (trimmed.match(/<svg[\s>]/gi) ?? []).length !== 1) {
    return { ok: false, status: 502, code: 'AI_SVG_INVALID', error: 'Generated diagram was not a single valid SVG document.' };
  }

  let clean = trimmed;
  clean = clean.replace(new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '');
  clean = clean.replace(new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b[^>]*\\/?>`, 'gi'), '');
  // Event handlers and javascript:/data:/external references. Attribute
  // separators include '/' (`<rect/onload=...>`, `<a/href=...>`) and
  // unquoted values, both of which browsers still parse as attributes.
  clean = clean.replace(/[\s/]+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(
    /[\s/]+(?:href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, doubleQuoted: string, singleQuoted: string, bare: string) => {
      const value = (doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
      return value.startsWith('#') ? match : '';
    }
  );
  // xml:base can retarget fragment references at an external document.
  clean = clean.replace(/[\s/]+xml:base\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Inline styles carrying URLs or script expressions (quoted or bare).
  clean = clean.replace(
    /[\s/]+style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, doubleQuoted: string, singleQuoted: string, bare: string) => {
      const value = doubleQuoted ?? singleQuoted ?? bare ?? '';
      return /url\s*\(|expression\s*\(|javascript:|@import/i.test(value) ? '' : match;
    }
  );
  clean = clean.replace(/<style\b[\s\S]*?<\/style\s*>/gi, (block) =>
    /url\s*\(|@import|expression\s*\(|javascript:/i.test(block) ? '' : block
  );

  // Final residual scan on an entity-decoded copy so numeric-entity
  // spellings (&#106;avascript:, url(&#104;ttps:...)) cannot evade it,
  // plus any non-fragment href/src that survived the removals above.
  const decoded = clean
    .replace(/&#x([0-9a-fA-F]+);?/g, (_m, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);?/g, (_m, dec: string) =>
      String.fromCharCode(Number.parseInt(dec, 10))
    )
    .replace(/&(colon|tab|newline);/gi, ':');
  let residualHref = false;
  for (const match of clean.matchAll(/[\s/](?:href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!value.startsWith('#')) residualHref = true;
  }
  if (
    residualHref ||
    new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b`, 'i').test(clean) ||
    /[\s/]on[a-z]+\s*=/i.test(clean) ||
    /javascript:|data:text\/html|url\s*\(|expression\s*\(|@import/i.test(decoded)
  ) {
    return { ok: false, status: 502, code: 'AI_SVG_UNSAFE', error: 'Generated SVG contained unsafe content and was discarded.' };
  }
  return { ok: true, svg: clean };
}

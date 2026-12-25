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

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
};

const OOXML_REQUIRED_PART: Record<string, string> = {
  docx: 'word/document.xml',
  xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml',
};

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
  const { bytes, fileName } = input;
  if (bytes.length === 0) {
    return reject(400, 'AI_UPLOAD_EMPTY', 'Uploaded file is empty.');
  }
  if (bytes.length > MAX_AI_UPLOAD_BYTES) {
    return reject(413, 'AI_UPLOAD_TOO_LARGE', 'File must be under 12 MB.');
  }

  // Consent/PII gate runs before any content is accepted for external AI.
  if (
    input.externalAiConsent !== 'true' ||
    input.piiAttestation !== 'no-confidential-pii'
  ) {
    return reject(
      403,
      'AI_UPLOAD_CONSENT_REQUIRED',
      'Explicit consent to external AI processing and attestation that the file contains no confidential client data or PII are required.'
    );
  }

  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  const expectedMime = MIME_BY_EXTENSION[extension];
  const declaredMime = input.declaredMime.trim().toLowerCase().split(';')[0].trim();
  if (!expectedMime || declaredMime !== expectedMime) {
    return reject(
      415,
      'AI_UPLOAD_TYPE_MISMATCH',
      'File extension and declared type must match an allowed document format.'
    );
  }

  let textContent: string | null = null;
  if (extension === 'pdf') {
    if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      return reject(415, 'AI_UPLOAD_SIGNATURE_MISMATCH', 'File bytes are not a PDF document.');
    }
    const body = latin1(bytes);
    if (/\/(?:JavaScript|JS|OpenAction|AA|Launch|EmbeddedFile)\b/.test(body)) {
      return reject(415, 'AI_UPLOAD_ACTIVE_CONTENT', 'PDFs with scripts, launch actions or embedded files are not accepted for AI analysis.');
    }
  } else if (extension in OOXML_REQUIRED_PART) {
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
      !body.includes(OOXML_REQUIRED_PART[extension]) ||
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
  // the explicit no-confidential-PII attestation above is mandatory.
  const scanned = [fileName, input.prompt ?? '', textContent ?? ''].join('\n');
  const pii = detectConfidentialOrPiiContent(scanned);
  if (pii.hasConfidentialOrPii || /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/.test(scanned)) {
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
  if (new TextEncoder().encode(svg).length > MAX_AI_SVG_BYTES) {
    return { ok: false, status: 502, code: 'AI_SVG_TOO_LARGE', error: 'Generated SVG exceeded the size limit.' };
  }
  const trimmed = svg.trim();
  if (!/^<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed) || (trimmed.match(/<svg[\s>]/gi) ?? []).length !== 1) {
    return { ok: false, status: 502, code: 'AI_SVG_INVALID', error: 'Generated diagram was not a single valid SVG document.' };
  }

  let clean = trimmed;
  clean = clean.replace(new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '');
  clean = clean.replace(new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b[^>]*\\/?>`, 'gi'), '');
  // Event handlers and javascript:/data:/external references.
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(
    /\s+(?:href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, doubleQuoted: string, singleQuoted: string, bare: string) => {
      const value = (doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
      return value.startsWith('#') ? match : '';
    }
  );
  // Inline styles carrying URLs or script expressions.
  clean = clean.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (match, doubleQuoted: string, singleQuoted: string) => {
      const value = doubleQuoted ?? singleQuoted ?? '';
      return /url\s*\(|expression\s*\(|javascript:/i.test(value) ? '' : match;
    }
  );
  clean = clean.replace(/<style\b[\s\S]*?<\/style\s*>/gi, (block) =>
    /url\s*\(|@import|expression\s*\(|javascript:/i.test(block) ? '' : block
  );

  if (
    new RegExp(`<(${DANGEROUS_SVG_ELEMENTS})\\b`, 'i').test(clean) ||
    /\son[a-z]+\s*=/i.test(clean) ||
    /javascript:|data:text\/html/i.test(clean)
  ) {
    return { ok: false, status: 502, code: 'AI_SVG_UNSAFE', error: 'Generated SVG contained unsafe content and was discarded.' };
  }
  return { ok: true, svg: clean };
}

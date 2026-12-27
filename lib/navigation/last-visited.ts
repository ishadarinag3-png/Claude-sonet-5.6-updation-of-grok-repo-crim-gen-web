/**
 * Persisted last-visited record ('clpa_last_visited' in localStorage).
 *
 * Persisted state is runtime-derived input, not trusted app data: a
 * shared device, browser extension, future writer or an earlier script
 * injection could plant a record whose href is rendered as the Continue
 * Learning "Resume Learning" link. Validation therefore fails closed,
 * mirroring lib/navigation/back.ts (safeParentHref), the chamber
 * bookmark sanitiser in lib/chamber-workspace.ts and the AI-chamber
 * internal-href guard: only a same-origin absolute path may pass, and
 * every rendered field must be a bounded string. Anything else is
 * discarded whole rather than partially trusted.
 */

export interface LastVisitedRecord {
  title: string;
  href: string;
  directoryTitle: string;
  directoryHref: string;
  visitedAt: string;
}

const MAX_HREF_LENGTH = 2048;
const MAX_TITLE_LENGTH = 300;
const MAX_RAW_LENGTH = 8192;

/**
 * Only internal absolute paths: a single leading slash, no
 * scheme/authority, backslash, whitespace/control characters, or
 * dot-segment traversal (raw or percent-encoded).
 */
export function isSafeInternalPath(href: unknown): href is string {
  if (
    typeof href !== 'string' ||
    href.length === 0 ||
    href.length > MAX_HREF_LENGTH ||
    !href.startsWith('/') ||
    href.startsWith('//') ||
    /[\s\\\u0000-\u001f\u007f]/.test(href)
  ) {
    return false;
  }
  const path = href.split(/[?#]/, 1)[0];
  for (const segment of path.split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return false;
    }
    const bare = decoded.replace(/;.*$/, '');
    if (bare === '.' || bare === '..' || decoded.includes('/') || decoded.includes('\\')) {
      return false;
    }
  }
  return true;
}

function boundedTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_TITLE_LENGTH) return null;
  return trimmed;
}

/**
 * Parse a persisted (raw JSON string) or candidate (object) record.
 * Returns a fresh record with only the known fields, or null when any
 * field is malformed — never a cast of untrusted shape.
 */
export function parseLastVisitedRecord(raw: unknown): LastVisitedRecord | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw || raw.length > MAX_RAW_LENGTH) return null;
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;

  const title = boundedTitle(record.title);
  const directoryTitle = boundedTitle(record.directoryTitle);
  if (!title || !directoryTitle) return null;
  if (!isSafeInternalPath(record.href) || !isSafeInternalPath(record.directoryHref)) {
    return null;
  }
  if (
    typeof record.visitedAt !== 'string' ||
    record.visitedAt.length > 64 ||
    Number.isNaN(Date.parse(record.visitedAt))
  ) {
    return null;
  }
  return {
    title,
    href: record.href,
    directoryTitle,
    directoryHref: record.directoryHref,
    visitedAt: record.visitedAt,
  };
}

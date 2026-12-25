/**
 * Opaque signed cursor pagination + facet aggregation for judgment
 * search (server-only; node:crypto HMAC).
 *
 * Fail-closed contract:
 * - A cursor is base64url(payload).base64url(HMAC-SHA256). The payload
 *   carries only the sort position (score, decisionDate, id), a
 *   fingerprint of the query/filters/principal it was issued for, and
 *   an expiry. It never carries document text, titles or counts, and
 *   it is not readable or forgeable by the client: tampering, a wrong
 *   secret, a fingerprint mismatch (replaying a cursor against another
 *   query, filter set or principal) or expiry all reject with a typed
 *   400 — never a silent restart from page one, which would duplicate
 *   results and could widen visibility.
 * - No secret (or a short one) means no cursors at all: issuance and
 *   validation throw CURSOR_UNAVAILABLE (503). There is deliberately
 *   no default/fallback secret; the route reads
 *   CLPA_SEARCH_CURSOR_SECRET from server env (or an injected dep).
 * - Ordering is the adapter's deterministic order — score desc,
 *   decisionDate desc, id asc — so tied score/date pages are stable
 *   with no duplicates or skips. A live backend must implement the
 *   same tie-break (search-after on the same three keys).
 * - Facets are allowlisted to court/year/level only. Aggregation
 *   defensively skips Level D items even if a caller passes them, so
 *   quarantined records cannot leak through counts; callers must
 *   still aggregate only over the visibility-filtered match set
 *   (the adapter does), never over the raw corpus or a single page.
 * Gate 0 remains open, Level A count remains 0, pilot corpus is not
 * integrated: this is interface/infrastructure only, no coverage claim.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const DEFAULT_SEARCH_PAGE_SIZE = 20;
export const MAX_SEARCH_PAGE_SIZE = 50;
export const DEFAULT_CURSOR_TTL_MS = 15 * 60_000;
export const MAX_CURSOR_TTL_MS = 60 * 60_000;
export const MAX_CURSOR_LENGTH = 512;
export const MIN_CURSOR_SECRET_LENGTH = 32;

export type SearchFacetName = 'court' | 'year' | 'level';
export const SEARCH_FACET_NAMES: readonly SearchFacetName[] = ['court', 'year', 'level'];

export interface SearchFacetBucket {
  value: string;
  count: number;
}
export type SearchFacets = Partial<Record<SearchFacetName, SearchFacetBucket[]>>;

/** Structural minimum for facet aggregation (SearchResultItem satisfies it). */
export interface FacetableItem {
  court: string;
  decisionDate: string;
  authenticationLevel: string;
}

/** Sort position a cursor points at (last item of the previous page). */
export interface SearchCursorPosition {
  score: number;
  decisionDate: string;
  id: string;
}

export class SearchCursorError extends Error {
  readonly status: number;
  readonly code: 'INVALID_CURSOR' | 'CURSOR_EXPIRED' | 'INVALID_FACET' | 'CURSOR_UNAVAILABLE';

  constructor(code: SearchCursorError['code'], message: string, status = 400) {
    super(message);
    this.name = 'SearchCursorError';
    this.code = code;
    this.status = status;
  }
}

function requireSecret(secret: string | undefined): string {
  if (typeof secret !== 'string' || secret.length < MIN_CURSOR_SECRET_LENGTH) {
    throw new SearchCursorError(
      'CURSOR_UNAVAILABLE',
      'Search cursor signing is not configured; cursor pagination fails closed.',
      503
    );
  }
  return secret;
}

/** Canonical (key-sorted) JSON so fingerprints are order-insensitive. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/** Fingerprint binding a cursor to its query/filters/principal context. */
export function searchCursorFingerprint(context: unknown): string {
  return createHash('sha256').update(canonical(context), 'utf8').digest('hex');
}

export interface SearchCursorOptions {
  secret?: string;
  fingerprint: string;
  nowMs: number;
  ttlMs?: number;
}

export function encodeSearchCursor(
  position: SearchCursorPosition,
  options: SearchCursorOptions
): string {
  const secret = requireSecret(options.secret);
  const ttl = Math.min(options.ttlMs ?? DEFAULT_CURSOR_TTL_MS, MAX_CURSOR_TTL_MS);
  if (!Number.isFinite(ttl) || ttl < 1) {
    throw new SearchCursorError('CURSOR_UNAVAILABLE', 'Cursor TTL is out of bounds.', 503);
  }
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      fp: options.fingerprint,
      s: position.score,
      d: position.decisionDate,
      id: position.id,
      exp: options.nowMs + ttl,
    }),
    'utf8'
  ).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  return `${payload}.${signature}`;
}

function invalidCursor(message: string): SearchCursorError {
  return new SearchCursorError('INVALID_CURSOR', message);
}

export function decodeSearchCursor(
  cursor: unknown,
  options: SearchCursorOptions
): SearchCursorPosition {
  const secret = requireSecret(options.secret);
  if (
    typeof cursor !== 'string' ||
    cursor.length === 0 ||
    cursor.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cursor)
  ) {
    throw invalidCursor('The search cursor is malformed.');
  }
  const [payload, signature] = cursor.split('.') as [string, string];
  const expected = createHmac('sha256', secret).update(payload, 'utf8').digest();
  const provided = Buffer.from(signature, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw invalidCursor('The search cursor signature is invalid.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor('The search cursor payload is invalid.');
  }
  const p = parsed as Record<string, unknown> | null;
  if (
    !p ||
    typeof p !== 'object' ||
    p.v !== 1 ||
    typeof p.fp !== 'string' ||
    typeof p.s !== 'number' ||
    !Number.isFinite(p.s) ||
    typeof p.d !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(p.d) ||
    typeof p.id !== 'string' ||
    p.id.length === 0 ||
    p.id.length > 128 ||
    typeof p.exp !== 'number' ||
    !Number.isFinite(p.exp)
  ) {
    throw invalidCursor('The search cursor payload is invalid.');
  }
  if (p.fp !== options.fingerprint) {
    throw invalidCursor('The search cursor does not belong to this search.');
  }
  if (options.nowMs > p.exp) {
    throw new SearchCursorError('CURSOR_EXPIRED', 'The search cursor has expired; restart the search.');
  }
  return { score: p.s, decisionDate: p.d, id: p.id };
}

/** Deterministic search order: score desc, decisionDate desc, id asc. */
export function compareSearchPosition(a: SearchCursorPosition, b: SearchCursorPosition): number {
  return (
    b.score - a.score ||
    (a.decisionDate < b.decisionDate ? 1 : a.decisionDate > b.decisionDate ? -1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** True when `item` sorts strictly after the cursor position. */
export function isAfterCursorPosition(
  item: SearchCursorPosition,
  cursor: SearchCursorPosition
): boolean {
  return compareSearchPosition(item, cursor) > 0;
}

export function resolveSearchPageSize(requested: number | undefined): number {
  if (requested === undefined) return DEFAULT_SEARCH_PAGE_SIZE;
  if (!Number.isInteger(requested) || requested < 1) {
    throw new SearchCursorError('INVALID_CURSOR', 'Page size must be a positive integer.');
  }
  return Math.min(requested, MAX_SEARCH_PAGE_SIZE);
}

export function assertSearchFacetNames(
  facets: readonly string[] | undefined
): SearchFacetName[] {
  if (facets === undefined) return [];
  if (
    !Array.isArray(facets) ||
    facets.length > SEARCH_FACET_NAMES.length ||
    new Set(facets).size !== facets.length ||
    facets.some((f) => !(SEARCH_FACET_NAMES as readonly string[]).includes(f))
  ) {
    throw new SearchCursorError(
      'INVALID_FACET',
      `Facet names are allowlisted to: ${SEARCH_FACET_NAMES.join(', ')}.`
    );
  }
  return facets as SearchFacetName[];
}

/**
 * Aggregate allowlisted facets over a visibility-filtered match set.
 * Level D items are skipped defensively: quarantined records must
 * never contribute to any count. Buckets sort count desc, value asc.
 */
export function aggregateSearchFacets(
  items: readonly FacetableItem[],
  requested: readonly SearchFacetName[] | undefined
): SearchFacets {
  const names = assertSearchFacetNames(requested);
  const visible = items.filter((item) => item.authenticationLevel !== 'D');
  const facets: SearchFacets = {};
  for (const name of names) {
    const counts = new Map<string, number>();
    for (const item of visible) {
      const value =
        name === 'court'
          ? item.court
          : name === 'year'
            ? item.decisionDate.slice(0, 4)
            : item.authenticationLevel;
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    facets[name] = [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  }
  return facets;
}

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

function invalidCursor(message: string): SearchCursorError {
  return new SearchCursorError('INVALID_CURSOR', message);
}

/** Real calendar date, yyyy-mm-dd (2025-02-30 is not a sort position). */
function isRealDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const year = Number(m[1]); const month = Number(m[2]); const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

/**
 * Snapshot a sort position reading each field exactly once, so a
 * flipping getter cannot validate as one position and page as
 * another. Malformed positions (NaN/string score, impossible date,
 * empty/non-string id) refuse typed instead of comparing as "equal"
 * and silently widening the page.
 */
function snapshotPosition(value: unknown): SearchCursorPosition {
  let score: unknown; let decisionDate: unknown; let id: unknown;
  try {
    if (!value || typeof value !== 'object') throw new Error('not a record');
    const v = value as Record<string, unknown>;
    score = v.score; decisionDate = v.decisionDate; id = v.id;
  } catch {
    throw invalidCursor('The search cursor position is malformed.');
  }
  if (
    typeof score !== 'number' || !Number.isFinite(score) ||
    !isRealDate(decisionDate) ||
    typeof id !== 'string' || id.length === 0 || id.length > 128
  ) {
    throw invalidCursor('The search cursor position is malformed.');
  }
  return { score, decisionDate, id };
}

interface SnapshotOptions {
  secret: string;
  fingerprint: string;
  nowMs: number;
  ttlMs: number | undefined;
}

/**
 * Snapshot cursor options reading each field exactly once. A NaN or
 * string clock must never mint a never-expiring cursor or revive an
 * expired one (every NaN comparison is false); a non-string/empty
 * fingerprint must never bind a cursor to a guessable context.
 */
function snapshotOptions(options: unknown): SnapshotOptions {
  let secret: unknown; let fingerprint: unknown; let nowMs: unknown; let ttlMs: unknown;
  try {
    if (!options || typeof options !== 'object') throw new Error('not a record');
    const o = options as Record<string, unknown>;
    secret = o.secret; fingerprint = o.fingerprint; nowMs = o.nowMs; ttlMs = o.ttlMs;
  } catch {
    throw new SearchCursorError(
      'CURSOR_UNAVAILABLE', 'Search cursor options are malformed; cursor pagination fails closed.', 503);
  }
  const checkedSecret = requireSecret(secret as string | undefined);
  if (
    typeof fingerprint !== 'string' || fingerprint.length === 0 || fingerprint.length > 256 ||
    typeof nowMs !== 'number' || !Number.isFinite(nowMs) ||
    (ttlMs !== undefined &&
      (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs < 1))
  ) {
    throw new SearchCursorError(
      'CURSOR_UNAVAILABLE', 'Search cursor options are malformed; cursor pagination fails closed.', 503);
  }
  return { secret: checkedSecret, fingerprint, nowMs, ttlMs: ttlMs as number | undefined };
}

/**
 * Canonical (key-sorted) JSON so fingerprints are order-insensitive.
 * Plain data only: undefined/function/symbol/bigint/NaN/Infinity,
 * class instances (Date/Map/Set), accessors, symbol keys and cycles
 * refuse typed instead of JSON-coercing into collisions (undefined,
 * NaN and a function all stringify like null, which would let a
 * cursor replay across different query/principal contexts).
 */
function canonical(value: unknown, seen = new Set<object>(), depth = 0): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw invalidCursor('The search cursor context is malformed.');
    return JSON.stringify(value === 0 ? 0 : value);
  }
  if (typeof value !== 'object' || depth > 16 || seen.has(value)) {
    throw invalidCursor('The search cursor context is malformed.');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw invalidCursor('The search cursor context is malformed.');
      }
      const parts: string[] = [];
      for (let i = 0; i < value.length; i += 1) {
        const d = Object.getOwnPropertyDescriptor(value, i);
        if (!d || !('value' in d)) throw invalidCursor('The search cursor context is malformed.');
        parts.push(canonical(d.value, seen, depth + 1));
      }
      return `[${parts.join(',')}]`;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw invalidCursor('The search cursor context is malformed.');
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw invalidCursor('The search cursor context is malformed.');
    }
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const entries: [string, string][] = [];
    for (const key of Object.keys(descriptors).sort()) {
      const d = descriptors[key];
      if (!d.enumerable || !('value' in d)) {
        throw invalidCursor('The search cursor context is malformed.');
      }
      entries.push([key, canonical(d.value, seen, depth + 1)]);
    }
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${v}`).join(',')}}`;
  } finally {
    seen.delete(value);
  }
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
  const opts = snapshotOptions(options);
  const pos = snapshotPosition(position);
  const ttl = Math.min(opts.ttlMs ?? DEFAULT_CURSOR_TTL_MS, MAX_CURSOR_TTL_MS);
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      fp: opts.fingerprint,
      s: pos.score,
      d: pos.decisionDate,
      id: pos.id,
      exp: opts.nowMs + ttl,
    }),
    'utf8'
  ).toString('base64url');
  const signature = createHmac('sha256', opts.secret).update(payload, 'utf8').digest('base64url');
  return `${payload}.${signature}`;
}

export function decodeSearchCursor(
  cursor: unknown,
  options: SearchCursorOptions
): SearchCursorPosition {
  const opts = snapshotOptions(options);
  if (
    typeof cursor !== 'string' ||
    cursor.length === 0 ||
    cursor.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cursor)
  ) {
    throw invalidCursor('The search cursor is malformed.');
  }
  const [payload, signature] = cursor.split('.') as [string, string];
  const expected = createHmac('sha256', opts.secret).update(payload, 'utf8').digest();
  const provided = Buffer.from(signature, 'base64url');
  // Canonical encoding only: non-canonical base64url spellings of the
  // same bytes are a second, forgeable-looking form of the cursor.
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected) ||
    provided.toString('base64url') !== signature ||
    Buffer.from(payload, 'base64url').toString('base64url') !== payload
  ) {
    throw invalidCursor('The search cursor signature is invalid.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor('The search cursor payload is invalid.');
  }
  const p = parsed as Record<string, unknown> | null;
  // Exact payload shape: extra keys (offset, level, mode...) are never
  // honoured, so a signed-but-extended payload cannot widen the page.
  if (
    !p ||
    typeof p !== 'object' ||
    Array.isArray(p) ||
    Object.keys(p).sort().join(',') !== 'd,exp,fp,id,s,v' ||
    p.v !== 1 ||
    typeof p.fp !== 'string' ||
    typeof p.s !== 'number' ||
    !Number.isFinite(p.s) ||
    !isRealDate(p.d) ||
    typeof p.id !== 'string' ||
    p.id.length === 0 ||
    p.id.length > 128 ||
    typeof p.exp !== 'number' ||
    !Number.isFinite(p.exp)
  ) {
    throw invalidCursor('The search cursor payload is invalid.');
  }
  if (p.fp !== opts.fingerprint) {
    throw invalidCursor('The search cursor does not belong to this search.');
  }
  // Issuance caps TTL at MAX_CURSOR_TTL_MS; a payload expiring further
  // out was not minted by encodeSearchCursor for this clock.
  if (p.exp - opts.nowMs > MAX_CURSOR_TTL_MS) {
    throw invalidCursor('The search cursor payload is invalid.');
  }
  if (opts.nowMs > p.exp) {
    throw new SearchCursorError('CURSOR_EXPIRED', 'The search cursor has expired; restart the search.');
  }
  return { score: p.s, decisionDate: p.d as string, id: p.id };
}

/** Deterministic search order: score desc, decisionDate desc, id asc. */
export function compareSearchPosition(a: SearchCursorPosition, b: SearchCursorPosition): number {
  const pa = snapshotPosition(a);
  const pb = snapshotPosition(b);
  return (
    pb.score - pa.score ||
    (pa.decisionDate < pb.decisionDate ? 1 : pa.decisionDate > pb.decisionDate ? -1 : 0) ||
    (pa.id < pb.id ? -1 : pa.id > pb.id ? 1 : 0)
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
  // Snapshot element-by-element (each read once) and return a copy:
  // a flipping getter or later caller mutation cannot widen the
  // allowlisted set after validation.
  let snapshot: unknown[];
  try {
    if (!Array.isArray(facets)) throw new Error('not an array');
    snapshot = [];
    for (let i = 0; i < facets.length; i += 1) snapshot.push(facets[i]);
  } catch {
    throw new SearchCursorError(
      'INVALID_FACET',
      `Facet names are allowlisted to: ${SEARCH_FACET_NAMES.join(', ')}.`
    );
  }
  if (
    snapshot.length > SEARCH_FACET_NAMES.length ||
    new Set(snapshot).size !== snapshot.length ||
    snapshot.some((f) => !(SEARCH_FACET_NAMES as readonly unknown[]).includes(f))
  ) {
    throw new SearchCursorError(
      'INVALID_FACET',
      `Facet names are allowlisted to: ${SEARCH_FACET_NAMES.join(', ')}.`
    );
  }
  return snapshot as SearchFacetName[];
}

/**
 * Aggregate allowlisted facets over a visibility-filtered match set.
 * Only Level A/B/C items are counted: Level D and any bogus/lowercase
 * level declaration are skipped defensively, so quarantined records
 * can never contribute to any count. Each item is snapshotted once;
 * malformed items (non-string court, impossible date, throwing
 * getters) are skipped rather than counted under a coerced bucket.
 * Buckets sort count desc, value asc.
 */
export function aggregateSearchFacets(
  items: readonly FacetableItem[],
  requested: readonly SearchFacetName[] | undefined
): SearchFacets {
  const names = assertSearchFacetNames(requested);
  if (!Array.isArray(items)) {
    throw new SearchCursorError('INVALID_FACET', 'Facet aggregation requires an item list.');
  }
  const visible: FacetableItem[] = [];
  for (let i = 0; i < items.length; i += 1) {
    let court: unknown; let decisionDate: unknown; let level: unknown;
    try {
      const item = items[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      court = item.court; decisionDate = item.decisionDate; level = item.authenticationLevel;
    } catch {
      continue;
    }
    if (
      (level !== 'A' && level !== 'B' && level !== 'C') ||
      typeof court !== 'string' || court.length === 0 || court.length > 128 ||
      !isRealDate(decisionDate)
    ) {
      continue;
    }
    visible.push({ court, decisionDate, authenticationLevel: level });
  }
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

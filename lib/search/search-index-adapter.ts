/**
 * Production search index adapter boundary (server-only).
 *
 * Decided target backend: OpenSearch. Pilot backend: SQLite FTS5.
 * NEITHER is connected here. This module defines the typed interface a
 * live adapter must satisfy, plus an in-memory reference implementation
 * for development/tests. No pilot corpus is ingested, no live cluster is
 * contacted, and no coverage claim is made by anything in this file.
 * Gate 0 (source legality / privacy register + counsel review) remains
 * open and Level A count remains 0: wiring a live backend, ingesting
 * any corpus, or claiming coverage each need their own owner decision.
 *
 * Fail-closed contract (every backend, including a future OpenSearch
 * adapter, must preserve these semantics server-side — never in the
 * browser):
 * - Level D (quarantined) records are never indexed and never
 *   returned. Re-indexing an id as Level D evicts any prior record.
 * - Visibility/entitlement filtering happens before ranking and
 *   before counting, so totals cannot leak hidden documents. Guests
 *   see public documents only. The principal must be constructed
 *   server-side from the entitlement snapshot (lib/commercial), never
 *   from client-supplied claims; a malformed principal is treated as
 *   a guest.
 * - Only Level A may carry an official-verified badge, and while
 *   LEVEL_A_COUNT is 0 no result carries one at all — even a record
 *   claiming Level A.
 * - Pagination and timeout are bounded. A timeout/abort is an error,
 *   never partial results and never an "empty" response.
 * - Ordering is deterministic: score desc, decision date desc,
 *   id asc. A live backend must add the same tie-breakers to its
 *   relevance sort so pages are stable.
 * - Search returns metadata plus a bounded snippet, never full text.
 *   Full-text access stays behind its own entitlement check.
 * - Production never uses the in-memory reference. Resolving an
 *   adapter in production without an injected durable adapter throws
 *   SearchIndexUnavailableError (503), whatever env names — naming
 *   "opensearch" in env is not an implementation. An env object
 *   without NODE_ENV never bypasses the production check (NODE_ENV
 *   falls back to process.env), and a bogus backend/durable
 *   declaration (unknown backend, non-boolean durable, durable:true
 *   on the in-memory backend, missing methods) is refused, never
 *   read as a durable backend.
 *
 * Query syntax is the shared judgment query parser
 * (lib/judgment-query.ts): boolean AND/OR/NOT, implicit AND,
 * parentheses, "phrases", term NEAR/n term, prefix term*, and
 * citation:"..." exact-citation matching. A live adapter must
 * translate the parsed AST to its backend query DSL with the same
 * semantics; it must not accept a raw backend query from clients.
 */
import {
  LEVEL_A_COUNT,
  LEVEL_DEFINITIONS,
  type AuthenticationLevel,
} from '../judgment-search-contract';
import {
  evaluateJudgmentQuery,
  normalizeCitation,
  parseJudgmentQuery,
  wordsOf,
  type JudgmentQueryNode,
} from '../judgment-query';
import { isFeatureKey, type FeatureKey } from '../commercial/features';
import {
  alertOnSearchFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';
import {
  aggregateSearchFacets,
  assertSearchFacetNames,
  compareSearchPosition,
  decodeSearchCursor,
  encodeSearchCursor,
  isAfterCursorPosition,
  resolveSearchPageSize,
  searchCursorFingerprint,
  MIN_CURSOR_SECRET_LENGTH,
  type SearchFacetName,
  type SearchFacets,
} from './search-pagination.server';

export type { SearchFacetName, SearchFacets } from './search-pagination.server';

export type SearchCourt = 'supreme_court' | 'phhc';
export type SearchVisibility = 'public' | 'authenticated' | 'entitled';
export type SearchableLevel = Exclude<AuthenticationLevel, 'D'>;

/**
 * Server-constructed caller identity. Build this from the verified
 * session + entitlement snapshot; never accept it from the client.
 */
export type SearchPrincipal =
  | { kind: 'guest' }
  | {
      kind: 'authenticated';
      uid: string;
      features: readonly FeatureKey[];
      isOwner?: boolean;
      /**
       * Plan quota (judgmentSearchesPerDay) from the server-resolved
       * entitlement snapshot. null = unlimited, honoured only for the
       * verified owner; undefined = legacy principal, free-plan quota.
       */
      judgmentSearchesPerDay?: number | null;
    };

export interface SearchDocument {
  id: string;
  title: string;
  court: SearchCourt;
  /** ISO yyyy-mm-dd. */
  decisionDate: string;
  citation: string | null;
  cnr: string | null;
  authenticationLevel: AuthenticationLevel;
  sourceLabel: string;
  visibility: SearchVisibility;
  /** Required when visibility is 'entitled'; must be null otherwise. */
  requiredFeature: FeatureKey | null;
  /** Full text held server-side in the index; never returned by search. */
  text: string;
}

export type IndexReceipt =
  | { indexed: true; id: string; replaced: boolean }
  | { indexed: false; id: string; reason: 'quarantined_level_d' };

export interface DeleteReceipt {
  deleted: boolean;
  id: string;
}

export interface SearchRequest {
  query: string;
  principal: SearchPrincipal;
  court?: SearchCourt | 'all';
  /** ISO yyyy-mm-dd, inclusive. */
  dateFrom?: string;
  dateTo?: string;
  levels?: readonly SearchableLevel[];
  /** Default DEFAULT_SEARCH_LIMIT; clamped to MAX_SEARCH_LIMIT. */
  limit?: number;
  /** Default 0; refused beyond MAX_SEARCH_OFFSET (deep paging). */
  offset?: number;
  /** Default DEFAULT_SEARCH_TIMEOUT_MS; refused beyond the max. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SearchResultItem {
  id: string;
  title: string;
  court: SearchCourt;
  decisionDate: string;
  citation: string | null;
  cnr: string | null;
  authenticationLevel: SearchableLevel;
  levelDefinition: string;
  /** True only for Level A once LEVEL_A_COUNT > 0. Always false today. */
  officialVerifiedBadge: boolean;
  matchType: 'exact_citation' | 'text';
  score: number;
  /** Bounded excerpt; never the full text. */
  snippet: string;
  sourceLabel: string;
}

export interface SearchResponse {
  /** Count after visibility/entitlement filtering — never leaks hidden docs. */
  total: number;
  limit: number;
  offset: number;
  results: SearchResultItem[];
}

/** Cursor-paginated request: offset paging is not accepted here. */
export interface SearchPageRequest extends Omit<SearchRequest, 'offset'> {
  /** Opaque signed cursor from a previous page; bound to query/filters/principal. */
  cursor?: string;
  /** Allowlisted facet names (court/year/level) aggregated over all visible matches. */
  facets?: readonly SearchFacetName[];
}

export interface SearchPageResponse {
  /** Count after visibility/entitlement filtering — never leaks hidden docs. */
  total: number;
  limit: number;
  results: SearchResultItem[];
  /** Null on the last page. Signed, expiring, query/principal-bound. */
  nextCursor: string | null;
  facets: SearchFacets;
}

export interface SearchPageOptions {
  /** Server-side HMAC secret (>= 32 chars). Absent/short fails closed (503). */
  cursorSecret?: string;
  nowMs?: number;
  cursorTtlMs?: number;
}

/**
 * Fingerprint binding cursors to query + filters + server-constructed
 * principal, so a cursor cannot be replayed across searches or users.
 */
export function searchPageCursorFingerprint(request: SearchPageRequest): string {
  if (
    !isRecord(request as unknown) ||
    typeof request.query !== 'string' ||
    (request.court !== undefined && typeof request.court !== 'string') ||
    (request.dateFrom !== undefined && typeof request.dateFrom !== 'string') ||
    (request.dateTo !== undefined && typeof request.dateTo !== 'string') ||
    (request.levels !== undefined && !Array.isArray(request.levels))
  ) {
    throw new SearchIndexError('INVALID_QUERY', 'The search request declaration is malformed.');
  }
  const principal = normalizePrincipal(request.principal);
  return searchCursorFingerprint({
    query: request.query,
    court: request.court ?? 'all',
    dateFrom: request.dateFrom ?? null,
    dateTo: request.dateTo ?? null,
    levels: [...(request.levels ?? [])].sort(),
    principal:
      principal.kind === 'guest'
        ? { kind: 'guest' }
        : {
            kind: 'authenticated',
            uid: principal.uid,
            features: [...principal.features].sort(),
            isOwner: principal.isOwner === true,
          },
  });
}

export interface SearchIndexHealth {
  status: 'ok' | 'unavailable';
  backend: 'in-memory-reference' | 'opensearch';
  /** True only for a shared, persistent production backend. */
  durable: boolean;
  /** Server-side operational count only; not a coverage claim. */
  documentCount: number;
}

export interface SearchIndexAdapter {
  readonly backend: SearchIndexHealth['backend'];
  readonly durable: boolean;
  index(document: SearchDocument): Promise<IndexReceipt>;
  indexMany(documents: readonly SearchDocument[]): Promise<IndexReceipt[]>;
  delete(id: string): Promise<DeleteReceipt>;
  search(request: SearchRequest): Promise<SearchResponse>;
  /**
   * Optional cursor pagination + facets. A backend without it must
   * not be served cursor/facet requests (route fails closed 503);
   * offset results must never be dressed up as cursor pages.
   */
  searchPage?(request: SearchPageRequest, options: SearchPageOptions): Promise<SearchPageResponse>;
  health(): Promise<SearchIndexHealth>;
}

export class SearchIndexError extends Error {
  readonly status = 400;
  readonly code: 'INVALID_DOCUMENT' | 'INVALID_QUERY' | 'SEARCH_TIMEOUT';

  constructor(code: SearchIndexError['code'], message: string) {
    super(message);
    this.name = 'SearchIndexError';
    this.code = code;
  }
}

export class SearchIndexUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'SEARCH_INDEX_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'SearchIndexUnavailableError';
  }
}

export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 50;
export const MAX_SEARCH_OFFSET = 1_000;
export const DEFAULT_SEARCH_TIMEOUT_MS = 2_000;
export const MAX_SEARCH_TIMEOUT_MS = 5_000;
export const MAX_SNIPPET_LENGTH = 280;
export const IN_MEMORY_SEARCH_MAX_DOCUMENTS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformedDeclaration(what: string): SearchIndexUnavailableError {
  return new SearchIndexUnavailableError(
    `Search index ${what} declaration is malformed; failing closed.`
  );
}

/**
 * Effective NODE_ENV. Falls back to process.env when the injected env
 * omits it: env:{} in a production process must never read as
 * non-production and mint the in-memory reference. An explicit
 * NODE_ENV declaration still wins, preserving dev/test behaviour.
 * Malformed env refuses 503 instead of masking the process env.
 */
function effectiveNodeEnv(env: ResolveSearchIndexOptions['env']): string | undefined {
  if (env === undefined) return process.env.NODE_ENV;
  if (
    !isRecord(env) ||
    (env.NODE_ENV !== undefined && typeof env.NODE_ENV !== 'string') ||
    (env.CLPA_SEARCH_BACKEND !== undefined &&
      typeof env.CLPA_SEARCH_BACKEND !== 'string')
  ) {
    throw malformedDeclaration('env');
  }
  return env.NODE_ENV ?? process.env.NODE_ENV;
}

const ID_MAX_LENGTH = 128;
const TITLE_MAX_LENGTH = 500;
const TEXT_MAX_LENGTH = 2_000_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function invalidDocument(message: string): SearchIndexError {
  return new SearchIndexError('INVALID_DOCUMENT', message);
}

/**
 * Validate before any mutation. Level D is not "invalid" — it is a
 * quarantine instruction handled by index() — but every other field
 * must be well-formed or nothing changes.
 */
function assertValidDocument(document: SearchDocument): void {
  if (!document || typeof document !== 'object') throw invalidDocument('A document is required.');
  if (typeof document.id !== 'string' || !document.id.trim() || document.id.length > ID_MAX_LENGTH) {
    throw invalidDocument('A bounded document id is required.');
  }
  if (typeof document.title !== 'string' || !document.title.trim() || document.title.length > TITLE_MAX_LENGTH) {
    throw invalidDocument('A bounded document title is required.');
  }
  if (document.court !== 'supreme_court' && document.court !== 'phhc') {
    throw invalidDocument('Unknown court.');
  }
  if (!isValidIsoDate(document.decisionDate)) {
    throw invalidDocument('Decision date must be a valid yyyy-mm-dd date.');
  }
  if (!['A', 'B', 'C', 'D'].includes(document.authenticationLevel)) {
    throw invalidDocument('Unknown authentication level.');
  }
  if (typeof document.sourceLabel !== 'string' || !document.sourceLabel.trim()) {
    throw invalidDocument('A source label is required; unlabelled records are not indexed.');
  }
  if (!['public', 'authenticated', 'entitled'].includes(document.visibility)) {
    throw invalidDocument('Unknown visibility.');
  }
  if (document.visibility === 'entitled') {
    if (!isFeatureKey(document.requiredFeature)) {
      throw invalidDocument('Entitled documents must name a valid required feature.');
    }
  } else if (document.requiredFeature !== null && document.requiredFeature !== undefined) {
    if (!isFeatureKey(document.requiredFeature)) {
      throw invalidDocument('Unknown required feature.');
    }
    throw invalidDocument('Only entitled documents may carry a required feature.');
  }
  if (document.citation !== null && typeof document.citation !== 'string') {
    throw invalidDocument('Citation must be a string or null.');
  }
  if (document.cnr !== null && typeof document.cnr !== 'string') {
    throw invalidDocument('CNR must be a string or null.');
  }
  if (typeof document.text !== 'string' || !document.text.trim() || document.text.length > TEXT_MAX_LENGTH) {
    throw invalidDocument('Bounded document text is required.');
  }
}

/** Malformed principals fail closed to guest; access is never widened. */
function normalizePrincipal(principal: SearchPrincipal): SearchPrincipal {
  if (
    principal &&
    principal.kind === 'authenticated' &&
    typeof principal.uid === 'string' &&
    principal.uid.length > 0 &&
    Array.isArray(principal.features)
  ) {
    return {
      kind: 'authenticated',
      uid: principal.uid,
      features: principal.features.filter(isFeatureKey),
      isOwner: principal.isOwner === true,
      // Preserve the server-resolved plan quota for route enforcement;
      // anything that is not a number/null is dropped (free-plan quota).
      ...(typeof principal.judgmentSearchesPerDay === 'number' ||
      principal.judgmentSearchesPerDay === null
        ? { judgmentSearchesPerDay: principal.judgmentSearchesPerDay }
        : {}),
    };
  }
  return { kind: 'guest' };
}

function isVisibleTo(document: SearchDocument, principal: SearchPrincipal): boolean {
  if (document.visibility === 'public') return true;
  if (principal.kind !== 'authenticated') return false;
  if (document.visibility === 'authenticated') return true;
  // entitled
  if (principal.isOwner) return true;
  return document.requiredFeature !== null && principal.features.includes(document.requiredFeature);
}

interface ScoringTerm { value: string; prefix: boolean }

/**
 * Positive terms drive the deterministic reference score. Negation
 * parity matters: NOT NOT bail is positive again. Prefix terms
 * (including a phrase's prefixed last word and NEAR operands) score
 * by prefix, not exact equality, so a wildcard-only match never
 * ranks as a zero-score match.
 */
function positiveTerms(node: JudgmentQueryNode, negated = false): ScoringTerm[] {
  switch (node.kind) {
    case 'term':
      return negated ? [] : [{ value: node.value, prefix: node.prefix }];
    case 'phrase':
      return negated
        ? []
        : node.words.map((value, i) => ({
            value,
            prefix: node.lastWordPrefix === true && i === node.words.length - 1,
          }));
    case 'proximity':
      return negated
        ? []
        : [
            { value: node.left, prefix: node.leftPrefix === true },
            { value: node.right, prefix: node.rightPrefix === true },
          ];
    case 'citation':
      return [];
    case 'and':
    case 'or':
      return node.children.flatMap((child) => positiveTerms(child, negated));
    case 'not':
      return positiveTerms(node.child, !negated);
  }
}

/**
 * Every positively-asserted exact citation in the query (an OR of
 * citations asserts each of them), with negation parity honoured.
 * A result matching any of them is an exact-citation match.
 */
function positiveCitations(node: JudgmentQueryNode, negated = false): string[] {
  switch (node.kind) {
    case 'citation':
      return negated ? [] : [node.value];
    case 'and':
    case 'or':
      return node.children.flatMap((child) => positiveCitations(child, negated));
    case 'not':
      return positiveCitations(node.child, !negated);
    default:
      return [];
  }
}

function snippetOf(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length <= MAX_SNIPPET_LENGTH
    ? collapsed
    : `${collapsed.slice(0, MAX_SNIPPET_LENGTH - 1)}…`;
}

export interface InMemorySearchIndexOptions {
  /** Fail-closed cap: new documents beyond this are refused, never evicted. */
  maxDocuments?: number;
  /** Injectable clock for timeout tests. */
  now?: () => number;
}

/**
 * Development/test reference implementation. Per-instance, loses state
 * on restart, refused in production by resolveSearchIndexAdapter.
 * It exists so callers and tests can pin the contract a live
 * OpenSearch adapter must satisfy; it is not a production backend
 * and must never be presented as one.
 */
export class InMemorySearchIndexAdapter implements SearchIndexAdapter {
  readonly backend = 'in-memory-reference' as const;
  readonly durable = false;

  private readonly documents = new Map<string, SearchDocument>();
  private readonly maxDocuments: number;
  private readonly now: () => number;

  constructor(options: InMemorySearchIndexOptions = {}) {
    if (!isRecord(options as unknown)) throw malformedDeclaration('in-memory options');
    // A NaN/non-integer cap would make every capacity comparison
    // false and silently disable the fail-closed bound.
    if (
      options.maxDocuments !== undefined &&
      (!Number.isInteger(options.maxDocuments) || options.maxDocuments < 0)
    ) {
      throw malformedDeclaration('in-memory capacity');
    }
    if (options.now !== undefined && typeof options.now !== 'function') {
      throw malformedDeclaration('in-memory clock');
    }
    this.maxDocuments = options.maxDocuments ?? IN_MEMORY_SEARCH_MAX_DOCUMENTS;
    this.now = options.now ?? (() => Date.now());
  }

  async index(document: SearchDocument): Promise<IndexReceipt> {
    assertValidDocument(document);
    if (document.authenticationLevel === 'D') {
      // Quarantine: refuse and evict any prior record under this id.
      this.documents.delete(document.id);
      return { indexed: false, id: document.id, reason: 'quarantined_level_d' };
    }
    const replaced = this.documents.has(document.id);
    if (!replaced && this.documents.size >= this.maxDocuments) {
      throw new SearchIndexUnavailableError(
        'In-memory search index capacity reached; refusing new document.'
      );
    }
    this.documents.set(document.id, { ...document });
    return { indexed: true, id: document.id, replaced };
  }

  async indexMany(documents: readonly SearchDocument[]): Promise<IndexReceipt[]> {
    if (!Array.isArray(documents)) {
      throw invalidDocument('A document array is required.');
    }
    // Validate the whole batch (and its net capacity effect, Level D
    // evictions included) before mutating anything, so a refused
    // batch never leaves a partially indexed prefix behind.
    for (const document of documents) assertValidDocument(document);
    const simulated = new Set(this.documents.keys());
    for (const document of documents) {
      if (document.authenticationLevel === 'D') {
        simulated.delete(document.id);
      } else if (!simulated.has(document.id)) {
        if (simulated.size >= this.maxDocuments) {
          throw new SearchIndexUnavailableError(
            'In-memory search index capacity reached; refusing new document.'
          );
        }
        simulated.add(document.id);
      }
    }
    const receipts: IndexReceipt[] = [];
    for (const document of documents) {
      receipts.push(await this.index(document));
    }
    return receipts;
  }

  async delete(id: string): Promise<DeleteReceipt> {
    if (typeof id !== 'string' || !id.trim() || id.length > ID_MAX_LENGTH) {
      throw invalidDocument('A bounded document id is required.');
    }
    return { deleted: this.documents.delete(id), id };
  }

  async search(request: SearchRequest): Promise<SearchResponse> {
    if (!isRecord(request as unknown)) {
      throw new SearchIndexError('INVALID_QUERY', 'A search request is required.');
    }
    const limit = request.limit ?? DEFAULT_SEARCH_LIMIT;
    if (!Number.isInteger(limit) || limit < 1) {
      throw new SearchIndexError('INVALID_QUERY', 'Limit must be a positive integer.');
    }
    const boundedLimit = Math.min(limit, MAX_SEARCH_LIMIT);
    const offset = request.offset ?? 0;
    if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SEARCH_OFFSET) {
      throw new SearchIndexError('INVALID_QUERY', 'Offset is out of bounds.');
    }
    const matches = await this.collectMatches(request);
    return {
      total: matches.length,
      limit: boundedLimit,
      offset,
      results: matches.slice(offset, offset + boundedLimit),
    };
  }

  /**
   * Cursor pagination + facets over the same visibility-filtered,
   * Level-D-free match set as search(). Facets aggregate the full
   * visible set (never one page, never hidden/quarantined docs).
   * Without a configured signing secret this fails closed (503):
   * unsigned or guessable cursors are never issued.
   */
  async searchPage(
    request: SearchPageRequest,
    options: SearchPageOptions
  ): Promise<SearchPageResponse> {
    if (!isRecord(request as unknown)) {
      throw new SearchIndexError('INVALID_QUERY', 'A search request is required.');
    }
    if ((request as SearchRequest).offset !== undefined) {
      throw new SearchIndexError('INVALID_QUERY', 'Offset is not accepted with cursor pagination.');
    }
    if (
      typeof options?.cursorSecret !== 'string' ||
      options.cursorSecret.length < MIN_CURSOR_SECRET_LENGTH
    ) {
      throw new SearchIndexUnavailableError(
        'Search cursor signing is not configured; cursor pagination fails closed.'
      );
    }
    // A NaN clock/TTL would mint cursors that never expire.
    if (
      (options.nowMs !== undefined && !Number.isFinite(options.nowMs)) ||
      (options.cursorTtlMs !== undefined &&
        (!Number.isFinite(options.cursorTtlMs) || options.cursorTtlMs < 1))
    ) {
      throw new SearchIndexError('INVALID_QUERY', 'Cursor clock/TTL is out of bounds.');
    }
    const limit = resolveSearchPageSize(request.limit);
    const facetNames = assertSearchFacetNames(request.facets);
    const nowMs = options.nowMs ?? this.now();
    if (!Number.isFinite(nowMs)) {
      throw new SearchIndexError('INVALID_QUERY', 'Cursor clock is out of bounds.');
    }
    const fingerprint = searchPageCursorFingerprint(request);
    const after = request.cursor
      ? decodeSearchCursor(request.cursor, {
          secret: options.cursorSecret,
          fingerprint,
          nowMs,
        })
      : null;

    const matches = await this.collectMatches(request);
    const remaining = after
      ? matches.filter((item) => isAfterCursorPosition(item, after))
      : matches;
    const results = remaining.slice(0, limit);
    const last = results[results.length - 1];
    const nextCursor =
      remaining.length > limit && last
        ? encodeSearchCursor(last, {
            secret: options.cursorSecret,
            fingerprint,
            nowMs,
            ttlMs: options.cursorTtlMs,
          })
        : null;
    return {
      total: matches.length,
      limit,
      results,
      nextCursor,
      facets: aggregateSearchFacets(matches, facetNames),
    };
  }

  /** Visibility/entitlement/Level-D filtering before ranking/counting. */
  private async collectMatches(request: SearchRequest): Promise<SearchResultItem[]> {
    if (!isRecord(request as unknown) || typeof request.query !== 'string') {
      throw new SearchIndexError('INVALID_QUERY', 'A search query is required.');
    }
    if (
      request.signal !== undefined &&
      (!isRecord(request.signal as unknown) ||
        typeof (request.signal as AbortSignal).aborted !== 'boolean')
    ) {
      throw new SearchIndexError('INVALID_QUERY', 'The abort signal declaration is malformed.');
    }
    const principal = normalizePrincipal(request.principal);

    let ast: JudgmentQueryNode;
    try {
      ast = parseJudgmentQuery(request.query);
    } catch {
      throw new SearchIndexError('INVALID_QUERY', 'The search query could not be parsed.');
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_SEARCH_TIMEOUT_MS) {
      throw new SearchIndexError('INVALID_QUERY', 'Timeout is out of bounds.');
    }
    if (request.court !== undefined && !['all', 'supreme_court', 'phhc'].includes(request.court)) {
      throw new SearchIndexError('INVALID_QUERY', 'Unknown court filter.');
    }
    if (request.dateFrom !== undefined && !isValidIsoDate(request.dateFrom)) {
      throw new SearchIndexError('INVALID_QUERY', 'dateFrom must be a valid yyyy-mm-dd date.');
    }
    if (request.dateTo !== undefined && !isValidIsoDate(request.dateTo)) {
      throw new SearchIndexError('INVALID_QUERY', 'dateTo must be a valid yyyy-mm-dd date.');
    }
    if (request.dateFrom && request.dateTo && request.dateFrom > request.dateTo) {
      throw new SearchIndexError('INVALID_QUERY', 'dateFrom must not be after dateTo.');
    }
    if (request.levels !== undefined) {
      if (!Array.isArray(request.levels) || request.levels.some((l) => !['A', 'B', 'C'].includes(l))) {
        throw new SearchIndexError(
          'INVALID_QUERY',
          'Level filter may only name A, B or C; Level D is quarantined.'
        );
      }
    }

    const startedAt = this.now();
    if (!Number.isFinite(startedAt)) {
      // A NaN clock would make every deadline comparison false and
      // silently disable the timeout bound.
      throw new SearchIndexError('SEARCH_TIMEOUT', 'Search clock is unavailable; no results returned.');
    }
    const deadline = startedAt + timeoutMs;
    const checkDeadline = () => {
      const now = this.now();
      if (request.signal?.aborted || !Number.isFinite(now) || now > deadline) {
        throw new SearchIndexError('SEARCH_TIMEOUT', 'Search timed out; no partial results returned.');
      }
    };
    checkDeadline();

    const terms = positiveTerms(ast);
    const citationValues = positiveCitations(ast);
    const matches: SearchResultItem[] = [];

    for (const document of this.documents.values()) {
      checkDeadline();
      // Defence in depth: D is refused at index time, but a stored D
      // (however it arrived) is still never returned.
      if (document.authenticationLevel === 'D') continue;
      if (!isVisibleTo(document, principal)) continue;
      if (request.court && request.court !== 'all' && document.court !== request.court) continue;
      if (request.dateFrom && document.decisionDate < request.dateFrom) continue;
      if (request.dateTo && document.decisionDate > request.dateTo) continue;
      if (request.levels && request.levels.length > 0 && !request.levels.includes(document.authenticationLevel)) {
        continue;
      }
      if (!evaluateJudgmentQuery(ast, { title: document.title, citation: document.citation ?? undefined, text: document.text })) {
        continue;
      }
      const words = wordsOf(`${document.title} ${document.text}`);
      const termScore = terms.reduce(
        (sum, term) =>
          sum + words.filter((w) => (term.prefix ? w.startsWith(term.value) : w === term.value)).length,
        0
      );
      const exactCitation =
        document.citation !== null &&
        citationValues.includes(normalizeCitation(document.citation));
      matches.push({
        id: document.id,
        title: document.title,
        court: document.court,
        decisionDate: document.decisionDate,
        citation: document.citation,
        cnr: document.cnr,
        authenticationLevel: document.authenticationLevel,
        levelDefinition: LEVEL_DEFINITIONS[document.authenticationLevel],
        officialVerifiedBadge:
          document.authenticationLevel === 'A' && LEVEL_A_COUNT > 0,
        matchType: exactCitation ? 'exact_citation' : 'text',
        score: termScore + (exactCitation ? 1_000 : 0),
        snippet: snippetOf(document.text),
        sourceLabel: document.sourceLabel,
      });
    }
    checkDeadline();

    matches.sort(compareSearchPosition);
    return matches;
  }

  async health(): Promise<SearchIndexHealth> {
    return {
      status: 'ok',
      backend: this.backend,
      durable: false,
      documentCount: this.documents.size,
    };
  }
}

export interface ResolveSearchIndexOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected production adapter. Must declare durable: true. */
  adapter?: SearchIndexAdapter;
  /**
   * Injectable for tests; defaults to the provider-OFF local
   * dispatcher. Explicit null suppresses the resolver alert when the
   * caller owns alerting for the failure (the search route does, so
   * one failure is never double-alerted).
   */
  alertDispatcher?: AlertDispatcher | null;
}

let sharedInMemoryAdapter: InMemorySearchIndexAdapter | null = null;

/**
 * Resolve the search index adapter for this process.
 *
 * Production: only an injected durable adapter is accepted. Without
 * one this throws SearchIndexUnavailableError — including when
 * CLPA_SEARCH_BACKEND names "opensearch", because no live client is
 * wired by this repo and env text must not unlock a search backend.
 * Development/test: a shared in-memory reference adapter.
 */
export function resolveSearchIndexAdapter(
  options: ResolveSearchIndexOptions = {}
): SearchIndexAdapter {
  if (!isRecord(options as unknown)) throw malformedDeclaration('resolver options');
  if (
    options.alertDispatcher !== undefined &&
    options.alertDispatcher !== null &&
    (!isRecord(options.alertDispatcher as unknown) ||
      typeof options.alertDispatcher.dispatch !== 'function')
  ) {
    throw malformedDeclaration('alert dispatcher');
  }
  const nodeEnv = effectiveNodeEnv(options.env);
  // Fire-and-forget: this resolver is synchronous, the helper never
  // throws, and the 503 below is unchanged. Cooldown dedupes repeats.
  // Reason code only — no query, filter or document content exists here.
  const failUnavailable = (message: string): never => {
    const error = new SearchIndexUnavailableError(message);
    if (options.alertDispatcher !== null) {
      void alertOnSearchFailure(
        { operation: 'adapter-resolve', reason: 'index_unavailable', error },
        options.alertDispatcher
      );
    }
    throw error;
  };
  if (options.adapter !== undefined) {
    // Explicitly injected adapters are never replaced by the
    // in-memory fallback: null/malformed/bogus declarations refuse.
    // durable must be a boolean consistent with an allowlisted
    // backend (backend may be omitted only with a boolean durable,
    // preserving existing injected fakes), with the interface
    // methods present — a truthy non-boolean durable on an
    // in-memory adapter must not pass as a durable backend.
    const raw = options.adapter as unknown;
    if (
      !isRecord(raw) ||
      typeof raw.durable !== 'boolean' ||
      (raw.backend !== undefined &&
        raw.backend !== 'opensearch' &&
        raw.backend !== 'in-memory-reference') ||
      (raw.backend !== undefined && raw.durable !== (raw.backend === 'opensearch')) ||
      typeof raw.index !== 'function' ||
      typeof raw.indexMany !== 'function' ||
      typeof raw.delete !== 'function' ||
      typeof raw.search !== 'function' ||
      typeof raw.health !== 'function' ||
      (raw.searchPage !== undefined && typeof raw.searchPage !== 'function')
    ) {
      failUnavailable(
        'Injected search index adapter declaration is inconsistent; refusing it.'
      );
    }
    if (!(options.adapter as SearchIndexAdapter).durable) {
      failUnavailable(
        'Injected search index adapter is not a durable backend; refusing it.'
      );
    }
    return options.adapter;
  }
  if (nodeEnv === 'production') {
    failUnavailable(
      'Production search index is not configured; search fails closed in production. The in-memory reference adapter is development/test only.'
    );
  }
  if (!sharedInMemoryAdapter) {
    sharedInMemoryAdapter = new InMemorySearchIndexAdapter();
  }
  return sharedInMemoryAdapter;
}

/** Test isolation: drop the shared dev/test in-memory adapter. */
export function resetSearchIndexAdapterForTests(): void {
  sharedInMemoryAdapter = null;
}

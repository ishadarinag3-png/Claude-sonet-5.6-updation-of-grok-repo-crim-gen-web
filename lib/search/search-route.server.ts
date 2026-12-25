/**
 * Server API wiring for the search index adapter (app/api/search).
 *
 * Fail-closed contract:
 * - The SearchPrincipal is constructed server-side only: a verified
 *   Firebase caller + entitlement snapshot (lib/commercial), or guest
 *   when no Authorization header is present. Client-supplied
 *   principal/visibility/features/isOwner/uid fields are rejected
 *   (400), never honoured. A present-but-invalid token fails closed
 *   with the guard error; it is never downgraded to guest.
 * - Production without an injected durable adapter returns a typed
 *   503 (SEARCH_INDEX_UNAVAILABLE). No sample data is ever served in
 *   production, and env text naming a backend unlocks nothing —
 *   resolveSearchIndexAdapter decides.
 * - Non-production serves the in-memory reference seeded ONLY with the
 *   existing clearly-labelled SAMPLE_JUDGMENTS fixtures (isSample),
 *   mapped to Level C with citation null (the placeholder sample
 *   citation is never served as a real citation) and a sample source
 *   label. The response labels the corpus as sample. Level A count
 *   remains 0 and no result carries an official-verified badge.
 *   Gate 0 remains open; no pilot corpus is ingested here and no
 *   coverage claim is made.
 * - Bounded input: JSON only (415), 16 KiB body cap (413), strict
 *   field allowlist, bounded query/filters/pagination. Rate/concurrency
 *   guard reuses acquireAiQuotaLease (per-uid, guest bucket by IP).
 * - Plan daily quota: judgmentSearchesPerDay from the server-resolved
 *   entitlement snapshot (guest = free plan, bucketed by IP; verified
 *   owner null = unlimited) is enforced through the shared quota store
 *   boundary (lib/commercial/shared-quota-store.server) over a rolling
 *   24h window, before the adapter is touched. Production without an
 *   injected durable quota store fails closed (503) — per-instance
 *   memory never enforces a paid plan limit. Malformed quota values
 *   fail closed (503); zero quota denies (429). A search attempt that
 *   passes validation consumes one unit even if the adapter then
 *   fails; invalid requests consume nothing.
 * - Cursor pagination + facets (cursor/facets fields): opaque signed
 *   expiring cursors bound to query/filters/principal, allowlisted
 *   court/year/level facets over the visibility-filtered set only
 *   (Level D/hidden never counted). Requires CLPA_SEARCH_CURSOR_SECRET
 *   server env and an adapter implementing searchPage; otherwise 503
 *   fail-closed. Tampered/expired/replayed cursors are 400 and
 *   consume no daily quota (validated before quota acquisition).
 * Payments and external AI are untouched and remain OFF.
 * - Ops alerting (lib/ops-alerting.server, provider OFF / no-send):
 *   index-unavailable, timeout and unknown adapter failures raise one
 *   reason-coded search_index_failure alert (never query/filter/
 *   document content) claiming the generic api-server-error dedupe
 *   slot for the response, so the observability wrapper does not
 *   double-alert the same failure. Client errors, quota outcomes and
 *   guard errors raise no search alert (quota-store failures already
 *   alert at their own boundary). Alerting never changes a response:
 *   an adapter failure stays an error, never an empty result.
 */
import { z } from 'zod';
import {
  acquireAiQuotaLease,
  extractClientIp,
  guardErrorToResponse,
  jsonNoStore,
  requireVerifiedAiCaller,
  type QuotaLease,
} from '@/lib/ai-route-guard.server';
import { resolveEntitlementForCaller } from '@/lib/commercial/entitlements.server';
import { FREE_PLAN } from '@/lib/commercial/plans';
import {
  SharedQuotaStoreUnavailableError,
  resolveSharedQuotaStore,
  type SharedQuotaLeaseHandle,
  type SharedQuotaStore,
} from '@/lib/commercial/shared-quota-store.server';
import {
  alertOnSearchFailure,
  type AlertDispatcher,
  type SearchFailureReason,
} from '@/lib/ops-alerting.server';
import { bodyTooLargeResponse, readJsonObject } from '@/lib/request-body.server';
import { SAMPLE_JUDGMENTS } from '@/lib/sample-judgments';
import { LEVEL_A_COUNT } from '@/lib/judgment-search-contract';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';
import {
  SearchIndexError,
  SearchIndexUnavailableError,
  resolveSearchIndexAdapter,
  searchPageCursorFingerprint,
  type SearchDocument,
  type SearchIndexAdapter,
  type SearchPageRequest,
  type SearchPrincipal,
} from './search-index-adapter';
import {
  SearchCursorError,
  decodeSearchCursor,
  MIN_CURSOR_SECRET_LENGTH,
} from './search-pagination.server';

export const SEARCH_ROUTE_BODY_MAX_BYTES = 16 * 1024;
export const SEARCH_ROUTE_QUERY_MAX_LENGTH = 500;
export const SEARCH_SAMPLE_SOURCE_LABEL =
  'Sample fixture record (isSample) — not a real judgment, not official-verified';
export const SEARCH_SAMPLE_CORPUS_LABEL =
  'Sample corpus only: clearly-labelled development fixtures, not a judgment corpus. No coverage claim; Level A count is 0.';

const SearchBodySchema = z
  .object({
    query: z.string().trim().min(1).max(SEARCH_ROUTE_QUERY_MAX_LENGTH),
    court: z.enum(['all', 'supreme_court', 'phhc']).optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    levels: z.array(z.enum(['A', 'B', 'C'])).max(3).optional(),
    limit: z.number().int().min(1).max(50).optional(),
    offset: z.number().int().min(0).max(1_000).optional(),
    // Opaque signed cursor from a previous page (see
    // search-pagination.server). Presence switches to cursor mode;
    // offset + cursor together are refused below.
    cursor: z.string().min(1).max(512).optional(),
    facets: z.array(z.enum(['court', 'year', 'level'])).max(3).optional(),
  })
  .strict();

type SearchBody = z.infer<typeof SearchBodySchema>;

export const SEARCH_DAILY_QUOTA_WINDOW_MS = 24 * 60 * 60_000;
export const SEARCH_DAILY_QUOTA_ROUTE_KEY = 'judgment-search-daily';

export class SearchQuotaError extends Error {
  readonly status: number;
  readonly code: 'SEARCH_QUOTA_UNAVAILABLE' | 'SEARCH_QUOTA_EXHAUSTED';
  readonly retryAfterSeconds?: number;

  constructor(
    code: SearchQuotaError['code'],
    message: string,
    status: number,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'SearchQuotaError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface SearchRouteDeps {
  env?: Record<string, string | undefined>;
  /** Injected adapter (future durable backend / tests). Non-durable is refused in production. */
  adapter?: SearchIndexAdapter;
  /** Server-side principal resolution override (tests). */
  resolvePrincipal?: (request: Request) => Promise<SearchPrincipal>;
  /** Rate/concurrency lease override (tests). */
  acquireLease?: (caller: { uid: string; ip: string }) => QuotaLease;
  /**
   * Injected shared quota store for the plan daily limit. Production
   * requires durable: true; without injection production fails closed.
   */
  quotaStore?: SharedQuotaStore;
  /** Clock override (tests). */
  nowMs?: number;
  /**
   * Cursor HMAC secret override (tests). Default: server env
   * CLPA_SEARCH_CURSOR_SECRET. Absent/short fails cursor/facet
   * requests closed (503); no default secret exists.
   */
  cursorSecret?: string;
  /** Injectable for tests; defaults to the provider-OFF local dispatcher. */
  alertDispatcher?: AlertDispatcher;
}

/**
 * Resolve the plan daily search limit for a server-constructed
 * principal. Returns null only for the verified owner (unlimited).
 * Anything malformed fails closed instead of widening access.
 */
export function judgmentSearchDailyLimit(principal: SearchPrincipal): number | null {
  if (principal.kind === 'guest') return FREE_PLAN.quotas.judgmentSearchesPerDay;
  const quota = principal.judgmentSearchesPerDay;
  if (quota === undefined) return FREE_PLAN.quotas.judgmentSearchesPerDay;
  if (quota === null) {
    if (principal.isOwner === true) return null;
    throw new SearchQuotaError(
      'SEARCH_QUOTA_UNAVAILABLE',
      'Unlimited judgment search quota is owner-only; refusing to serve search.',
      503
    );
  }
  if (!Number.isInteger(quota) || quota < 0 || quota > 100_000) {
    throw new SearchQuotaError(
      'SEARCH_QUOTA_UNAVAILABLE',
      'Plan judgment search quota is malformed; refusing to serve search.',
      503
    );
  }
  if (quota === 0) {
    throw new SearchQuotaError(
      'SEARCH_QUOTA_EXHAUSTED',
      'Your plan includes no judgment searches per day.',
      429,
      Math.ceil(SEARCH_DAILY_QUOTA_WINDOW_MS / 1000)
    );
  }
  return quota;
}

/**
 * Default principal: guest without an Authorization header; otherwise
 * the verified caller plus their entitlement snapshot features. The
 * client can never widen this.
 */
export async function resolveSearchPrincipal(request: Request): Promise<SearchPrincipal> {
  if (!request.headers.get('authorization')) return { kind: 'guest' };
  const caller = await requireVerifiedAiCaller(request);
  const snapshot = await resolveEntitlementForCaller(caller);
  return {
    kind: 'authenticated',
    uid: caller.uid,
    features: snapshot.features,
    isOwner: snapshot.isOwner,
    judgmentSearchesPerDay: snapshot.quotas.judgmentSearchesPerDay,
  };
}

function sampleDocuments(): SearchDocument[] {
  return SAMPLE_JUDGMENTS.filter((r) => r.isSample).map((r) => ({
    id: r.id,
    title: r.caseTitle,
    court: /supreme court/i.test(r.courtName) ? 'supreme_court' : 'phhc',
    decisionDate: r.decisionDate,
    // Placeholder '[Sample Citation - Replace via Admin]' must never be
    // served or matched as a real citation.
    citation: null,
    cnr: null,
    authenticationLevel: 'C',
    sourceLabel: SEARCH_SAMPLE_SOURCE_LABEL,
    visibility: 'public',
    requiredFeature: null,
    text: [r.headnote, r.fullSummary, ...r.statutes].join(' '),
  }));
}

const seededAdapters = new WeakSet<SearchIndexAdapter>();

async function seedSamplesOnce(adapter: SearchIndexAdapter): Promise<void> {
  if (seededAdapters.has(adapter)) return;
  seededAdapters.add(adapter);
  await adapter.indexMany(sampleDocuments());
}

function errorBody(code: string, error: string) {
  return { ok: false, code, error };
}

async function parsePostBody(request: Request): Promise<SearchBody | Response> {
  let raw: Record<string, unknown>;
  try {
    raw = await readJsonObject(request, SEARCH_ROUTE_BODY_MAX_BYTES);
  } catch (error) {
    const bounded = bodyTooLargeResponse(error);
    if (bounded) return bounded;
    return jsonNoStore(errorBody('INVALID_JSON', 'Invalid JSON request body.'), { status: 400 });
  }
  const parsed = SearchBodySchema.safeParse(raw);
  if (!parsed.success) {
    return jsonNoStore(
      {
        ...errorBody('INVALID_QUERY', 'Search request validation failed.'),
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
      },
      { status: 400 }
    );
  }
  return parsed.data;
}

const GET_PARAMS = new Set(['q', 'court', 'dateFrom', 'dateTo', 'levels', 'limit', 'offset', 'cursor', 'facets']);

function parseGetParams(request: Request): SearchBody | Response {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (!GET_PARAMS.has(key)) {
      return jsonNoStore(
        errorBody('INVALID_QUERY', `Unsupported search parameter "${key}".`),
        { status: 400 }
      );
    }
  }
  const intParam = (name: string): number | undefined | null => {
    const raw = params.get(name);
    if (raw === null) return undefined;
    return /^\d+$/.test(raw) ? Number(raw) : null;
  };
  const limit = intParam('limit');
  const offset = intParam('offset');
  if (limit === null || offset === null) {
    return jsonNoStore(errorBody('INVALID_QUERY', 'limit and offset must be integers.'), {
      status: 400,
    });
  }
  const levelsRaw = params.get('levels');
  const facetsRaw = params.get('facets');
  const candidate: Record<string, unknown> = {
    query: params.get('q') ?? '',
    ...(params.get('court') ? { court: params.get('court') } : {}),
    ...(params.get('dateFrom') ? { dateFrom: params.get('dateFrom') } : {}),
    ...(params.get('dateTo') ? { dateTo: params.get('dateTo') } : {}),
    ...(levelsRaw ? { levels: levelsRaw.split(',').map((v) => v.trim()) } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(params.get('cursor') ? { cursor: params.get('cursor') } : {}),
    ...(facetsRaw ? { facets: facetsRaw.split(',').map((v) => v.trim()) } : {}),
  };
  const parsed = SearchBodySchema.safeParse(candidate);
  if (!parsed.success) {
    return jsonNoStore(
      {
        ...errorBody('INVALID_QUERY', 'Search request validation failed.'),
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`),
      },
      { status: 400 }
    );
  }
  return parsed.data;
}

export async function handleSearchRequest(
  request: Request,
  deps: SearchRouteDeps = {}
): Promise<Response> {
  const env = deps.env ?? process.env;
  // Search kill switch first: no body parse, principal, quota or
  // adapter work while killed (invalid kill value also kills; the
  // value is never echoed and no results field is served).
  if (isKillSwitchActive('judgmentSearch', env)) {
    return jsonNoStore(
      errorBody('SEARCH_DISABLED', 'Judgment search is temporarily disabled.'),
      { status: 503 }
    );
  }
  const parsed = request.method === 'GET' ? parseGetParams(request) : await parsePostBody(request);
  if (parsed instanceof Response) return parsed;

  let lease: QuotaLease | null = null;
  let quotaLease: SharedQuotaLeaseHandle | null = null;
  try {
    const principal = deps.resolvePrincipal
      ? await deps.resolvePrincipal(request)
      : await resolveSearchPrincipal(request);

    const ip = extractClientIp(request);
    const acquire = deps.acquireLease ?? ((caller) =>
      acquireAiQuotaLease(caller, {
        routeKey: 'search',
        maxRequestsPerWindow: 60,
        windowMs: 60_000,
        maxConcurrentPerUser: 4,
      }));
    const quotaUid = principal.kind === 'authenticated' ? principal.uid : `guest:${ip}`;
    lease = acquire({ uid: quotaUid, ip });

    let adapter: SearchIndexAdapter;
    let corpusKind: 'sample' | 'durable';
    if (deps.adapter) {
      if (env.NODE_ENV === 'production' && !deps.adapter.durable) {
        throw new SearchIndexUnavailableError(
          'Injected search index adapter is not a durable backend; refusing it in production.'
        );
      }
      adapter = deps.adapter;
      corpusKind = adapter.durable ? 'durable' : 'sample';
    } else {
      // Throws SearchIndexUnavailableError in production: fail closed,
      // no sample masquerade. Non-production: shared in-memory reference.
      // alertDispatcher: null — this route alerts in its catch
      // boundary below, claiming the generic slot; the resolver
      // alerting too would double-count the same failure.
      adapter = resolveSearchIndexAdapter({ env, alertDispatcher: null });
      corpusKind = 'sample';
      await seedSamplesOnce(adapter);
    }

    // Cursor/facet mode: validate before quota so a tampered/expired
    // cursor or unconfigured signing consumes no daily quota and
    // never reaches the adapter. Offset+cursor together is refused.
    const paged = parsed.cursor !== undefined || parsed.facets !== undefined;
    const cursorSecret = deps.cursorSecret ?? env.CLPA_SEARCH_CURSOR_SECRET;
    let pageRequest: SearchPageRequest | null = null;
    if (paged) {
      if (parsed.offset !== undefined) {
        return jsonNoStore(
          errorBody('INVALID_QUERY', 'offset cannot be combined with cursor pagination.'),
          { status: 400 }
        );
      }
      if (typeof cursorSecret !== 'string' || cursorSecret.length < MIN_CURSOR_SECRET_LENGTH) {
        throw new SearchIndexUnavailableError(
          'Search cursor signing is not configured; cursor pagination fails closed.'
        );
      }
      if (!adapter.searchPage) {
        throw new SearchIndexUnavailableError(
          'Search backend does not support cursor pagination; refusing to approximate it.'
        );
      }
      pageRequest = {
        query: parsed.query,
        principal,
        court: parsed.court,
        dateFrom: parsed.dateFrom,
        dateTo: parsed.dateTo,
        levels: parsed.levels,
        limit: parsed.limit,
        cursor: parsed.cursor,
        facets: parsed.facets,
        signal: request.signal,
      };
      if (parsed.cursor) {
        // Throws SearchCursorError (400) on tamper/expiry/replay.
        decodeSearchCursor(parsed.cursor, {
          secret: cursorSecret,
          fingerprint: searchPageCursorFingerprint(pageRequest),
          nowMs: deps.nowMs ?? Date.now(),
        });
      }
    }

    // Plan daily quota via the shared/durable boundary, after adapter
    // availability is proven (unavailable index consumes nothing) and
    // before search executes. Owner (null limit) bypasses the store.
    const dailyLimit = judgmentSearchDailyLimit(principal);
    if (dailyLimit !== null) {
      let quotaStore: SharedQuotaStore;
      if (deps.quotaStore) {
        if (env.NODE_ENV === 'production' && !deps.quotaStore.durable) {
          throw new SharedQuotaStoreUnavailableError(
            'Injected shared quota store is not a durable store; refusing it in production.'
          );
        }
        quotaStore = deps.quotaStore;
      } else {
        // Throws 503 in production: no durable adapter is wired yet.
        quotaStore = resolveSharedQuotaStore({ env });
      }
      quotaLease = await quotaStore.acquire({
        routeKey: SEARCH_DAILY_QUOTA_ROUTE_KEY,
        uid: quotaUid,
        // No IP bucket: the plan limit is per-uid (guest uid already
        // embeds the IP); the per-minute lease above bounds networks.
        maxRequestsPerWindow: dailyLimit,
        windowMs: SEARCH_DAILY_QUOTA_WINDOW_MS,
        maxConcurrentPerUser: 4,
        nowMs: deps.nowMs,
        signal: request.signal,
      });
    }


    const corpus = {
      kind: corpusKind,
      label:
        corpusKind === 'sample'
          ? SEARCH_SAMPLE_CORPUS_LABEL
          : 'Durable search index. No coverage claim; Level A count is 0.',
      levelACount: LEVEL_A_COUNT,
      officialVerified: false,
    };
    if (pageRequest) {
      const page = await adapter.searchPage!(pageRequest, {
        cursorSecret,
        nowMs: deps.nowMs,
      });
      return jsonNoStore({
        ok: true,
        corpus,
        total: page.total,
        limit: page.limit,
        nextCursor: page.nextCursor,
        facets: page.facets,
        results: page.results,
      }, {
        headers: {
          'X-Judgment-Search-Limit': dailyLimit === null ? 'unlimited' : String(dailyLimit),
        },
      });
    }

    const result = await adapter.search({
      query: parsed.query,
      principal,
      court: parsed.court,
      dateFrom: parsed.dateFrom,
      dateTo: parsed.dateTo,
      levels: parsed.levels,
      limit: parsed.limit,
      offset: parsed.offset,
      signal: request.signal,
    });

    return jsonNoStore({
      ok: true,
      corpus,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      results: result.results,
    }, {
      headers: {
        'X-Judgment-Search-Limit': dailyLimit === null ? 'unlimited' : String(dailyLimit),
      },
    });
  } catch (error) {
    // Reason-coded ops alert for search-owned server failures only.
    // Quota/guard/cursor/client outcomes are not search failures:
    // quota-store failures already alert at their boundary, and the
    // generic wrapper alert still covers any other 5xx. The claim
    // slot makes the wrapper's generic warning for this response
    // cooldown-suppressed instead of a second alert. Awaited but
    // never throws, so the responses below are unchanged.
    const searchFailure: { reason: SearchFailureReason; status: number } | null =
      error instanceof SearchIndexUnavailableError
        ? { reason: 'index_unavailable', status: error.status }
        : error instanceof SearchIndexError && error.code === 'SEARCH_TIMEOUT'
          ? { reason: 'search_timeout', status: 504 }
          : error instanceof SearchQuotaError ||
              error instanceof SearchCursorError ||
              error instanceof SearchIndexError ||
              guardErrorToResponse(error) !== null
            ? null
            : { reason: 'unknown_failure', status: 503 };
    if (searchFailure) {
      let pathname = '/api/search';
      try {
        pathname = new URL(request.url).pathname;
      } catch {
        // Keep the route's own pathname as the claim slot.
      }
      await alertOnSearchFailure(
        {
          operation: 'search-route',
          reason: searchFailure.reason,
          error,
          claimApiServerErrorSlot: {
            method: request.method || 'GET',
            pathname,
            status: searchFailure.status,
          },
        },
        deps.alertDispatcher
      );
    }
    if (error instanceof SearchQuotaError) {
      return jsonNoStore(errorBody(error.code, error.message), {
        status: error.status,
        ...(error.retryAfterSeconds
          ? { headers: { 'Retry-After': String(error.retryAfterSeconds) } }
          : {}),
      });
    }
    if (error instanceof SearchCursorError) {
      return jsonNoStore(errorBody(error.code, error.message), { status: error.status });
    }
    if (error instanceof SearchIndexUnavailableError) {
      return jsonNoStore(errorBody(error.code, error.message), { status: error.status });
    }
    if (error instanceof SearchIndexError) {
      const status = error.code === 'SEARCH_TIMEOUT' ? 504 : error.status;
      return jsonNoStore(errorBody(error.code, error.message), { status });
    }
    const guard = guardErrorToResponse(error);
    if (guard) return guard;
    return jsonNoStore(errorBody('SEARCH_FAILED', 'Search is unavailable right now.'), {
      status: 503,
    });
  } finally {
    lease?.release();
    // Release only the concurrency slot; the daily window bucket stays
    // counted. Identity-scoped and idempotent in the store.
    await quotaLease?.release().catch(() => {});
  }
}

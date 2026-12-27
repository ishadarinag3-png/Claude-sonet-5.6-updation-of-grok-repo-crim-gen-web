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
import { isFeatureKey } from '@/lib/commercial/features';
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
  /** Environment declaration; NODE_ENV (and an armed CLPA_KILL_SEARCH)
   * default to process.env. An env object without NODE_ENV never
   * bypasses the production checks. */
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const KNOWN_ENV_KEYS = [
  'NODE_ENV',
  'CLPA_KILL_SEARCH',
  'CLPA_SEARCH_BACKEND',
  'CLPA_SEARCH_CURSOR_SECRET',
  'CLPA_SHARED_QUOTA_STORE',
  'CLPA_SHARED_QUOTA_STORE_FILE',
  'CLPA_ALLOW_FILE_QUOTA_STORE_FOR_INTEGRATION',
  'CLPA_HOST',
  'HOSTNAME',
] as const;

/**
 * Resolve the effective environment declaration, or null when it is
 * malformed (non-record env/deps, a known key with a non-string value,
 * or malformed deps function/clock/secret declarations). NODE_ENV
 * falls back to process.env when the supplied env omits it, so env:{}
 * can never mask a production process and unlock the sample adapter or
 * an in-memory quota store; an armed CLPA_KILL_SEARCH likewise cannot
 * be masked by omitting it. The resolved NODE_ENV is passed through to
 * the adapter/quota resolvers, which read the raw env object.
 */
function resolveDepsEnv(deps: SearchRouteDeps): {
  env: Record<string, string | undefined>;
  nodeEnv: string | undefined;
} | null {
  if (
    (deps.env !== undefined &&
      (!isRecord(deps.env) ||
        KNOWN_ENV_KEYS.some(
          (key) =>
            deps.env?.[key] !== undefined && typeof deps.env[key] !== 'string'
        ))) ||
    (deps.resolvePrincipal !== undefined &&
      typeof deps.resolvePrincipal !== 'function') ||
    (deps.acquireLease !== undefined && typeof deps.acquireLease !== 'function') ||
    (deps.nowMs !== undefined &&
      (typeof deps.nowMs !== 'number' ||
        !Number.isFinite(deps.nowMs) ||
        deps.nowMs < 0)) ||
    (deps.cursorSecret !== undefined && typeof deps.cursorSecret !== 'string')
  ) {
    return null;
  }
  const supplied = deps.env ?? process.env;
  const nodeEnv = deps.env?.NODE_ENV ?? process.env.NODE_ENV;
  return {
    env: {
      ...supplied,
      NODE_ENV: nodeEnv,
      CLPA_KILL_SEARCH: supplied.CLPA_KILL_SEARCH ?? process.env.CLPA_KILL_SEARCH,
    },
    nodeEnv,
  };
}

/**
 * A server-constructed principal must still declare a coherent shape:
 * bogus kind, non-string uid, non-array/bogus features or a non-boolean
 * isOwner refuse instead of being normalised into wider access.
 */
function assertPrincipalShape(principal: SearchPrincipal): void {
  const refuse = (): never => {
    throw new SearchQuotaError(
      'SEARCH_QUOTA_UNAVAILABLE',
      'Search principal declaration is malformed; refusing to serve search.',
      503
    );
  };
  if (!isRecord(principal)) refuse();
  const raw = principal as unknown as Record<string, unknown>;
  if (raw.kind === 'guest') {
    if (
      raw.uid !== undefined ||
      raw.features !== undefined ||
      raw.isOwner !== undefined ||
      raw.judgmentSearchesPerDay !== undefined
    ) {
      refuse();
    }
    return;
  }
  if (raw.kind !== 'authenticated') refuse();
  if (
    typeof raw.uid !== 'string' ||
    !raw.uid ||
    raw.uid.length > 128 ||
    !Array.isArray(raw.features) ||
    raw.features.length > 64 ||
    !raw.features.every((feature) => isFeatureKey(feature)) ||
    (raw.isOwner !== undefined && typeof raw.isOwner !== 'boolean') ||
    (raw.judgmentSearchesPerDay !== undefined &&
      raw.judgmentSearchesPerDay !== null &&
      typeof raw.judgmentSearchesPerDay !== 'number')
  ) {
    refuse();
  }
}

/**
 * Validate an injected search adapter declaration. durable must be a
 * boolean consistent with an allowlisted backend (backend may be
 * omitted only with a boolean durable, preserving existing injected
 * fakes), and search must be callable — a truthy non-boolean durable
 * on an in-memory adapter must not pass as a durable backend.
 */
function assertAdapterShape(adapter: unknown): asserts adapter is SearchIndexAdapter {
  const refuse = (): never => {
    throw new SearchIndexUnavailableError(
      'Injected search index adapter declaration is inconsistent; refusing it.'
    );
  };
  if (!isRecord(adapter)) refuse();
  const raw = adapter as Record<string, unknown>;
  if (
    typeof raw.durable !== 'boolean' ||
    (raw.backend !== undefined &&
      raw.backend !== 'opensearch' &&
      raw.backend !== 'in-memory-reference') ||
    (raw.backend !== undefined && raw.durable !== (raw.backend === 'opensearch')) ||
    typeof raw.search !== 'function' ||
    (raw.searchPage !== undefined && typeof raw.searchPage !== 'function') ||
    (raw.index !== undefined && typeof raw.index !== 'function') ||
    (raw.indexMany !== undefined && typeof raw.indexMany !== 'function') ||
    (raw.delete !== undefined && typeof raw.delete !== 'function') ||
    (raw.health !== undefined && typeof raw.health !== 'function')
  ) {
    refuse();
  }
}

/**
 * Validate an injected shared quota store declaration, mirroring the
 * shared-quota resolver: durable must be a boolean consistent with an
 * allowlisted kind (kind may be omitted only with a boolean durable),
 * with the required methods present.
 */
function assertQuotaStoreShape(store: unknown): asserts store is SharedQuotaStore {
  const refuse = (): never => {
    throw new SharedQuotaStoreUnavailableError(
      'Injected shared quota store declaration is inconsistent; refusing it.'
    );
  };
  if (!isRecord(store)) refuse();
  const raw = store as Record<string, unknown>;
  if (
    typeof raw.durable !== 'boolean' ||
    (raw.kind !== undefined && raw.kind !== 'durable' && raw.kind !== 'in-memory') ||
    (raw.kind !== undefined && raw.durable !== (raw.kind === 'durable')) ||
    typeof raw.acquire !== 'function' ||
    typeof raw.release !== 'function'
  ) {
    refuse();
  }
}

function assertLeaseHandleShape(handle: unknown): void {
  if (
    !isRecord(handle) ||
    typeof handle.release !== 'function' ||
    (handle.deferUntilSettled !== undefined &&
      typeof handle.deferUntilSettled !== 'function')
  ) {
    throw new SearchQuotaError(
      'SEARCH_QUOTA_UNAVAILABLE',
      'Search rate-limit lease declaration is malformed; refusing to serve search.',
      503
    );
  }
}

async function assertQuotaLeaseHandleShape(handle: unknown): Promise<void> {
  if (
    !isRecord(handle) ||
    typeof handle.leaseId !== 'string' ||
    !handle.leaseId ||
    typeof handle.expiresAtMs !== 'number' ||
    !Number.isFinite(handle.expiresAtMs) ||
    handle.expiresAtMs < 0 ||
    typeof handle.release !== 'function' ||
    typeof handle.deferUntilSettled !== 'function'
  ) {
    if (isRecord(handle) && typeof handle.release === 'function') {
      await (handle.release as () => Promise<void>)().catch(() => {});
    }
    throw new SharedQuotaStoreUnavailableError(
      'Shared quota store returned a malformed lease; refusing it.'
    );
  }
}

function assertSearchResultShape(result: unknown, paged: boolean): void {
  const refuse = (): never => {
    throw new SearchIndexUnavailableError(
      'Search backend returned a malformed result; refusing to serve it.'
    );
  };
  if (!isRecord(result)) refuse();
  const raw = result as Record<string, unknown>;
  const boundedInt = (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0;
  if (
    !boundedInt(raw.total) ||
    !boundedInt(raw.limit) ||
    !Array.isArray(raw.results) ||
    (paged
      ? !(raw.nextCursor === null || typeof raw.nextCursor === 'string') ||
        !isRecord(raw.facets)
      : !boundedInt(raw.offset))
  ) {
    refuse();
  }
}

/**
 * Resolve the plan daily search limit for a server-constructed
 * principal. Returns null only for the verified owner (unlimited).
 * Anything malformed fails closed instead of widening access.
 */
export function judgmentSearchDailyLimit(principal: SearchPrincipal): number | null {
  assertPrincipalShape(principal);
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
  const rawRequest: unknown = request;
  const rawHeaders: unknown = isRecord(rawRequest) ? rawRequest.headers : undefined;
  if (
    !isRecord(rawRequest) ||
    !isRecord(rawHeaders) ||
    typeof rawHeaders.get !== 'function'
  ) {
    throw new SearchIndexUnavailableError(
      'Search principal could not be resolved; refusing to serve search.'
    );
  }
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
        // Bounded: strict-schema unrecognised-key issues name
        // caller-supplied keys — never echo them unbounded.
        issues: parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`.slice(0, 200)),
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
        issues: parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.') || 'query'}: ${i.message}`.slice(0, 200)),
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
  const rawDeps: unknown = deps;
  const rawRequest: unknown = request;
  const rawHeaders: unknown = isRecord(rawRequest) ? rawRequest.headers : undefined;
  if (
    !isRecord(rawDeps) ||
    !isRecord(rawRequest) ||
    typeof request.method !== 'string' ||
    typeof request.url !== 'string' ||
    !isRecord(rawHeaders) ||
    typeof rawHeaders.get !== 'function'
  ) {
    return jsonNoStore(
      errorBody(
        'SEARCH_INDEX_UNAVAILABLE',
        'Search request declaration is malformed; refusing to serve search.'
      ),
      { status: 503 }
    );
  }
  const resolvedEnv = resolveDepsEnv(deps);
  if (!resolvedEnv) {
    return jsonNoStore(
      errorBody(
        'SEARCH_INDEX_UNAVAILABLE',
        'Search environment declaration is malformed; refusing to serve search.'
      ),
      { status: 503 }
    );
  }
  const { env, nodeEnv } = resolvedEnv;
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
    assertPrincipalShape(principal);

    const ip = extractClientIp(request);
    const acquire = deps.acquireLease ?? ((caller) =>
      acquireAiQuotaLease(caller, {
        routeKey: 'search',
        maxRequestsPerWindow: 60,
        windowMs: 60_000,
        maxConcurrentPerUser: 4,
        // Judgment search is not AI generation and has its own plan
        // daily bucket below (SEARCH_DAILY_QUOTA_ROUTE_KEY); it must
        // not consume or be blocked by the AI tools' daily cap.
        exemptFromDailyCap: true,
      }));
    const quotaUid = principal.kind === 'authenticated' ? principal.uid : `guest:${ip}`;
    const rawLease: unknown = acquire({ uid: quotaUid, ip });
    assertLeaseHandleShape(rawLease);
    lease = rawLease as QuotaLease;

    let adapter: SearchIndexAdapter;
    let corpusKind: 'sample' | 'durable';
    if (deps.adapter !== undefined) {
      // Explicitly injected adapters are never replaced by the sample
      // fallback: null/malformed/bogus declarations refuse.
      assertAdapterShape(deps.adapter);
      if (nodeEnv === 'production' && deps.adapter.durable !== true) {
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
      if (deps.quotaStore !== undefined) {
        // Explicitly injected stores are never replaced by a fallback:
        // null/malformed/bogus declarations refuse. (Owner-unlimited
        // bypass above never touches the store, as before.)
        assertQuotaStoreShape(deps.quotaStore);
        if (nodeEnv === 'production' && deps.quotaStore.durable !== true) {
          throw new SharedQuotaStoreUnavailableError(
            'Injected shared quota store is not a durable store; refusing it in production.'
          );
        }
        quotaStore = deps.quotaStore;
      } else {
        // Throws 503 in production: no durable adapter is wired yet.
        quotaStore = resolveSharedQuotaStore({ env });
      }
      const rawQuotaLease: unknown = await quotaStore.acquire({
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
      await assertQuotaLeaseHandleShape(rawQuotaLease);
      quotaLease = rawQuotaLease as SharedQuotaLeaseHandle;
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
      assertSearchResultShape(page, true);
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
    assertSearchResultShape(result, false);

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

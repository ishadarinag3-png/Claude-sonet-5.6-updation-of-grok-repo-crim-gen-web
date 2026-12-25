import crypto from 'node:crypto';
import net from 'node:net';
import { extractClientIp } from '@/lib/client-ip.server';
import { withApiObservability } from '@/lib/api-observability.server';
import {
  SharedQuotaLimitError,
  SharedQuotaRequestError,
  SharedQuotaStoreUnavailableError,
  resolveSharedQuotaStore,
  type SharedQuotaLeaseHandle,
  type SharedQuotaStore,
} from '@/lib/commercial/shared-quota-store.server';
import {
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '@/lib/ops-alerting.server';

/**
 * General rate-limit / abuse guard for NON-AI API routes (server-only).
 *
 * AI routes keep their own entitlement + credit + quota path
 * (lib/ai-route-guard.server.ts); this guard refuses /api/ai/* so the two
 * systems can never double-count or be swapped to bypass AI controls.
 * /api/health is exempt: a liveness probe must not be throttled into a
 * false outage, and it returns only coarse gate posture. Exact
 * POST /api/practice/upload is also exempt: that handler performs no
 * upload, storage, search or AI work and unconditionally returns the
 * deterministic 403 REAL_CLIENT_UPLOADS_PROHIBITED refusal, which must
 * not be masked by a rate-limit identity/store 503. Every other method,
 * subpath and route remains guarded.
 *
 * Fail-closed shared-store boundary: counting/concurrency state lives in
 * the shared quota store (lib/commercial/shared-quota-store.server.ts).
 * Development/test use its bounded in-memory implementation. Production
 * requires an injected durable adapter — without one every guarded route
 * returns 503, whatever CLPA_SHARED_QUOTA_STORE names, because per-instance
 * counters multiply limits by instance count and env text is not an
 * implementation. No commercial durable adapter is wired yet (the
 * loopback/temp-dir file store exists only for the local production-
 * integration harness), payments/external AI
 * remain OFF, and this guard enables neither.
 *
 * Identity: `uid` must come from a verified caller (never a header, query
 * parameter or body field — those are ignored). Otherwise the trusted
 * client IP is used, and forwarded headers count only behind an explicitly
 * trusted proxy (lib/client-ip.server.ts). In production a public request
 * with neither a verified uid nor a trusted IP fails closed (503) instead
 * of collapsing every caller into one spoofable/global bucket. Verified
 * uid and IP identities are SHA-256 hashed before reaching the store, so
 * raw identifiers never become quota keys. Development/test fall back to a
 * single bounded `anon` bucket so local routes still exercise the guard.
 *
 * The lease is held while the wrapped handler runs and released after it
 * returns/throws, giving both a sliding-window limit and a concurrency
 * cap. Streaming responses release when the handler returns, so routes
 * that stream long bodies should call enforceApiRateLimit directly and
 * deferUntilSettled on their own completion promise.
 */

export type ApiRateLimitPolicyClass =
  | 'read'
  | 'search'
  | 'validator'
  | 'write'
  | 'auth'
  | 'billing'
  | 'webhook'
  | 'upload';

export interface ApiRateLimitPolicy {
  maxRequestsPerWindow: number;
  windowMs: number;
  maxConcurrentPerUser: number;
  concurrencyTtlMs: number;
}

export const API_RATE_LIMIT_POLICIES: Record<ApiRateLimitPolicyClass, ApiRateLimitPolicy> = {
  read: { maxRequestsPerWindow: 120, windowMs: 60_000, maxConcurrentPerUser: 20, concurrencyTtlMs: 60_000 },
  search: { maxRequestsPerWindow: 60, windowMs: 60_000, maxConcurrentPerUser: 10, concurrencyTtlMs: 60_000 },
  validator: { maxRequestsPerWindow: 60, windowMs: 60_000, maxConcurrentPerUser: 10, concurrencyTtlMs: 60_000 },
  write: { maxRequestsPerWindow: 30, windowMs: 60_000, maxConcurrentPerUser: 5, concurrencyTtlMs: 60_000 },
  auth: { maxRequestsPerWindow: 60, windowMs: 60_000, maxConcurrentPerUser: 10, concurrencyTtlMs: 60_000 },
  billing: { maxRequestsPerWindow: 10, windowMs: 60_000, maxConcurrentPerUser: 2, concurrencyTtlMs: 60_000 },
  webhook: { maxRequestsPerWindow: 180, windowMs: 60_000, maxConcurrentPerUser: 20, concurrencyTtlMs: 60_000 },
  upload: { maxRequestsPerWindow: 10, windowMs: 60_000, maxConcurrentPerUser: 2, concurrencyTtlMs: 60_000 },
};

/** Hard caps: a route policy override can tighten, never effectively disable. */
export const API_RATE_LIMIT_HARD_CAPS = {
  maxRequestsPerWindow: 10_000,
  windowMs: 60 * 60_000,
  maxConcurrentPerUser: 100,
  concurrencyTtlMs: 30 * 60_000,
} as const;

export class ApiRateLimitError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, code: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiRateLimitError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ApiRateLimitClassification {
  exempt: boolean;
  policyClass: ApiRateLimitPolicyClass;
  policy: ApiRateLimitPolicy;
  routeKey: string;
  pathname: string;
  method: string;
}

function configError(message: string): ApiRateLimitError {
  return new ApiRateLimitError(message, 503, 'API_RATE_LIMIT_CONFIG_INVALID');
}

function normalizePathname(req: Request): string {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url).pathname);
  } catch {
    throw configError('Request URL could not be classified for rate limiting.');
  }
  if (pathname.length > 512) {
    throw configError('Request path is too long to classify for rate limiting.');
  }
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
  return pathname;
}

export function classifyApiRateLimit(req: Request): ApiRateLimitClassification {
  const method = (req.method || 'GET').toUpperCase();
  const pathname = normalizePathname(req);
  const lower = pathname.toLowerCase();
  if (lower !== '/api' && !lower.startsWith('/api/')) {
    throw configError('General API rate-limit guard applied outside /api.');
  }
  if (lower === '/api/ai' || lower.startsWith('/api/ai/')) {
    throw configError('AI routes must use the AI route guard, not the general API rate-limit guard.');
  }

  let policyClass: ApiRateLimitPolicyClass;
  if (lower === '/api/billing/webhook') policyClass = 'webhook';
  else if (lower === '/api/billing/checkout') policyClass = 'billing';
  else if (lower === '/api/practice/upload') policyClass = 'upload';
  else if (lower === '/api/judgment-search' || lower.startsWith('/api/judgment-search/')) {
    policyClass = 'search';
  } else if (
    lower === '/api/me/entitlements' ||
    lower === '/api/owner-plan' ||
    lower === '/api/daily-judgments/intake'
  ) {
    policyClass = 'auth';
  } else if (method === 'GET' || method === 'HEAD') policyClass = 'read';
  else if (method === 'POST') policyClass = 'validator';
  else policyClass = 'write';

  const exempt =
    (lower === '/api/health' && (method === 'GET' || method === 'HEAD')) ||
    (lower === '/api/practice/upload' && method === 'POST') ||
    method === 'OPTIONS';
  const digest = crypto
    .createHash('sha256')
    .update(`${method} ${lower}`)
    .digest('base64url')
    .slice(0, 24);
  return {
    exempt,
    policyClass,
    policy: { ...API_RATE_LIMIT_POLICIES[policyClass] },
    routeKey: `api_${policyClass}_${digest}`,
    pathname,
    method,
  };
}

function validatePolicy(policy: ApiRateLimitPolicy): ApiRateLimitPolicy {
  const checks: Array<[keyof ApiRateLimitPolicy, number, number]> = [
    ['maxRequestsPerWindow', 1, API_RATE_LIMIT_HARD_CAPS.maxRequestsPerWindow],
    ['windowMs', 1_000, API_RATE_LIMIT_HARD_CAPS.windowMs],
    ['maxConcurrentPerUser', 1, API_RATE_LIMIT_HARD_CAPS.maxConcurrentPerUser],
    ['concurrencyTtlMs', 1_000, API_RATE_LIMIT_HARD_CAPS.concurrencyTtlMs],
  ];
  for (const [key, min, max] of checks) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < min || value > max) {
      throw configError(`Rate-limit policy ${key} is outside its bounded range.`);
    }
  }
  return policy;
}

function hashedIdentity(prefix: 'u' | 'ip', value: string): string {
  const digest = crypto.createHash('sha256').update(value).digest('base64url').slice(0, 43);
  return `${prefix}_${digest}`;
}

export interface EnforceApiRateLimitOptions {
  /** Verified caller uid only. Caller-supplied headers/body are never read. */
  uid?: string;
  /** Trusted client IP; defaults to trusted-proxy extraction from headers. */
  ip?: string;
  /** Tighten/adjust the class policy within hard caps. */
  policy?: Partial<ApiRateLimitPolicy>;
  /** Injected shared store; production accepts durable adapters only. */
  store?: SharedQuotaStore;
  /** Ops-alert dispatcher for quota-store failures (provider OFF). */
  alertDispatcher?: AlertDispatcher;
  env?: Record<string, string | undefined>;
  nowMs?: number;
  signal?: AbortSignal;
}

export interface ApiRateLimitLease {
  readonly leaseId: string;
  readonly expiresAtMs: number;
  readonly policyClass: ApiRateLimitPolicyClass;
  release(): Promise<void>;
  deferUntilSettled(work: Promise<unknown>, graceMs?: number): void;
}

function resolveStore(
  options: EnforceApiRateLimitOptions,
  env: Record<string, string | undefined>
): SharedQuotaStore {
  if (options.store) {
    const store = options.store;
    if (store.durable !== (store.kind === 'durable')) {
      const error = new ApiRateLimitError(
        'Shared rate-limit store declaration is inconsistent; refusing it.',
        503,
        'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
      void alertOnQuotaStoreFailure(
        { operation: 'shared-quota-resolve', error },
        options.alertDispatcher
      );
      throw error;
    }
    if (env.NODE_ENV === 'production' && !store.durable) {
      const error = new ApiRateLimitError(
        'Durable shared rate-limit store is not configured; guarded API routes fail closed in production.',
        503,
        'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
      void alertOnQuotaStoreFailure(
        { operation: 'shared-quota-resolve', error },
        options.alertDispatcher
      );
      throw error;
    }
    return store;
  }
  try {
    // Resolver failures alert inside resolveSharedQuotaStore.
    return resolveSharedQuotaStore({ env, alertDispatcher: options.alertDispatcher });
  } catch (error) {
    if (error instanceof SharedQuotaStoreUnavailableError) {
      throw new ApiRateLimitError(
        'Durable shared rate-limit store is not configured; guarded API routes fail closed in production.',
        503,
        'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
    }
    throw error;
  }
}

/**
 * Acquire a rate-limit/concurrency lease, or null for exempt routes.
 * Callers that do not use withApiRateLimit must release the lease.
 */
export async function enforceApiRateLimit(
  req: Request,
  options: EnforceApiRateLimitOptions = {}
): Promise<ApiRateLimitLease | null> {
  const classification = classifyApiRateLimit(req);
  if (classification.exempt) return null;
  const env = options.env ?? process.env;
  const policy = validatePolicy({ ...classification.policy, ...(options.policy ?? {}) });

  if (options.uid !== undefined && (!options.uid || options.uid.length > 128)) {
    throw configError('Verified uid supplied to the rate-limit guard is invalid.');
  }
  if (options.ip !== undefined && options.ip !== 'unknown' && !net.isIP(options.ip)) {
    throw configError('Trusted IP supplied to the rate-limit guard is invalid.');
  }
  const ip = options.ip ?? extractClientIp(req, env);
  const hasTrustedIp = ip !== 'unknown' && net.isIP(ip) !== 0;
  if (env.NODE_ENV === 'production' && !options.uid && !hasTrustedIp) {
    throw new ApiRateLimitError(
      'Rate-limit identity is unavailable: configure a trusted proxy or pass a verified caller uid.',
      503,
      'API_RATE_LIMIT_IDENTITY_UNAVAILABLE'
    );
  }
  const identity = options.uid
    ? hashedIdentity('u', options.uid)
    : hasTrustedIp
      ? hashedIdentity('ip', ip)
      : 'anon';

  const store = resolveStore(options, env);
  let handle: SharedQuotaLeaseHandle;
  try {
    handle = await store.acquire({
      routeKey: classification.routeKey,
      uid: identity,
      ip: hasTrustedIp ? ip : 'unknown',
      maxRequestsPerWindow: policy.maxRequestsPerWindow,
      windowMs: policy.windowMs,
      maxConcurrentPerUser: policy.maxConcurrentPerUser,
      concurrencyTtlMs: policy.concurrencyTtlMs,
      nowMs: options.nowMs,
      signal: options.signal ?? req.signal,
    });
  } catch (error) {
    if (error instanceof SharedQuotaLimitError) {
      throw new ApiRateLimitError(
        'Too many requests for this API route. Please retry after the indicated delay.',
        429,
        'API_RATE_LIMITED',
        error.retryAfterSeconds
      );
    }
    if (error instanceof SharedQuotaStoreUnavailableError) {
      // Same operation/dedupe key the file store uses, so a failure it
      // already alerted is cooldown-suppressed here, not double-counted.
      await alertOnQuotaStoreFailure(
        { operation: 'shared-quota-acquire', error },
        options.alertDispatcher
      );
      throw new ApiRateLimitError(
        'Shared rate-limit store is unavailable; guarded API routes fail closed.',
        503,
        'API_RATE_LIMIT_STORE_UNAVAILABLE'
      );
    }
    if (error instanceof SharedQuotaRequestError && error.status === 499) {
      throw new ApiRateLimitError(
        'Client disconnected before the API request started.',
        499,
        'API_RATE_LIMIT_ABORTED'
      );
    }
    if (error instanceof ApiRateLimitError) throw error;
    // Unknown store failures must not become an unguarded pass, and their
    // messages may contain backend detail that must not reach callers.
    // Alert name/code only at this swallow boundary, then fail closed.
    await alertOnQuotaStoreFailure(
      { operation: 'shared-quota-acquire', error },
      options.alertDispatcher
    );
    throw new ApiRateLimitError(
      'Shared rate-limit store is unavailable; guarded API routes fail closed.',
      503,
      'API_RATE_LIMIT_STORE_UNAVAILABLE'
    );
  }

  let released = false;
  return {
    leaseId: handle.leaseId,
    expiresAtMs: handle.expiresAtMs,
    policyClass: classification.policyClass,
    release: async () => {
      if (released) return;
      released = true;
      await handle.release();
    },
    deferUntilSettled: (work, graceMs) => handle.deferUntilSettled(work, graceMs),
  };
}

export function apiRateLimitErrorResponse(error: unknown): Response | null {
  if (!(error instanceof ApiRateLimitError)) return null;
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
    headers['Retry-After'] = String(Math.ceil(error.retryAfterSeconds));
  }
  return Response.json(
    { ok: false, error: error.message, code: error.code },
    { status: error.status, headers }
  );
}

/**
 * Run a non-AI route handler under the guard. Guard failures return the
 * mapped 429/503 response; handler errors release the lease and rethrow so
 * each route keeps its own error contract.
 */
export async function withApiRateLimit(
  req: Request,
  options: EnforceApiRateLimitOptions,
  handler: () => Promise<Response>
): Promise<Response> {
  // Observability wraps the guard itself so rate-limit rejections are
  // also logged (coarse method/pathname/status only) and carry the
  // x-request-id echoed by middleware. Provider sending remains OFF.
  return withApiObservability(req, () => runRateLimited(req, options, handler));
}

async function runRateLimited(
  req: Request,
  options: EnforceApiRateLimitOptions,
  handler: () => Promise<Response>
): Promise<Response> {
  let lease: ApiRateLimitLease | null;
  try {
    lease = await enforceApiRateLimit(req, options);
  } catch (error) {
    const response = apiRateLimitErrorResponse(error);
    if (response) return response;
    throw error;
  }
  try {
    const response = await handler();
    if (lease) {
      try {
        response.headers.set('X-RateLimit-Policy', lease.policyClass);
      } catch {
        // Immutable response headers: the guard still applied.
      }
    }
    return response;
  } finally {
    // A lost release is bounded by the lease TTL; it must not mask the
    // handler's response or error.
    await lease?.release().catch(() => {});
  }
}

import crypto from 'node:crypto';
import net from 'node:net';
import { NextResponse } from 'next/server';
import { ACADEMY_IDENTITY } from '@/lib/env';
import { EntitlementError, type EntitlementSnapshot } from '@/lib/commercial/entitlements';
import { requireEntitlementForCaller } from '@/lib/commercial/entitlements.server';
import { DurableStoreUnavailableError } from '@/lib/commercial/durable-store.server';
import {
  SharedQuotaLimitError,
  SharedQuotaRequestError,
  SharedQuotaStoreUnavailableError,
  resolveSharedQuotaStore,
  type SharedQuotaStore,
} from '@/lib/commercial/shared-quota-store.server';
import { creditCostForFeature, type FeatureKey } from '@/lib/commercial/features';
import {
  getOwnerRevocationChecker,
  ownerIdentityConfigFromEnv,
  verifyOwnerIdentity,
} from '@/lib/owner-identity.server';
import { AiUsageReplayError, reserveAiUsage, type AiUsageHandle } from '@/lib/commercial/ai-usage.server';
import {
  SessionRevocationUnavailableError,
  SessionRevokedError,
  checkSessionRevocation,
  getSessionRevocationStore,
  makeOwnerRevocationChecker,
  sessionPolicyFromEnv,
} from '@/lib/session-revocation.server';
import { extractClientIp } from '@/lib/client-ip.server';
import {
  RequestBodyError,
  assertJsonContentType as assertStrictJsonContentType,
} from '@/lib/request-body.server';
import {
  recordAuthFailure,
  type AuthFailureCategory,
} from '@/lib/ops-alerting.server';

export { extractClientIp };

export type { AiUsageHandle };

const SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedAiCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  ip: string;
  authTimeSeconds?: number;
  /** Token `iat`, epoch seconds. */
  issuedAtSeconds?: number;
  ownerClaim?: unknown;
  secondFactor?: string;
  signInProvider?: string;
}

export interface RouteQuotaConfig {
  routeKey: string;
  maxRequestsPerWindow: number;
  windowMs: number;
  maxConcurrentPerUser: number;
  timeoutMs: number;
  /**
   * Scoped daily-cap exemption (audit P1, 2026-12-27). Only for routes
   * that are not AI generation and carry their own daily bucket:
   * judgment search (plan quota via SEARCH_DAILY_QUOTA_ROUTE_KEY) and
   * the deep-research status poll (the start request already counted).
   * Without this, search/poll traffic cross-exhausted the AI tools'
   * daily cap and vice versa. AI generation routes must not set it.
   */
  exemptFromDailyCap?: boolean;
}

/** Per-user daily cap across AI generation tools only (see
 * exemptFromDailyCap scoping above). The synchronous lease path holds
 * it in process memory: each server instance counts separately and a
 * restart resets it. The shared/durable path
 * (acquireAiQuotaLeaseShared) enforces the same cap through the shared
 * quota store under AI_DAILY_QUOTA_ROUTE_KEY. */
export const AI_DAILY_REQUEST_CAP = 50;
export const AI_DAILY_QUOTA_ROUTE_KEY = 'ai-daily-cap';
const AI_DAY_MS = 24 * 60 * 60 * 1000;

export class AiGuardError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'AiGuardError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformedDeclaration(what: string): never {
  throw new AiGuardError(`${what} declaration is malformed; failing closed.`, 503);
}

function isBoundedInteger(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

export function jsonNoStore(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): NextResponse {
  if (!isRecord(init)) malformedDeclaration('JSON response options');
  const status = init.status ?? 200;
  if (!isBoundedInteger(status, 100, 599)) malformedDeclaration('JSON response status');
  if (init.headers !== undefined && !isRecord(init.headers)) {
    malformedDeclaration('JSON response headers');
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(init.headers ?? {})) {
    if (typeof value !== 'string') malformedDeclaration('JSON response headers');
    // no-store is this helper's guarantee for sensitive API responses:
    // a caller-supplied Cache-Control (any case) must never replace it
    // with a shared-cacheable policy.
    if (name.toLowerCase() === 'cache-control') continue;
    headers[name] = value;
  }
  return NextResponse.json(body, {
    status,
    headers: {
      ...headers,
      'Cache-Control': 'no-store',
    },
  });
}

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(SECURE_TOKEN_CERTS_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new AiGuardError(
        'Unable to verify authentication credentials right now. Please try again shortly.',
        503
      );
    }

    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 300;
    cachedCerts = certs;
    cachedCertsExpiresAt = now + maxAgeSec * 1000;
    return certs;
  } finally {
    clearTimeout(timer);
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const decoded = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(decoded) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

export interface VerifyFirebaseTokenOptions {
  projectId?: string;
  nowSeconds?: number;
  getPublicKeyByKid?: (kid: string) => Promise<string | undefined>;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface FirebaseJwtPayload {
  aud?: string;
  iss?: string;
  sub?: string;
  user_id?: string;
  email?: string;
  email_verified?: boolean;
  exp?: number;
  iat?: number;
  auth_time?: number;
  clpa_owner?: unknown;
  firebase?: {
    sign_in_provider?: string;
    sign_in_second_factor?: string;
  };
}

export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyFirebaseTokenOptions = {}
): Promise<Omit<VerifiedAiCaller, 'ip'>> {
  // Malformed declarations fail closed as 401 before any comparison:
  // a NaN/string nowSeconds would otherwise make every expiry and
  // issue-time comparison false and revive an expired token.
  if (!isRecord(options)) throw new AiGuardError('Malformed authentication token options.', 401);
  if (
    options.nowSeconds !== undefined &&
    !isBoundedInteger(options.nowSeconds, 0, Number.MAX_SAFE_INTEGER)
  ) {
    throw new AiGuardError('Malformed authentication token options.', 401);
  }
  if (
    options.projectId !== undefined &&
    (typeof options.projectId !== 'string' || !options.projectId.trim())
  ) {
    throw new AiGuardError('Malformed authentication token options.', 401);
  }
  if (
    options.getPublicKeyByKid !== undefined &&
    typeof options.getPublicKeyByKid !== 'function'
  ) {
    throw new AiGuardError('Malformed authentication token options.', 401);
  }
  if (typeof token !== 'string' || token.length === 0) {
    throw new AiGuardError('Invalid authentication token format.', 401);
  }
  if (token.length > 16_384) throw new AiGuardError('Authentication token is too large.', 401);
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    throw new AiGuardError('Invalid authentication token format.', 401);
  }

  let header: JwtHeader;
  let payload: FirebaseJwtPayload;
  try {
    header = decodeBase64UrlJson<JwtHeader>(parts[0]);
    payload = decodeBase64UrlJson<FirebaseJwtPayload>(parts[1]);
  } catch {
    throw new AiGuardError('Malformed authentication token.', 401);
  }

  if (
    !header || typeof header !== 'object' || Array.isArray(header) ||
    !payload || typeof payload !== 'object' || Array.isArray(payload)
  ) {
    throw new AiGuardError('Malformed authentication token.', 401);
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
    throw new AiGuardError('Unsupported or incomplete authentication token header.', 401);
  }

  const projectId = options.projectId || ACADEMY_IDENTITY.expectedFirebaseProjectId;
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new AiGuardError('Authentication token audience does not match Criminal Law Practice Academy.', 401);
  }
  if (payload.iss !== expectedIssuer) {
    throw new AiGuardError('Authentication token issuer is not trusted.', 401);
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new AiGuardError('Authentication token subject is invalid.', 401);
  }
  if (!Number.isInteger(payload.exp) || (payload.exp as number) <= nowSec) {
    throw new AiGuardError('Your session token has expired. Please refresh your sign-in.', 401);
  }
  if (
    !Number.isInteger(payload.iat) ||
    (payload.iat as number) <= 0 ||
    (payload.iat as number) > nowSec + 300
  ) {
    throw new AiGuardError('Authentication token issue time is invalid.', 401);
  }
  // auth_time is optional at this layer for legacy tokens, but when present
  // it must be sane: authentication cannot complete after issuance (beyond
  // clock skew). The session-revocation gate requires it when enabled.
  if (payload.auth_time !== undefined) {
    if (
      !Number.isInteger(payload.auth_time) ||
      payload.auth_time <= 0 ||
      payload.auth_time > nowSec + 300 ||
      payload.auth_time > (payload.iat as number) + 300
    ) {
      throw new AiGuardError('Authentication token auth time is invalid.', 401);
    }
  }

  let publicKeyPem: string | undefined;
  if (options.getPublicKeyByKid) {
    try {
      publicKeyPem = await options.getPublicKeyByKid(header.kid);
    } catch {
      throw new AiGuardError('Unable to match signing certificate for authentication token.', 401);
    }
  } else {
    const certs = await fetchGoogleSecureTokenCerts();
    publicKeyPem = Object.hasOwn(certs, header.kid) ? certs[header.kid] : undefined;
  }

  if (typeof publicKeyPem !== 'string' || !publicKeyPem) {
    throw new AiGuardError('Unable to match signing certificate for authentication token.', 401);
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();

  const signatureBytes = decodeBase64UrlBuffer(parts[2]);
  let signatureValid = false;
  try {
    signatureValid = verifier.verify(publicKeyPem, signatureBytes);
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) {
    throw new AiGuardError('Authentication token signature verification failed.', 401);
  }

  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email.trim()) {
    throw new AiGuardError(
      'A verified email address is required to use AI study tools. Please sign in with a verified Google account.',
      403
    );
  }

  return {
    uid: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: true,
    authTimeSeconds: typeof payload.auth_time === 'number' ? payload.auth_time : undefined,
    issuedAtSeconds: payload.iat,
    ownerClaim: payload.clpa_owner,
    secondFactor:
      typeof payload.firebase?.sign_in_second_factor === 'string'
        ? payload.firebase.sign_in_second_factor
        : undefined,
    signInProvider:
      typeof payload.firebase?.sign_in_provider === 'string'
        ? payload.firebase.sign_in_provider
        : undefined,
  };
}

/**
 * Single strict implementation lives in lib/request-body.server.ts:
 * bogus kinds (`text/foo+json`, `application/+json`), duplicate or
 * bogus charset/params and malformed headers declarations all refuse
 * there. This wrapper only re-types the refusal as AiGuardError so AI
 * route error mapping (guardErrorToResponse) is unchanged; it must
 * never re-implement a laxer check of its own.
 */
export function assertJsonContentType(req: Request): void {
  try {
    assertStrictJsonContentType(req);
  } catch (error) {
    let message: unknown;
    try {
      message = error instanceof RequestBodyError ? error.message : undefined;
    } catch {
      message = undefined;
    }
    throw new AiGuardError(
      typeof message === 'string' && message.trim() && message.length <= 512
        ? message
        : 'Expected an application/json request body.',
      415
    );
  }
}

/**
 * Auth-failure spike counting at the verification boundary. Only a
 * coarse category is counted — never a UID, email, IP or token — through
 * lib/ops-alerting.server.ts (provider OFF, local log sink or fail-closed
 * no-send, bounded window, cooldown-deduped). Counting is best-effort:
 * a throwing recorder never changes the auth outcome or masks the
 * original rejection. Infrastructure failures (503 certificate fetch,
 * revocation store unavailable) are not credential failures and are not
 * counted here; they surface through the API server-error alert instead.
 */
export type AuthFailureRecorder = (
  category: AuthFailureCategory
) => Promise<unknown>;

async function countAuthFailure(
  recorder: AuthFailureRecorder | undefined,
  category: AuthFailureCategory
): Promise<void> {
  try {
    await (recorder ?? recordAuthFailure)(category);
  } catch {
    // Alerting must never break or mask authentication.
  }
}

export interface RequireVerifiedCallerOptions {
  /** Injectable for tests; defaults to the ops-alerting counting hook. */
  recordAuthFailure?: AuthFailureRecorder;
}

export async function requireVerifiedAiCaller(
  req: Request,
  options?: RequireVerifiedCallerOptions
): Promise<VerifiedAiCaller> {
  let authHeader = '';
  try {
    const value: unknown = req.headers.get('authorization');
    authHeader = typeof value === 'string' ? value : '';
  } catch {
    authHeader = '';
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]?.trim()) {
    await countAuthFailure(options?.recordAuthFailure, 'missing_bearer');
    throw new AiGuardError(
      'Sign in with your verified Criminal Law Practice Academy account to use AI chamber tools.',
      401
    );
  }

  let verified: Awaited<ReturnType<typeof verifyFirebaseIdToken>>;
  try {
    verified = await verifyFirebaseIdToken(match[1].trim());
  } catch (error) {
    if (error instanceof AiGuardError && (error.status === 401 || error.status === 403)) {
      await countAuthFailure(options?.recordAuthFailure, 'invalid_bearer');
    }
    throw error;
  }
  // Session revocation/freshness: active when a store is registered or
  // CLPA_REQUIRE_SESSION_REVOCATION=true (missing/production non-durable
  // store then fails closed). Owner callers get the stricter owner policy
  // here too, not only in requireSoleOwner.
  const policy = sessionPolicyFromEnv(process.env);
  const store = getSessionRevocationStore();
  if (store || policy.required) {
    const role =
      verified.email.trim().toLowerCase() ===
      ACADEMY_IDENTITY.soleOwnerEmail.trim().toLowerCase()
        ? 'owner'
        : 'user';
    try {
      await checkSessionRevocation(verified, {
        store,
        role,
        required: policy.required || Boolean(store),
        production: process.env.NODE_ENV === 'production',
        clockSkewSeconds: policy.clockSkewSeconds,
        maxAuthAgeSeconds: policy.maxAuthAgeSecondsByRole[role],
      });
    } catch (error) {
      if (error instanceof SessionRevokedError) {
        await countAuthFailure(options?.recordAuthFailure, 'revoked');
      }
      throw error;
    }
  }
  return {
    ...verified,
    ip: extractClientIp(req),
  };
}


// Authorization uses a verified Firebase token, never a caller-supplied role or email.
export async function requireSoleOwner(
  req: Request,
  options?: RequireVerifiedCallerOptions & {
    /** Injectable for tests; defaults to full token verification above. */
    verifyCaller?: (req: Request) => Promise<VerifiedAiCaller>;
  }
): Promise<VerifiedAiCaller> {
  if (options?.verifyCaller !== undefined && typeof options.verifyCaller !== 'function') {
    await countAuthFailure(options?.recordAuthFailure, 'owner_identity_rejected');
    throw new AiGuardError('Only the verified Sole Owner may perform this operation.', 403);
  }
  const caller = options?.verifyCaller
    ? await options.verifyCaller(req)
    : await requireVerifiedAiCaller(req, options);
  if (
    !isRecord(caller) ||
    typeof caller.uid !== 'string' ||
    !caller.uid ||
    typeof caller.email !== 'string' ||
    !caller.email
  ) {
    await countAuthFailure(options?.recordAuthFailure, 'owner_identity_rejected');
    throw new AiGuardError('Only the verified Sole Owner may perform this operation.', 403);
  }
  const sessionStore = getSessionRevocationStore();
  const result = await verifyOwnerIdentity(
    caller,
    ownerIdentityConfigFromEnv(process.env, ACADEMY_IDENTITY.soleOwnerEmail),
    {
      production: process.env.NODE_ENV === 'production',
      revocationChecker:
        getOwnerRevocationChecker() ??
        (sessionStore ? makeOwnerRevocationChecker(sessionStore) : undefined),
    }
  );
  if (!result.isOwner) {
    await countAuthFailure(options?.recordAuthFailure, 'owner_identity_rejected');
    throw new AiGuardError('Only the verified Sole Owner may perform this operation.', 403);
  }
  return caller;
}

/**
 * Server-side entitlement gate for AI routes. Runs after token verification
 * and before quota leasing / any external AI call. Deny by default: with no
 * durable subscription store, development/test resolve non-owners to the
 * free plan (no AI features) and production fails closed with 503 for paid
 * or credit-costing features; the verified sole owner bypasses. This never
 * enables payments or external AI by itself.
 */
export async function requireAiEntitlement(
  caller: VerifiedAiCaller,
  feature: FeatureKey,
  quotaCost: number = creditCostForFeature(feature)
): Promise<EntitlementSnapshot> {
  return requireEntitlementForCaller(caller, feature, quotaCost);
}

/**
 * Reserve AI credits before provider work. Pass the handle as `usage` to
 * runAiWorkWithTimeout: commit on provider completion, release on failure,
 * timeout or client abort. Fail-closed without a durable store in prod.
 */
export async function reserveAiRouteUsage(
  req: Request,
  caller: VerifiedAiCaller,
  snapshot: EntitlementSnapshot,
  feature: FeatureKey
): Promise<AiUsageHandle> {
  let idempotencyKey: string | null = null;
  try {
    const value: unknown = req.headers.get('idempotency-key');
    idempotencyKey = typeof value === 'string' ? value : null;
  } catch {
    malformedDeclaration('AI usage request');
  }
  return reserveAiUsage({
    caller, snapshot, feature,
    idempotencyKey,
  });
}

// Preserve synthetic validation errors and existing JSON contracts; no data is persisted here.
export function ownerAuthorizationError(error: unknown) {
  const status = error instanceof AiGuardError ? error.status : 503;
  const message = error instanceof AiGuardError ? error.message : 'Unable to verify owner identity.';
  return jsonNoStore({ ok: false, status, error: message, errors: [message], violatedRules: [message],
    filingReady: false, stagingOnly: true, approvalGranted: false }, { status });
}

interface QuotaBucket { timestamps: number[]; expiresAt: number; }
interface ConcurrencyEntry { leaseIds: Set<number>; expiresAt: number; }

export const AI_QUOTA_STORE_MAX_KEYS = 10_000;
export const AI_CONCURRENCY_STORE_MAX_KEYS = 10_000;
const CONCURRENCY_TTL_MS = 10 * 60_000;

const quotaStore = new Map<string, QuotaBucket>();
const dailyQuotaStore = new Map<string, QuotaBucket>();
const concurrencyStore = new Map<string, ConcurrencyEntry>();

function sweepExpired<V extends { expiresAt: number }>(store: Map<string, V>, nowMs: number): void {
  for (const [key, value] of store) {
    if (value.expiresAt <= nowMs) store.delete(key);
  }
}

let lastQuotaSweepMs = 0;
function ensureCapacity<V extends { expiresAt: number }>(
  store: Map<string, V>, maxKeys: number, nowMs: number, newKeys = 1
): void {
  if (store.size + newKeys <= maxKeys) return;
  sweepExpired(store, nowMs);
  // Fail closed: never evict unexpired quota/concurrency state, as that
  // would hand an attacker a quota reset by flooding distinct keys.
  if (store.size + newKeys > maxKeys) {
    throw new AiGuardError('AI request capacity is temporarily full. Please retry shortly.', 429, 30);
  }
}

function checkBucket(key: string, max: number, windowMs: number, nowMs: number, store: Map<string, QuotaBucket> = quotaStore) {
  const bucket = store.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > nowMs - windowMs);
  if (bucket.timestamps.length === 0) { store.delete(key); return { allowed: true, retryAfterSeconds: 0 }; }
  if (bucket.timestamps.length >= max) {
    const retryMs = Math.max(1000, (bucket.timestamps[0] ?? nowMs) + windowMs - nowMs);
    return { allowed: false, retryAfterSeconds: Math.ceil(retryMs / 1000) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function commitBucket(key: string, windowMs: number, nowMs: number, store: Map<string, QuotaBucket> = quotaStore): void {
  let bucket = store.get(key);
  if (bucket) store.delete(key); // refresh LRU position
  else { ensureCapacity(store, store === dailyQuotaStore ? AI_QUOTA_STORE_MAX_KEYS * 2 : AI_QUOTA_STORE_MAX_KEYS, nowMs); bucket = { timestamps: [], expiresAt: 0 }; }
  bucket.timestamps.push(nowMs);
  bucket.expiresAt = nowMs + windowMs;
  store.set(key, bucket);
}

export interface QuotaLease {
  release: () => void;
  /**
   * Transfer release ownership to background work: release() becomes a no-op
   * and the concurrency slot is freed only when `work` settles, or after
   * `graceMs` (default 60s) if it never settles despite an abort signal.
   * This stops a timed-out request freeing its slot while provider work is
   * still running, without leaking the slot forever on a hung provider.
   */
  deferUntilSettled: (work: Promise<unknown>, graceMs?: number) => void;
}

let nextLeaseId = 1;

/**
 * Bogus quota declarations (NaN/string/Infinity limits, missing uid or
 * route key, NaN clock) would silently disable the rate/concurrency
 * caps, because every comparison against NaN is false. Refuse them
 * before any bucket or lease state is touched.
 */
function assertQuotaDeclaration(
  caller: { uid: string; ip: string },
  config: Pick<RouteQuotaConfig, 'routeKey' | 'maxRequestsPerWindow' | 'windowMs' | 'maxConcurrentPerUser' | 'exemptFromDailyCap'>
): void {
  if (
    !isRecord(caller) ||
    typeof caller.uid !== 'string' ||
    !caller.uid ||
    caller.uid.length > 128 ||
    typeof caller.ip !== 'string'
  ) {
    malformedDeclaration('AI quota caller');
  }
  if (
    !isRecord(config) ||
    typeof config.routeKey !== 'string' ||
    !config.routeKey ||
    config.routeKey.length > 128 ||
    !isBoundedInteger(config.maxRequestsPerWindow, 1, 100_000) ||
    !isBoundedInteger(config.windowMs, 1, 86_400_000) ||
    !isBoundedInteger(config.maxConcurrentPerUser, 1, 10_000) ||
    // A truthy non-boolean exemption would silently lift the daily cap.
    (config.exemptFromDailyCap !== undefined && typeof config.exemptFromDailyCap !== 'boolean')
  ) {
    malformedDeclaration('AI quota configuration');
  }
}

export function acquireAiQuotaLease(
  caller: { uid: string; ip: string },
  config: Pick<RouteQuotaConfig, 'routeKey' | 'maxRequestsPerWindow' | 'windowMs' | 'maxConcurrentPerUser' | 'exemptFromDailyCap'>,
  nowMs = Date.now()
): QuotaLease {
  assertQuotaDeclaration(caller, config);
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs) || nowMs < 0) {
    malformedDeclaration('AI quota clock');
  }
  sweepExpired(concurrencyStore, nowMs);
  if (nowMs - lastQuotaSweepMs >= 60_000) { sweepExpired(quotaStore, nowMs); lastQuotaSweepMs = nowMs; }
  const concKey = `${config.routeKey}:conc:${caller.uid}`;
  const current = concurrencyStore.get(concKey);
  if ((current?.leaseIds.size ?? 0) >= config.maxConcurrentPerUser) {
    throw new AiGuardError('You already have an active AI request in progress for this tool. Please wait for it to finish.', 429, 5);
  }
  const uidKey = `${config.routeKey}:uid:${caller.uid}`;
  const uidCheck = checkBucket(uidKey, config.maxRequestsPerWindow, config.windowMs, nowMs);
  if (!uidCheck.allowed) throw new AiGuardError(`Rate limit reached for this AI tool. Please wait ${uidCheck.retryAfterSeconds}s before retrying.`, 429, uidCheck.retryAfterSeconds);

  let ipKey: string | null = null;
  if (caller.ip && caller.ip !== 'unknown' && net.isIP(caller.ip)) {
    ipKey = `${config.routeKey}:ip:${caller.ip}`;
    const ipLimit = Math.max(config.maxRequestsPerWindow * 3, config.maxRequestsPerWindow + 5);
    const ipCheck = checkBucket(ipKey, ipLimit, config.windowMs, nowMs);
    if (!ipCheck.allowed) throw new AiGuardError(`Network rate limit reached for this AI tool. Please wait ${ipCheck.retryAfterSeconds}s.`, 429, ipCheck.retryAfterSeconds);
  }

  const dailyKey = config.exemptFromDailyCap ? null : `daily:uid:${caller.uid}`;
  if (dailyKey) {
    const dailyCheck = checkBucket(dailyKey, AI_DAILY_REQUEST_CAP, AI_DAY_MS, nowMs, dailyQuotaStore);
    if (!dailyCheck.allowed) throw new AiGuardError(`Daily limit of ${AI_DAILY_REQUEST_CAP} AI requests reached. Please try again later.`, 429, dailyCheck.retryAfterSeconds);
  }

  const newQuotaKeys = (quotaStore.has(uidKey) ? 0 : 1) + (ipKey && !quotaStore.has(ipKey) ? 1 : 0);
  ensureCapacity(quotaStore, AI_QUOTA_STORE_MAX_KEYS, nowMs, newQuotaKeys);
  if (!current) ensureCapacity(concurrencyStore, AI_CONCURRENCY_STORE_MAX_KEYS, nowMs);
  commitBucket(uidKey, config.windowMs, nowMs);
  if (ipKey) commitBucket(ipKey, config.windowMs, nowMs);
  if (dailyKey) commitBucket(dailyKey, AI_DAY_MS, nowMs, dailyQuotaStore);

  const leaseId = nextLeaseId++;
  if (current) {
    current.leaseIds.add(leaseId);
    current.expiresAt = nowMs + CONCURRENCY_TTL_MS;
  } else {
    ensureCapacity(concurrencyStore, AI_CONCURRENCY_STORE_MAX_KEYS, nowMs);
    concurrencyStore.set(concKey, { leaseIds: new Set([leaseId]), expiresAt: nowMs + CONCURRENCY_TTL_MS });
  }

  let released = false;
  let deferred = false;
  const doRelease = () => {
    if (released) return; released = true;
    // Remove only this lease's identity: a stale release after TTL expiry
    // and re-acquisition must not free a newer lease's slot.
    const active = concurrencyStore.get(concKey);
    if (!active) return;
    active.leaseIds.delete(leaseId);
    if (active.leaseIds.size === 0) concurrencyStore.delete(concKey);
  };
  return {
    release: () => { if (!deferred) doRelease(); },
    deferUntilSettled: (work, graceMs = 60_000) => {
      if (released || deferred) return;
      deferred = true;
      // A bogus grace (NaN/negative/oversized) must not free the slot
      // early: fall back to the bounded default grace. Non-thenable
      // work likewise keeps the slot until that grace expires.
      const boundedGrace = isBoundedInteger(graceMs, 0, 600_000) ? graceMs : 60_000;
      const graceTimer = setTimeout(doRelease, boundedGrace);
      graceTimer.unref?.();
      const settle = () => { clearTimeout(graceTimer); doRelease(); };
      if (
        work !== null &&
        (typeof work === 'object' || typeof work === 'function') &&
        typeof (work as Promise<unknown>).then === 'function'
      ) {
        work.then(settle, settle);
      }
    },
  };
}

/**
 * Shared-store quota lease acquisition (BUG-002 boundary).
 *
 * The synchronous acquireAiQuotaLease above keeps per-instance state and
 * remains the current route path while external AI is OFF and production
 * AI startup is refused (lib/env.ts). This async variant delegates to the
 * shared quota/concurrency lease store: development/test use the bounded
 * in-memory implementation, production fails closed with 503 until a
 * durable shared adapter is injected. Routes migrate to this variant when
 * that adapter lands; the returned handle satisfies the same QuotaLease
 * contract, so runAiWorkWithTimeout abort/defer semantics are unchanged.
 *
 * Daily cap: unless exemptFromDailyCap (scoped exemption, see
 * RouteQuotaConfig), the same per-user AI daily cap as the synchronous
 * path is enforced through the store under AI_DAILY_QUOTA_ROUTE_KEY —
 * the durable path previously had no daily cap at all (audit P1,
 * 2026-12-27). The route lease is acquired first so a daily-cap
 * rejection leaks at most a short per-route window count, never a
 * 24-hour daily count; its concurrency slot is released on rejection.
 */
export async function acquireAiQuotaLeaseShared(
  caller: { uid: string; ip: string },
  config: Pick<RouteQuotaConfig, 'routeKey' | 'maxRequestsPerWindow' | 'windowMs' | 'maxConcurrentPerUser' | 'exemptFromDailyCap'>,
  options: { nowMs?: number; signal?: AbortSignal; store?: SharedQuotaStore } = {}
): Promise<QuotaLease> {
  assertQuotaDeclaration(caller, config);
  if (!isRecord(options)) malformedDeclaration('AI shared quota options');
  if (
    options.nowMs !== undefined &&
    (typeof options.nowMs !== 'number' || !Number.isFinite(options.nowMs) || options.nowMs < 0)
  ) {
    malformedDeclaration('AI shared quota clock');
  }
  // An explicitly supplied store must declare itself honestly: explicit
  // null is refused (never replaced by a minted fallback), bogus
  // kind/durable declarations are refused, and an in-memory store
  // injected directly cannot bypass the production durable-store gate
  // that resolveSharedQuotaStore enforces.
  let store: SharedQuotaStore;
  if (options.store !== undefined) {
    const supplied: unknown = options.store;
    if (
      !isRecord(supplied) ||
      (supplied.kind !== 'durable' && supplied.kind !== 'in-memory') ||
      typeof supplied.durable !== 'boolean' ||
      (supplied.kind === 'durable') !== supplied.durable ||
      typeof supplied.acquire !== 'function' ||
      typeof supplied.release !== 'function'
    ) {
      malformedDeclaration('AI shared quota store');
    }
    if (process.env.NODE_ENV === 'production' && !supplied.durable) {
      throw new AiGuardError(
        'In-memory shared quota store is development/test only; production requires a durable store.',
        503
      );
    }
    store = supplied as unknown as SharedQuotaStore;
  } else {
    store = resolveSharedQuotaStore();
  }
  const handle = await store.acquire({
    routeKey: config.routeKey,
    uid: caller.uid,
    ip: caller.ip,
    maxRequestsPerWindow: config.maxRequestsPerWindow,
    windowMs: config.windowMs,
    maxConcurrentPerUser: config.maxConcurrentPerUser,
    nowMs: options.nowMs,
    signal: options.signal,
  });
  if (
    !isRecord(handle) ||
    typeof handle.release !== 'function' ||
    typeof handle.deferUntilSettled !== 'function'
  ) {
    malformedDeclaration('AI shared quota lease handle');
  }
  let dailyHandle: Awaited<ReturnType<SharedQuotaStore['acquire']>> | null = null;
  if (!config.exemptFromDailyCap) {
    try {
      dailyHandle = await store.acquire({
        routeKey: AI_DAILY_QUOTA_ROUTE_KEY,
        uid: caller.uid,
        // Per-user cap only: no IP bucket (matches the synchronous path).
        ip: 'unknown',
        maxRequestsPerWindow: AI_DAILY_REQUEST_CAP,
        windowMs: AI_DAY_MS,
        // The window count is the cap; concurrency must never block here.
        maxConcurrentPerUser: 10_000,
        nowMs: options.nowMs,
        signal: options.signal,
      });
    } catch (error) {
      void handle.release().catch(() => {});
      throw error;
    }
    if (
      !isRecord(dailyHandle) ||
      typeof dailyHandle.release !== 'function' ||
      typeof dailyHandle.deferUntilSettled !== 'function'
    ) {
      void handle.release().catch(() => {});
      malformedDeclaration('AI shared quota lease handle');
    }
  }
  const handles = dailyHandle ? [handle, dailyHandle] : [handle];
  return {
    // Fire-and-forget with the failure swallowed: release is idempotent
    // and identity-scoped, and the lease TTL bounds any lost release.
    release: () => { for (const h of handles) void h.release().catch(() => {}); },
    deferUntilSettled: (work, graceMs) => {
      for (const h of handles) h.deferUntilSettled(work, graceMs);
    },
  };
}

export function resetAiQuotaStoresForTests(): void { quotaStore.clear(); dailyQuotaStore.clear(); concurrencyStore.clear(); }
export function aiQuotaStoreSizesForTests(): { quota: number; concurrency: number } {
  return { quota: quotaStore.size, concurrency: concurrencyStore.size };
}

export interface AiWorkOptions {
  lease?: QuotaLease | null;
  timeoutMs: number;
  label: string;
  /** Client disconnect signal (req.signal); aborts provider work. */
  clientSignal?: AbortSignal;
  /** Max time the lease stays held after abort if work never settles. */
  leaseGraceMs?: number;
  /** Credit reservation settled by outcome: commit success, release failure/timeout/abort. */
  usage?: AiUsageHandle | null;
}

/**
 * Run provider work bounded by a timeout and client disconnect.
 *
 * Unlike a bare Promise.race, the work receives an AbortSignal (pass it to
 * the provider SDK, e.g. config.abortSignal) that fires on timeout or client
 * disconnect, and the quota lease is held until the work actually settles
 * (bounded by leaseGraceMs) instead of being freed by the caller's finally
 * while background work continues. The caller still gets a prompt 504/499.
 * Note: abort is client-side; a provider may still bill work it already
 * started. This bounds in-process concurrency, not provider-side spend, and
 * remains per-instance until a shared store exists.
 */
export async function runAiWorkWithTimeout<T>(
  options: AiWorkOptions,
  work: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  // Malformed declarations are refused before provider work starts:
  // a bogus timeout/signal/lease/usage would otherwise start the work
  // and then throw (or free the lease / skip credit settlement) while
  // it is still running.
  if (!isRecord(options)) malformedDeclaration('AI work options');
  if (typeof work !== 'function') malformedDeclaration('AI work');
  const { lease, timeoutMs, label, clientSignal, leaseGraceMs, usage } = options;
  if (!isBoundedInteger(timeoutMs, 1, 600_000)) malformedDeclaration('AI work timeout');
  if (typeof label !== 'string' || !label) malformedDeclaration('AI work label');
  if (
    leaseGraceMs !== undefined &&
    !isBoundedInteger(leaseGraceMs, 0, 600_000)
  ) {
    malformedDeclaration('AI work lease grace');
  }
  if (
    clientSignal !== undefined &&
    (!isRecord(clientSignal) ||
      typeof clientSignal.aborted !== 'boolean' ||
      typeof clientSignal.addEventListener !== 'function' ||
      typeof clientSignal.removeEventListener !== 'function')
  ) {
    malformedDeclaration('AI work client signal');
  }
  if (
    lease !== undefined &&
    lease !== null &&
    (!isRecord(lease) ||
      typeof lease.release !== 'function' ||
      typeof lease.deferUntilSettled !== 'function')
  ) {
    malformedDeclaration('AI work lease');
  }
  if (
    usage !== undefined &&
    usage !== null &&
    (!isRecord(usage) ||
      typeof usage.commit !== 'function' ||
      typeof usage.release !== 'function')
  ) {
    malformedDeclaration('AI work usage reservation');
  }
  if (clientSignal?.aborted) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    throw new AiGuardError('Client disconnected before the AI request started.', 499);
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onClientAbort: (() => void) | undefined;
  const boundPromise = new Promise<never>((_, reject) => {
    // Reject before aborting: abort synchronously triggers the work's own
    // rejection, which must not win the race over the 504/499.
    timer = setTimeout(() => {
      reject(
        new AiGuardError(
          `${label} exceeded the server time budget (${Math.round(timeoutMs / 1000)}s). Please narrow your request and retry.`,
          504
        )
      );
      controller.abort();
    }, timeoutMs);
    if (clientSignal) {
      onClientAbort = () => {
        reject(new AiGuardError('Client disconnected; AI request cancelled.', 499));
        controller.abort();
      };
      clientSignal.addEventListener('abort', onClientAbort, { once: true });
    }
  });
  let workPromise: Promise<T>;
  try {
    workPromise = Promise.resolve(work(controller.signal));
  } catch (error) {
    workPromise = Promise.reject(error);
  }
  lease?.deferUntilSettled(workPromise, leaseGraceMs);
  try {
    const value = await Promise.race([workPromise, boundPromise]);
    await usage?.commit();
    return value;
  } catch (error) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (clientSignal && onClientAbort) clientSignal.removeEventListener('abort', onClientAbort);
  }
}

/**
 * @deprecated Bare Promise.race: does not abort or bound the underlying work
 * and frees the caller's lease while it continues. Use runAiWorkWithTimeout.
 */
export async function withRequestTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  if (!isBoundedInteger(timeoutMs, 1, 600_000)) malformedDeclaration('AI work timeout');
  if (typeof label !== 'string' || !label) malformedDeclaration('AI work label');
  if (
    work === null ||
    (typeof work !== 'object' && typeof work !== 'function') ||
    typeof (work as Promise<T>).then !== 'function'
  ) {
    malformedDeclaration('AI work');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new AiGuardError(
          `${label} exceeded the server time budget (${Math.round(timeoutMs / 1000)}s). Please narrow your request and retry.`,
          504
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let ephemeralResearchSecret: Buffer | null = null;
let ephemeralResearchSecretWarned = false;

/**
 * Research poll-token signing secret (SECURITY-AUDIT F10).
 * Production fails closed: a configured RESEARCH_TOKEN_SECRET of at least
 * 32 characters is mandatory and there is NO ephemeral fallback, whether or
 * not external AI is currently enabled — a token must never be signed with
 * a per-process secret that silently invalidates on restart or differs
 * across instances. The ephemeral fallback is development/test only, is
 * announced once on the console, and a too-short configured secret is
 * ignored there rather than used as a weak signing key.
 */
function getResearchSigningSecret(): Buffer {
  const envSecret = process.env.RESEARCH_TOKEN_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!envSecret || envSecret.length < 32) {
      throw new AiGuardError(
        'Research polling is unavailable: server signing secret is not configured.',
        503
      );
    }
    return Buffer.from(envSecret, 'utf8');
  }
  if (envSecret && envSecret.length >= 32) {
    return Buffer.from(envSecret, 'utf8');
  }
  if (!ephemeralResearchSecret) {
    ephemeralResearchSecret = crypto.randomBytes(32);
  }
  if (!ephemeralResearchSecretWarned) {
    ephemeralResearchSecretWarned = true;
    console.warn(
      '[CLPA env] RESEARCH_TOKEN_SECRET absent or under 32 characters; using an ephemeral ' +
        'development-only research signing secret. Tokens will not survive a restart. ' +
        'Production refuses to sign without a >=32 character secret.'
    );
  }
  return ephemeralResearchSecret;
}

interface ResearchPollPayload {
  uid: string;
  interactionId: string;
  exp: number;
}

export function createResearchPollToken(
  uid: string,
  interactionId: string,
  ttlSeconds = 3600,
  nowSeconds = Math.floor(Date.now() / 1000)
): string {
  // A NaN ttl/clock would mint a token whose expiry never compares
  // true; bogus identity declarations are refused before signing.
  if (typeof uid !== 'string' || !uid || uid.length > 128) {
    malformedDeclaration('Research poll token uid');
  }
  if (
    typeof interactionId !== 'string' ||
    interactionId.length === 0 ||
    interactionId.length > 200 ||
    !/^[a-zA-Z0-9_\-:.]+$/.test(interactionId)
  ) {
    malformedDeclaration('Research poll token interaction');
  }
  if (!isBoundedInteger(ttlSeconds, 1, 86_400)) {
    malformedDeclaration('Research poll token ttl');
  }
  if (!isBoundedInteger(nowSeconds, 0, Number.MAX_SAFE_INTEGER)) {
    malformedDeclaration('Research poll token clock');
  }
  const payload: ResearchPollPayload = {
    uid,
    interactionId,
    exp: nowSeconds + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getResearchSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyResearchPollToken(
  token: string,
  expectedUid: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): { interactionId: string; uid: string } {
  // A NaN clock would make the expiry comparison false and revive an
  // expired token; non-string declarations fail closed.
  // A legitimate token (uid <= 128, interactionId <= 200, exp, HMAC) is
  // under ~600 chars; bound caller input before HMAC/decode work, as the
  // JWT verifier above caps its token at 16,384.
  if (typeof token !== 'string' || !token || token.length > 2048) {
    throw new AiGuardError('Invalid or missing research polling token.', 400);
  }
  if (typeof expectedUid !== 'string' || !expectedUid) {
    throw new AiGuardError('This research task belongs to a different account.', 403);
  }
  if (!isBoundedInteger(nowSeconds, 0, Number.MAX_SAFE_INTEGER)) {
    throw new AiGuardError('Research polling session has expired. Please start a new research query.', 401);
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new AiGuardError('Invalid or missing research polling token.', 400);
  }

  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getResearchSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new AiGuardError('Research polling token signature is invalid.', 403);
  }

  let parsed: ResearchPollPayload;
  try {
    parsed = decodeBase64UrlJson<ResearchPollPayload>(encodedPayload);
  } catch {
    throw new AiGuardError('Malformed research polling token payload.', 400);
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.uid !== 'string' ||
    typeof parsed.interactionId !== 'string' ||
    !Number.isInteger(parsed.exp)
  ) {
    throw new AiGuardError('Incomplete research polling token payload.', 400);
  }

  if (parsed.exp <= nowSeconds) {
    throw new AiGuardError('Research polling session has expired. Please start a new research query.', 401);
  }

  if (parsed.uid !== expectedUid) {
    throw new AiGuardError('This research task belongs to a different account.', 403);
  }

  if (
    parsed.interactionId.length === 0 ||
    parsed.interactionId.length > 200 ||
    !/^[a-zA-Z0-9_\-:.]+$/.test(parsed.interactionId)
  ) {
    throw new AiGuardError('Invalid interaction identifier inside research token.', 400);
  }

  return { interactionId: parsed.interactionId, uid: parsed.uid };
}

export async function readBoundedRequestBytes(
  req: Request,
  maxBytes: number
): Promise<Uint8Array> {
  // A NaN/string/Infinity bound would silently unbound the read,
  // because every size comparison against it is false or coerced.
  if (!isBoundedInteger(maxBytes, 1, 64 * 1024 * 1024)) {
    malformedDeclaration('Request size bound');
  }
  if (!isRecord(req) || !isRecord(req.headers) || typeof req.headers.get !== 'function') {
    malformedDeclaration('Request');
  }
  let contentLengthHeader: string | null;
  try {
    const value: unknown = req.headers.get('content-length');
    contentLengthHeader = typeof value === 'string' ? value : null;
  } catch {
    malformedDeclaration('Request');
  }
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new AiGuardError(
        `Request payload exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        413
      );
    }
  }

  if (!req.body) {
    return new Uint8Array(0);
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore stream cancel errors
        }
        throw new AiGuardError(
          `Request payload exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
          413
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export function guardErrorToResponse(error: unknown): NextResponse | null {
  if (
    error instanceof SessionRevokedError ||
    error instanceof SessionRevocationUnavailableError
  ) {
    return jsonNoStore(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof DurableStoreUnavailableError) {
    return jsonNoStore(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof AiUsageReplayError) {
    return jsonNoStore({ error: error.message, code: error.code }, { status: error.status });
  }
  if (
    error instanceof SharedQuotaStoreUnavailableError ||
    error instanceof SharedQuotaLimitError ||
    error instanceof SharedQuotaRequestError
  ) {
    const headers: Record<string, string> = {};
    if (
      error instanceof SharedQuotaLimitError &&
      isBoundedInteger(error.retryAfterSeconds, 1, 86_400)
    ) {
      headers['Retry-After'] = String(error.retryAfterSeconds);
    }
    return jsonNoStore(
      { error: error.message, code: error.code },
      { status: error.status, headers }
    );
  }
  if (error instanceof EntitlementError) {
    return jsonNoStore(
      {
        error: error.message,
        code: error.code,
        feature: error.feature,
        ...(error.upgradePlanId ? { upgradePlanId: error.upgradePlanId } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof AiGuardError) {
    const headers: Record<string, string> = {};
    if (isBoundedInteger(error.retryAfterSeconds, 1, 86_400)) {
      headers['Retry-After'] = String(error.retryAfterSeconds);
    }
    return jsonNoStore({ error: error.message }, { status: error.status, headers });
  }
  return null;
}

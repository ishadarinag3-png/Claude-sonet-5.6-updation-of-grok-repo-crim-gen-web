import type { OwnerIdentityCaller, RevocationChecker } from './owner-identity.server';

/**
 * Session/token revocation + auth-time freshness (server-only).
 *
 * Model (Firebase `tokensValidAfterTime` semantics, no live Firebase call):
 * each uid may have a `revokedBeforeSeconds` watermark. A token is revoked
 * when its `auth_time` OR its `iat` is before the watermark — checking
 * `auth_time` matters because a silently refreshed ID token gets a fresh
 * `iat` while keeping the original `auth_time`, so an iat-only check would
 * let a revoked refresh session straight back in. Clock skew tolerates
 * small issuer/verifier clock differences for future-dated tokens; it
 * NEVER excuses revocation or staleness.
 *
 * Freshness: owner auth must be recent (default 15 min), delegated-admin
 * less strict (default 60 min), ordinary users have no auth-age cap by
 * default (revocation + token expiry still apply). Every malformed input —
 * missing/non-integer iat or auth_time, auth_time after iat, malformed
 * watermark, store error — fails closed with a stable reason code that
 * never echoes token or configured values.
 *
 * Store boundary: a durable adapter (Firestore/Admin-SDK backed, injected
 * by the owner-approved server process) must set `durable: true` and apply
 * the monotonic watermark atomically. The in-memory store is dev/test only
 * and is refused in production when revocation is required. Nothing here
 * enables payments or external AI, and no rules are deployed by this code.
 */

export type SessionRole = 'user' | 'delegated-admin' | 'owner';

export interface SessionCaller {
  uid: string;
  /** Token `iat`, epoch seconds. */
  issuedAtSeconds?: number;
  /** Token `auth_time`, epoch seconds. */
  authTimeSeconds?: number;
}

export interface SessionRevocationStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent backend. */
  readonly durable: boolean;
  /** Watermark for the uid, or null when no revocation is recorded. */
  getRevokedBeforeSeconds(uid: string): Promise<number | null>;
  /**
   * Record that sessions authenticated/issued before `revokedBeforeSeconds`
   * are revoked. Monotonic: the effective watermark never moves backwards.
   * Returns the effective watermark.
   */
  revokeSessionsIssuedBefore(uid: string, revokedBeforeSeconds: number): Promise<number>;
}

export class SessionRevokedError extends Error {
  readonly status = 401;
  readonly code = 'SESSION_REVOKED';
  readonly reasons: string[];

  constructor(reasons: string[]) {
    super('Your session is no longer valid. Please sign in again.');
    this.name = 'SessionRevokedError';
    this.reasons = reasons;
  }
}

export class SessionRevocationUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'SESSION_REVOCATION_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'SessionRevocationUnavailableError';
  }
}

export const SESSION_DEFAULT_CLOCK_SKEW_SECONDS = 60;
export const SESSION_MAX_CLOCK_SKEW_SECONDS = 300;
export const SESSION_DEFAULT_MAX_AUTH_AGE_SECONDS: Record<SessionRole, number | undefined> = {
  owner: 900,
  'delegated-admin': 3600,
  user: undefined,
};

const UID_MAX_LENGTH = 128;

function isEpochSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export interface SessionFreshnessPolicy {
  role: SessionRole;
  nowSeconds?: number;
  clockSkewSeconds?: number;
  /** Overrides the per-role default; undefined uses the role default. */
  maxAuthAgeSeconds?: number;
}

export interface SessionFreshnessResult {
  ok: boolean;
  reasons: string[];
  role: SessionRole;
  maxAuthAgeSeconds: number | undefined;
}

/**
 * Pure freshness/revocation evaluation. `revokedBeforeSeconds` is the
 * store watermark (null = none recorded); a malformed watermark value
 * fails closed rather than being ignored.
 */
export function evaluateSessionFreshness(
  caller: SessionCaller,
  revokedBeforeSeconds: number | null,
  policy: SessionFreshnessPolicy
): SessionFreshnessResult {
  const now = policy.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = policy.clockSkewSeconds ?? SESSION_DEFAULT_CLOCK_SKEW_SECONDS;
  const maxAuthAge =
    policy.maxAuthAgeSeconds ?? SESSION_DEFAULT_MAX_AUTH_AGE_SECONDS[policy.role];
  const reasons: string[] = [];

  if (!Number.isInteger(skew) || skew < 0 || skew > SESSION_MAX_CLOCK_SKEW_SECONDS) {
    reasons.push('invalid-clock-skew-policy');
  }
  if (
    policy.maxAuthAgeSeconds !== undefined &&
    (!Number.isInteger(policy.maxAuthAgeSeconds) || policy.maxAuthAgeSeconds <= 0)
  ) {
    reasons.push('invalid-max-auth-age-policy');
  }
  if (!caller.uid || caller.uid.length > UID_MAX_LENGTH) reasons.push('uid-invalid');

  const iat = caller.issuedAtSeconds;
  const authTime = caller.authTimeSeconds;
  if (!isEpochSeconds(iat)) reasons.push('iat-missing-or-invalid');
  if (!isEpochSeconds(authTime)) reasons.push('auth-time-missing-or-invalid');

  if (isEpochSeconds(iat) && iat > now + Math.max(0, skew)) reasons.push('iat-in-future');
  if (isEpochSeconds(authTime) && authTime > now + Math.max(0, skew)) {
    reasons.push('auth-time-in-future');
  }
  if (isEpochSeconds(iat) && isEpochSeconds(authTime) && authTime > iat + Math.max(0, skew)) {
    // Authentication cannot complete after the token was issued.
    reasons.push('auth-time-after-issue');
  }

  if (revokedBeforeSeconds !== null) {
    if (!isEpochSeconds(revokedBeforeSeconds) || revokedBeforeSeconds > now + Math.max(0, skew)) {
      reasons.push('revocation-record-invalid');
    } else if (
      (isEpochSeconds(authTime) && authTime < revokedBeforeSeconds) ||
      (isEpochSeconds(iat) && iat < revokedBeforeSeconds)
    ) {
      reasons.push('session-revoked');
    }
  }

  if (
    maxAuthAge !== undefined &&
    Number.isInteger(maxAuthAge) &&
    maxAuthAge > 0 &&
    isEpochSeconds(authTime) &&
    now - authTime > maxAuthAge
  ) {
    reasons.push('auth-stale');
  }

  return { ok: reasons.length === 0, reasons, role: policy.role, maxAuthAgeSeconds: maxAuthAge };
}

export const IN_MEMORY_REVOCATION_MAX_ENTRIES = 10_000;

/**
 * Development/test store. Per-instance, lost on restart, refused in
 * production when revocation is required. Capacity exhaustion fails
 * closed: evicting a watermark would silently un-revoke sessions.
 */
export class InMemorySessionRevocationStore implements SessionRevocationStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;

  private readonly watermarks = new Map<string, number>();
  private readonly maxEntries: number;

  constructor(options: { maxEntries?: number } = {}) {
    this.maxEntries = options.maxEntries ?? IN_MEMORY_REVOCATION_MAX_ENTRIES;
  }

  private assertUid(uid: string): void {
    if (!uid || uid.length > UID_MAX_LENGTH) {
      throw new SessionRevocationUnavailableError('A bounded uid is required.');
    }
  }

  async getRevokedBeforeSeconds(uid: string): Promise<number | null> {
    this.assertUid(uid);
    return this.watermarks.get(uid) ?? null;
  }

  async revokeSessionsIssuedBefore(uid: string, revokedBeforeSeconds: number): Promise<number> {
    this.assertUid(uid);
    if (!isEpochSeconds(revokedBeforeSeconds)) {
      throw new SessionRevocationUnavailableError('A valid revocation timestamp is required.');
    }
    const existing = this.watermarks.get(uid);
    if (existing === undefined && this.watermarks.size >= this.maxEntries) {
      throw new SessionRevocationUnavailableError(
        'In-memory session revocation store capacity reached; refusing new entry.'
      );
    }
    const effective = Math.max(existing ?? 0, revokedBeforeSeconds);
    this.watermarks.set(uid, effective);
    return effective;
  }

  /** Revoke every existing session for the uid, including this second's. */
  async revokeAllSessions(uid: string, nowSeconds: number): Promise<number> {
    if (!isEpochSeconds(nowSeconds)) {
      throw new SessionRevocationUnavailableError('A valid revocation timestamp is required.');
    }
    // Watermark is exclusive (== passes), so now+1 also kills tokens
    // authenticated/issued in the current second.
    return this.revokeSessionsIssuedBefore(uid, nowSeconds + 1);
  }
}

let registeredStore: SessionRevocationStore | undefined;

/** Registry for the future durable adapter; unset = not wired. */
export function registerSessionRevocationStore(
  store: SessionRevocationStore | undefined
): void {
  registeredStore = store;
}

export function getSessionRevocationStore(): SessionRevocationStore | undefined {
  return registeredStore;
}

export function resetSessionRevocationStoreForTests(): void {
  registeredStore = undefined;
}

export interface SessionPolicyFromEnv {
  required: boolean;
  clockSkewSeconds: number | undefined;
  maxAuthAgeSecondsByRole: Record<SessionRole, number | undefined>;
}

function boundedInt(raw: string | undefined, min: number, max: number): number | undefined {
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

export function sessionPolicyFromEnv(
  env: Record<string, string | undefined>
): SessionPolicyFromEnv {
  return {
    required:
      env.CLPA_REQUIRE_SESSION_REVOCATION === 'true' ||
      env.CLPA_REQUIRE_SESSION_REVOCATION === '1',
    clockSkewSeconds: boundedInt(
      env.CLPA_SESSION_CLOCK_SKEW_SECONDS,
      0,
      SESSION_MAX_CLOCK_SKEW_SECONDS
    ),
    maxAuthAgeSecondsByRole: {
      owner: boundedInt(env.CLPA_OWNER_MAX_AUTH_AGE_SECONDS, 60, 86_400),
      'delegated-admin': boundedInt(env.CLPA_DELEGATED_ADMIN_MAX_AUTH_AGE_SECONDS, 60, 86_400),
      user: boundedInt(env.CLPA_USER_MAX_AUTH_AGE_SECONDS, 60, 604_800),
    },
  };
}

export interface CheckSessionRevocationOptions extends SessionFreshnessPolicy {
  /** Explicit store; defaults to the registered store. */
  store?: SessionRevocationStore;
  /** When true, a missing/non-durable (production) store fails closed. */
  required?: boolean;
  production?: boolean;
}

export interface SessionRevocationCheckResult extends SessionFreshnessResult {
  /** False only in the explicit preview default (not required, no store). */
  checked: boolean;
}

/**
 * Check a caller against the revocation store. Throws
 * SessionRevokedError (401) for revoked/stale/malformed sessions and
 * SessionRevocationUnavailableError (503) when a required check cannot
 * be performed. With no store and `required` unset this is the documented
 * preview default: unchecked pass, so existing preview routes keep
 * working until the owner wires a durable adapter and sets
 * CLPA_REQUIRE_SESSION_REVOCATION=true.
 */
export async function checkSessionRevocation(
  caller: SessionCaller,
  options: CheckSessionRevocationOptions
): Promise<SessionRevocationCheckResult> {
  const store = options.store ?? registeredStore;
  if (!store) {
    if (options.required) {
      throw new SessionRevocationUnavailableError(
        'Session revocation check is required but no revocation store is configured; failing closed.'
      );
    }
    return {
      ok: true,
      reasons: [],
      role: options.role,
      maxAuthAgeSeconds:
        options.maxAuthAgeSeconds ?? SESSION_DEFAULT_MAX_AUTH_AGE_SECONDS[options.role],
      checked: false,
    };
  }
  if (options.required && options.production && !store.durable) {
    throw new SessionRevocationUnavailableError(
      'Session revocation check is required in production but the configured store is not durable; failing closed.'
    );
  }

  let watermark: number | null;
  try {
    watermark = await store.getRevokedBeforeSeconds(caller.uid);
  } catch {
    throw new SessionRevocationUnavailableError(
      'Session revocation store unavailable; failing closed.'
    );
  }
  const result = evaluateSessionFreshness(caller, watermark, options);
  if (!result.ok) throw new SessionRevokedError(result.reasons);
  return { ...result, checked: true };
}

/**
 * Adapter for the owner-identity RevocationChecker hook: any freshness or
 * revocation failure reports `revoked: true`, so the owner gate denies.
 */
export function makeOwnerRevocationChecker(
  store: SessionRevocationStore,
  options: { nowSeconds?: number; clockSkewSeconds?: number; maxAuthAgeSeconds?: number } = {}
): RevocationChecker {
  return async (caller: OwnerIdentityCaller) => {
    const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    try {
      await checkSessionRevocation(caller, {
        store,
        role: 'owner',
        nowSeconds,
        clockSkewSeconds: options.clockSkewSeconds,
        maxAuthAgeSeconds: options.maxAuthAgeSeconds,
        required: true,
      });
      return { revoked: false, checkedAtSeconds: nowSeconds };
    } catch {
      return { revoked: true, checkedAtSeconds: nowSeconds };
    }
  };
}

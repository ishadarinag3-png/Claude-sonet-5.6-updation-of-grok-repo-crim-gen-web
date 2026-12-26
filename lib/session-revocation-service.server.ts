import type { OwnerIdentityCaller, RevocationChecker } from './owner-identity.server';
import {
  SESSION_DEFAULT_MAX_AUTH_AGE_SECONDS,
  SESSION_MAX_CLOCK_SKEW_SECONDS,
  SessionRevocationUnavailableError,
  SessionRevokedError,
  evaluateSessionFreshness,
  type SessionCaller,
  type SessionRevocationStore,
  type SessionRole,
} from './session-revocation.server';
import {
  CasSessionRevocationStore,
  sessionRevocationUidHash,
  type CasSessionRevocationStoreOptions,
  type SessionRevocationCasBackend,
} from './session-revocation-persistence.server';

/**
 * Async session-revocation service (interface grade, fail-closed):
 * composes the freshness/revocation evaluation
 * (lib/session-revocation.server.ts) with its CAS persistence
 * (lib/session-revocation-persistence.server.ts) behind an injected
 * backend/store, following lib/audit-log-service.server.ts.
 *
 * Injection is required: there is no live Firebase call, credential,
 * environment lookup, registry access or preview fallback here. The
 * existing preview default in checkSessionRevocation (no store, not
 * required = unchecked pass) is deliberately NOT reproduced — every
 * check through this service is a real, required check, so a caller
 * that adopts the service can never silently allow a session because
 * wiring was forgotten. A future owner-approved durable adapter
 * plugs in as a SessionRevocationCasBackend (or pre-built
 * SessionRevocationStore) declaring kind 'durable'. Production
 * refuses a non-durable store outright (either path), and callers
 * that must not run on volatile state in any environment pass
 * `requireDurable: true`, matching the privacy-disposition / Gate 0
 * register / owner-decisions boundaries. There is deliberately no
 * default, live or fallback store, and no in-memory store is minted.
 *
 * Fail closed throughout: backend unavailable, corrupt/mismatched
 * stored records, malformed watermarks from an injected store,
 * persistent CAS contention and invalid policy all throw
 * SessionRevocationUnavailableError (503); revoked/stale/malformed
 * sessions throw SessionRevokedError (401). Nothing here returns an
 * "allowed" result for a check that did not actually run.
 *
 * Monotonicity is defended in depth. The CAS store already applies
 * watermarks monotonically (global + per-uid max on read, bounded
 * CAS retry); this service additionally (a) refuses far-future
 * watermarks for every store kind, so a millisecond timestamp passed
 * as seconds cannot brick an account, (b) confirms every revoke by
 * re-reading the effective watermark, so a store that claims success
 * without writing fails closed, and (c) remembers the highest
 * watermark observed per uid (keyed by SHA-256(uid), bounded) and
 * the global floor for this instance, refusing any later regression
 * (rollback/tamper) instead of silently un-revoking sessions. The
 * in-instance floor is defence in depth only; cross-instance
 * monotonicity remains the durable backend's CAS contract.
 *
 * Global revocation needs a store that supports it (the CAS store);
 * a plain per-uid store is refused for global operations rather
 * than faking them. Outputs are frozen and carry no uid. There is
 * no delete/un-revoke/reset path and no route/registry wiring in
 * this slice: Gate 0 remains open, Level A remains 0,
 * payments/external AI remain OFF and rules remain undeployed.
 */

export const SESSION_REVOCATION_SERVICE_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  liveBackendWired: false,
  routeWired: false,
  deletionEnabled: false,
} as const);

const UID_MAX_LENGTH = 128;
const ROLES: ReadonlySet<string> = new Set(['user', 'delegated-admin', 'owner']);
const MAX_AUTH_AGE_CAP_SECONDS: Record<SessionRole, number> = {
  owner: 86_400,
  'delegated-admin': 86_400,
  user: 604_800,
};
/** Bound on per-instance monotonic-floor entries; exhaustion fails closed. */
export const SESSION_REVOCATION_SERVICE_MAX_FLOOR_ENTRIES = 10_000;

export interface SessionRevocationServiceOptions {
  /** Injected CAS backend (wrapped in CasSessionRevocationStore). */
  backend?: SessionRevocationCasBackend;
  /** Injected pre-built store. Mutually exclusive with `backend`. */
  store?: SessionRevocationStore;
  /** CAS tuning; only valid together with `backend`. */
  maxAttempts?: CasSessionRevocationStoreOptions['maxAttempts'];
  /** Fixed epoch seconds or clock for checks and watermark guards. */
  nowSeconds?: number | (() => number);
  /** Clock-skew tolerance for future-dated tokens, 0..300. Default 60. */
  clockSkewSeconds?: number;
  /** Per-role auth-age caps overriding the module defaults. */
  maxAuthAgeSecondsByRole?: Partial<Record<SessionRole, number>>;
  /** Refuse a non-durable backend/store even outside production. Default false (production always refuses). */
  requireDurable?: boolean;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
}

export interface SessionRevocationCheckOptions {
  role: SessionRole;
  nowSeconds?: number;
  clockSkewSeconds?: number;
  /** Overrides service/role default for this check. */
  maxAuthAgeSeconds?: number;
}

/** Only ever returned for a check that actually ran and passed. */
export interface SessionRevocationServiceCheckResult {
  ok: true;
  checked: true;
  role: SessionRole;
  maxAuthAgeSeconds: number | undefined;
}

export interface SessionRevocationWatermarkResult {
  /** Effective watermark (max of per-uid and global), or null if none. */
  revokedBeforeSeconds: number | null;
}

export interface SessionRevocationRevokeResult {
  scope: 'uid' | 'global';
  /** Effective stored watermark after the revoke, confirmed by re-read. */
  revokedBeforeSeconds: number;
}

/** Store shape with global-watermark support (CasSessionRevocationStore). */
interface GlobalCapableStore extends SessionRevocationStore {
  getGlobalRevokedBeforeSeconds(): Promise<number | null>;
  revokeAllUsersSessionsIssuedBefore(revokedBeforeSeconds: number): Promise<number>;
}

function unavailable(message: string): never {
  throw new SessionRevocationUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEpochSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export class SessionRevocationService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly store: SessionRevocationStore;
  private readonly nowSeconds: () => number;
  private readonly clockSkewSeconds: number | undefined;
  private readonly maxAuthAgeSecondsByRole: Partial<Record<SessionRole, number>>;
  /** Highest watermark observed per SHA-256(uid) in this instance. */
  private readonly uidFloors = new Map<string, number>();
  private globalFloor: number | null = null;

  constructor(options: SessionRevocationServiceOptions = {}) {
    if (options.backend && options.store) {
      unavailable('Ambiguous session revocation configuration: inject backend or store, not both.');
    }
    if (options.maxAttempts !== undefined && !options.backend) {
      unavailable('Session revocation CAS tuning without a backend is not a configuration; refusing it.');
    }
    if (
      options.clockSkewSeconds !== undefined &&
      (!Number.isSafeInteger(options.clockSkewSeconds) ||
        options.clockSkewSeconds < 0 ||
        options.clockSkewSeconds > SESSION_MAX_CLOCK_SKEW_SECONDS)
    ) {
      unavailable('Session revocation clock-skew policy is out of bounds; refusing configuration.');
    }
    const maxAuthAgeByRole = options.maxAuthAgeSecondsByRole ?? {};
    for (const [role, value] of Object.entries(maxAuthAgeByRole)) {
      if (
        !ROLES.has(role) ||
        !Number.isSafeInteger(value) ||
        (value as number) < 60 ||
        (value as number) > MAX_AUTH_AGE_CAP_SECONDS[role as SessionRole]
      ) {
        unavailable('Session revocation max-auth-age policy is out of bounds; refusing configuration.');
      }
    }
    const now = options.nowSeconds;
    if (typeof now === 'number' && !isEpochSeconds(now)) {
      unavailable('Session revocation clock is invalid; refusing configuration.');
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      unavailable(
        'Session revocation store unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      unavailable(
        'Session revocation store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    this.nowSeconds =
      typeof now === 'function' ? now : () => now ?? Math.floor(Date.now() / 1000);
    this.clockSkewSeconds = options.clockSkewSeconds;
    this.maxAuthAgeSecondsByRole = { ...maxAuthAgeByRole };

    if (options.backend) {
      const backend = options.backend;
      if (
        (backend.kind !== 'durable' && backend.kind !== 'in-memory') ||
        typeof backend.durable !== 'boolean' ||
        (backend.kind === 'durable') !== backend.durable
      ) {
        unavailable('Injected session revocation backend is malformed; failing closed.');
      }
      if (nodeEnv === 'production' && !backend.durable) {
        unavailable(
          'Durable session revocation store is not configured; revocation fails closed in production rather than falling back to in-memory state.',
        );
      }
      // Constructor refuses malformed/inconsistent backends, out-of-bounds
      // tuning and any non-durable backend in production. The resolved
      // NODE_ENV is passed through so an env object without NODE_ENV
      // cannot bypass its production check either.
      this.store = new CasSessionRevocationStore(backend, {
        maxAttempts: options.maxAttempts,
        nowSeconds: this.nowSeconds,
        env: { NODE_ENV: nodeEnv },
      });
    } else if (options.store) {
      const store = options.store;
      if (
        typeof store.getRevokedBeforeSeconds !== 'function' ||
        typeof store.revokeSessionsIssuedBefore !== 'function' ||
        (store.kind !== 'durable' && store.kind !== 'in-memory') ||
        typeof store.durable !== 'boolean' ||
        (store.kind === 'durable') !== store.durable
      ) {
        unavailable('Injected session revocation store is malformed; failing closed.');
      }
      if (nodeEnv === 'production' && !store.durable) {
        unavailable(
          'Durable session revocation store is not configured; revocation fails closed in production rather than falling back to in-memory state.',
        );
      }
      this.store = store;
    } else {
      unavailable(
        'A session revocation backend or store must be injected; no live or preview fallback exists. Failing closed.',
      );
    }
    if (options.requireDurable === true && !this.store.durable) {
      unavailable(
        'Durable session revocation store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    this.kind = this.store.kind;
    this.durable = this.store.durable;
  }

  /** Validated clock: a broken injected clock fails closed. */
  private now(override?: number): number {
    const value = override ?? this.nowSeconds();
    if (!isEpochSeconds(value)) {
      unavailable('Session revocation clock is invalid; failing closed.');
    }
    return value;
  }

  private assertUid(uid: string): void {
    if (!uid || typeof uid !== 'string' || uid.length > UID_MAX_LENGTH) {
      unavailable('A bounded uid is required.');
    }
  }

  private assertRevokedBefore(revokedBeforeSeconds: number): void {
    if (!isEpochSeconds(revokedBeforeSeconds)) {
      unavailable('A valid revocation timestamp is required.');
    }
    if (revokedBeforeSeconds > this.now() + SESSION_MAX_CLOCK_SKEW_SECONDS) {
      unavailable('Revocation timestamp is implausibly far in the future; refusing it.');
    }
  }

  /**
   * Validate a watermark coming back from the store. Anything other
   * than null or a plausible epoch second is corruption/unavailability,
   * never "no revocation".
   */
  private validateWatermark(value: unknown): number | null {
    if (value === null) return null;
    if (!isEpochSeconds(value) || value > this.now() + SESSION_MAX_CLOCK_SKEW_SECONDS) {
      unavailable('Stored session revocation watermark is invalid; failing closed.');
    }
    return value;
  }

  /** Record/verify the per-instance monotonic floor for a uid. */
  private observeUidWatermark(uid: string, watermark: number | null): void {
    if (watermark === null) {
      // A previously observed watermark disappearing is a regression.
      if (this.uidFloors.has(sessionRevocationUidHash(uid))) {
        unavailable('Session revocation watermark regressed; failing closed.');
      }
      return;
    }
    const key = sessionRevocationUidHash(uid);
    const floor = this.uidFloors.get(key);
    if (floor !== undefined && watermark < floor) {
      unavailable('Session revocation watermark regressed; failing closed.');
    }
    if (floor === undefined && this.uidFloors.size >= SESSION_REVOCATION_SERVICE_MAX_FLOOR_ENTRIES) {
      unavailable('Session revocation floor capacity reached; failing closed.');
    }
    this.uidFloors.set(key, Math.max(floor ?? 0, watermark));
  }

  private observeGlobalWatermark(watermark: number | null): void {
    if (watermark === null) {
      if (this.globalFloor !== null) {
        unavailable('Global session revocation watermark regressed; failing closed.');
      }
      return;
    }
    if (this.globalFloor !== null && watermark < this.globalFloor) {
      unavailable('Global session revocation watermark regressed; failing closed.');
    }
    this.globalFloor = Math.max(this.globalFloor ?? 0, watermark);
  }

  private async readWatermark(uid: string): Promise<number | null> {
    let raw: number | null;
    try {
      raw = await this.store.getRevokedBeforeSeconds(uid);
    } catch (error) {
      if (error instanceof SessionRevocationUnavailableError) throw error;
      unavailable('Session revocation store unavailable; failing closed.');
    }
    const watermark = this.validateWatermark(raw);
    this.observeUidWatermark(uid, watermark);
    return watermark;
  }

  private globalStore(): GlobalCapableStore {
    const store = this.store as Partial<GlobalCapableStore>;
    if (
      typeof store.getGlobalRevokedBeforeSeconds !== 'function' ||
      typeof store.revokeAllUsersSessionsIssuedBefore !== 'function'
    ) {
      unavailable(
        'Global session revocation requires a global-capable (CAS) store; refusing to fake it.',
      );
    }
    return store as GlobalCapableStore;
  }

  private async readGlobalWatermark(): Promise<number | null> {
    let raw: number | null;
    try {
      raw = await this.globalStore().getGlobalRevokedBeforeSeconds();
    } catch (error) {
      if (error instanceof SessionRevocationUnavailableError) throw error;
      unavailable('Session revocation store unavailable; failing closed.');
    }
    const watermark = this.validateWatermark(raw);
    this.observeGlobalWatermark(watermark);
    return watermark;
  }

  /** Effective watermark for the uid: max(per-uid, global) via the store. */
  async getWatermark(uid: string): Promise<Readonly<SessionRevocationWatermarkResult>> {
    this.assertUid(uid);
    const revokedBeforeSeconds = await this.readWatermark(uid);
    return Object.freeze({ revokedBeforeSeconds });
  }

  /**
   * Global watermark, or null when none is recorded. Refused (503) for
   * a store without global support rather than reporting "none", so a
   * global-incident check can never silently pass on a per-uid store.
   */
  async getGlobalWatermark(): Promise<Readonly<SessionRevocationWatermarkResult>> {
    const revokedBeforeSeconds = await this.readGlobalWatermark();
    return Object.freeze({ revokedBeforeSeconds });
  }

  /**
   * Required revocation + freshness check. Returns only on a real
   * pass; revoked/stale/malformed sessions throw SessionRevokedError
   * (401) and any inability to check throws
   * SessionRevocationUnavailableError (503).
   */
  async check(
    caller: SessionCaller,
    options: SessionRevocationCheckOptions,
  ): Promise<Readonly<SessionRevocationServiceCheckResult>> {
    if (!options || !ROLES.has(options.role)) {
      unavailable('A valid session role is required; failing closed.');
    }
    // Snapshot before any await so caller mutation mid-flight cannot
    // change what gets checked.
    const snapshot: SessionCaller = {
      uid: caller?.uid,
      issuedAtSeconds: caller?.issuedAtSeconds,
      authTimeSeconds: caller?.authTimeSeconds,
    };
    this.assertUid(snapshot.uid);
    const nowSeconds = this.now(options.nowSeconds);
    const watermark = await this.readWatermark(snapshot.uid);
    const maxAuthAgeSeconds =
      options.maxAuthAgeSeconds ??
      this.maxAuthAgeSecondsByRole[options.role] ??
      SESSION_DEFAULT_MAX_AUTH_AGE_SECONDS[options.role];
    const result = evaluateSessionFreshness(snapshot, watermark, {
      role: options.role,
      nowSeconds,
      clockSkewSeconds: options.clockSkewSeconds ?? this.clockSkewSeconds,
      maxAuthAgeSeconds,
    });
    if (!result.ok) throw new SessionRevokedError(result.reasons);
    return Object.freeze({
      ok: true as const,
      checked: true as const,
      role: options.role,
      maxAuthAgeSeconds: result.maxAuthAgeSeconds,
    });
  }

  /**
   * Revoke sessions for the uid authenticated/issued before the given
   * second. Monotonic; the result is confirmed by re-reading the
   * effective watermark, so an unconfirmed write fails closed.
   */
  async revokeSessionsIssuedBefore(
    uid: string,
    revokedBeforeSeconds: number,
  ): Promise<Readonly<SessionRevocationRevokeResult>> {
    this.assertUid(uid);
    this.assertRevokedBefore(revokedBeforeSeconds);
    let claimed: number;
    try {
      claimed = await this.store.revokeSessionsIssuedBefore(uid, revokedBeforeSeconds);
    } catch (error) {
      if (error instanceof SessionRevocationUnavailableError) throw error;
      unavailable('Session revocation store write failed; failing closed.');
    }
    if (!isEpochSeconds(claimed) || claimed < revokedBeforeSeconds) {
      unavailable('Session revocation store returned an invalid result; failing closed.');
    }
    const confirmed = await this.readWatermark(uid);
    if (confirmed === null || confirmed < revokedBeforeSeconds) {
      unavailable('Session revocation could not be confirmed in the store; failing closed.');
    }
    return Object.freeze({ scope: 'uid' as const, revokedBeforeSeconds: confirmed });
  }

  /** Revoke every existing session for the uid, including this second's. */
  async revokeAllSessions(
    uid: string,
    nowSeconds?: number,
  ): Promise<Readonly<SessionRevocationRevokeResult>> {
    // Watermark is exclusive (== passes), so now+1 also kills tokens
    // authenticated/issued in the current second.
    return this.revokeSessionsIssuedBefore(uid, this.now(nowSeconds) + 1);
  }

  /** Revoke every existing session for every uid (global watermark). */
  async revokeAllUsersSessionsIssuedBefore(
    revokedBeforeSeconds: number,
  ): Promise<Readonly<SessionRevocationRevokeResult>> {
    this.assertRevokedBefore(revokedBeforeSeconds);
    const store = this.globalStore();
    let claimed: number;
    try {
      claimed = await store.revokeAllUsersSessionsIssuedBefore(revokedBeforeSeconds);
    } catch (error) {
      if (error instanceof SessionRevocationUnavailableError) throw error;
      unavailable('Session revocation store write failed; failing closed.');
    }
    if (!isEpochSeconds(claimed) || claimed < revokedBeforeSeconds) {
      unavailable('Session revocation store returned an invalid result; failing closed.');
    }
    const confirmed = await this.readGlobalWatermark();
    if (confirmed === null || confirmed < revokedBeforeSeconds) {
      unavailable('Global session revocation could not be confirmed in the store; failing closed.');
    }
    return Object.freeze({ scope: 'global' as const, revokedBeforeSeconds: confirmed });
  }

  /** Global variant of revokeAllSessions: kills this second's tokens too. */
  async revokeAllUsersSessions(
    nowSeconds?: number,
  ): Promise<Readonly<SessionRevocationRevokeResult>> {
    return this.revokeAllUsersSessionsIssuedBefore(this.now(nowSeconds) + 1);
  }

  /**
   * Adapter for the owner-identity RevocationChecker hook: any
   * freshness, revocation or availability failure reports
   * `revoked: true`, so the owner gate denies.
   */
  makeOwnerRevocationChecker(
    options: { clockSkewSeconds?: number; maxAuthAgeSeconds?: number } = {},
  ): RevocationChecker {
    return async (caller: OwnerIdentityCaller) => {
      const checkedAtSeconds = this.nowSeconds();
      try {
        await this.check(caller, {
          role: 'owner',
          clockSkewSeconds: options.clockSkewSeconds,
          maxAuthAgeSeconds: options.maxAuthAgeSeconds,
        });
        return { revoked: false, checkedAtSeconds };
      } catch {
        return { revoked: true, checkedAtSeconds };
      }
    };
  }
}

export function createSessionRevocationService(
  options: SessionRevocationServiceOptions = {},
): SessionRevocationService {
  return new SessionRevocationService(options);
}

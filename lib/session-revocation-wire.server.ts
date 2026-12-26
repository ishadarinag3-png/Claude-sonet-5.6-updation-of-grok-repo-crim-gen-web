import {
  getOwnerRevocationChecker,
  registerOwnerRevocationChecker,
  type RevocationChecker,
} from './owner-identity.server';
import {
  SessionRevocationUnavailableError,
  getSessionRevocationStore,
  registerSessionRevocationStore,
  sessionPolicyFromEnv,
  type SessionRevocationStore,
} from './session-revocation.server';
import type { SessionRevocationCasBackend } from './session-revocation-persistence.server';
import {
  SessionRevocationService,
  createSessionRevocationService,
  type SessionRevocationServiceOptions,
} from './session-revocation-service.server';

/**
 * Composition wiring: async session-revocation service -> existing
 * registry seam (server-only).
 *
 * The consumers already read the seam: lib/ai-route-guard.server.ts and
 * lib/commercial/entitlements.server.ts resolve
 * getSessionRevocationStore() and run checkSessionRevocation, and the
 * owner gate prefers getOwnerRevocationChecker(). Until now only a raw
 * store could be registered (registerSessionRevocationStore /
 * registerCasSessionRevocationStore), which bypassed the service's
 * extra defences (watermark validation, per-instance monotonic floor,
 * confirm-by-re-read revokes). This module adapts a
 * SessionRevocationService to the SessionRevocationStore shape those
 * consumers expect — including the global-watermark methods the
 * issuance layer probes for — and registers adapter + service owner
 * checker together, so the registered path is never weaker than the
 * raw-store path: every read/write still goes through the service and
 * any failure surfaces as SessionRevocationUnavailableError (503) or
 * a revoked owner verdict, never an allow.
 *
 * Fail-closed, interface-grade only:
 * - Registration is an explicit composition-root call with an injected
 *   backend/service. Nothing here is imported by a route or startup
 *   path, no backend is constructed from env text, and there is no
 *   live Firebase call, credential or rules deployment.
 * - Absent/malformed backend, a non-service argument, or a
 *   non-durable service in production / under requireDurable throws
 *   BEFORE either registry is touched, so a refused registration can
 *   never leave a permissive stub or clobber a working registration.
 * - Preview is preserved exactly: with nothing registered and
 *   CLPA_REQUIRE_SESSION_REVOCATION unset, consumers keep the
 *   documented unchecked preview pass. With the flag set and nothing
 *   (durably, in production) registered, the existing consumer checks
 *   fail closed 503, and assertSessionRevocationWiring lets a
 *   composition root prove that state at startup instead of first
 *   request. Production preview without the flag therefore still
 *   depends on the owner setting it (and registering a durable
 *   backend) before commercial launch — Gate 0 remains open,
 *   Level A remains 0, payments/external AI remain OFF.
 *
 * Policy note: on the store path, freshness policy (role, clock skew,
 * max auth age) still comes from the consumer/env as today; the
 * service's own configured policy applies on its check()/owner-checker
 * path. Unregister clears only registrations this module still owns,
 * never a later replacement registered by someone else.
 */

export const SESSION_REVOCATION_WIRE_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  liveBackendWired: false,
  autoRegistered: false,
  requiresInjectedBackend: true,
  previewDefaultPreserved: true,
} as const);

/** Store shape the seam consumers + issuance layer can probe. */
export interface SessionRevocationServiceStore extends SessionRevocationStore {
  getGlobalRevokedBeforeSeconds(): Promise<number | null>;
  revokeAllUsersSessionsIssuedBefore(revokedBeforeSeconds: number): Promise<number>;
  revokeAllSessions(uid: string, nowSeconds: number): Promise<number>;
}

function unavailable(message: string): never {
  throw new SessionRevocationUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertService(service: unknown): asserts service is SessionRevocationService {
  if (!(service instanceof SessionRevocationService)) {
    unavailable(
      'A SessionRevocationService with an injected backend or store is required; refusing to register anything else.',
    );
  }
  if (
    (service.kind !== 'durable' && service.kind !== 'in-memory') ||
    typeof service.durable !== 'boolean' ||
    (service.kind === 'durable') !== service.durable
  ) {
    unavailable('Session revocation service kind/durable declaration is inconsistent; refusing it.');
  }
}

/**
 * Adapt a service to the registry's store shape. Only a real service
 * instance is accepted, so a plain object cannot claim durable
 * revocation it does not implement.
 */
export function createSessionRevocationStoreFromService(
  service: SessionRevocationService,
): Readonly<SessionRevocationServiceStore> {
  assertService(service);
  if (process.env.NODE_ENV === 'production' && !service.durable) {
    // The adapter is itself a registrable store; minting it from a
    // non-durable service in production would reopen the volatile
    // watermark path the registration guards close.
    unavailable(
      'Durable session revocation store is not configured; refusing to adapt a non-durable service in production.',
    );
  }
  const store: SessionRevocationServiceStore = {
    kind: service.kind,
    durable: service.durable,
    async getRevokedBeforeSeconds(uid: string): Promise<number | null> {
      return (await service.getWatermark(uid)).revokedBeforeSeconds;
    },
    async revokeSessionsIssuedBefore(
      uid: string,
      revokedBeforeSeconds: number,
    ): Promise<number> {
      return (await service.revokeSessionsIssuedBefore(uid, revokedBeforeSeconds))
        .revokedBeforeSeconds;
    },
    async revokeAllSessions(uid: string, nowSeconds: number): Promise<number> {
      return (await service.revokeAllSessions(uid, nowSeconds)).revokedBeforeSeconds;
    },
    async getGlobalRevokedBeforeSeconds(): Promise<number | null> {
      return (await service.getGlobalWatermark()).revokedBeforeSeconds;
    },
    async revokeAllUsersSessionsIssuedBefore(
      revokedBeforeSeconds: number,
    ): Promise<number> {
      return (await service.revokeAllUsersSessionsIssuedBefore(revokedBeforeSeconds))
        .revokedBeforeSeconds;
    },
  };
  return Object.freeze(store);
}

export interface RegisterSessionRevocationServiceOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Refuse a non-durable service even outside production. */
  requireDurable?: boolean;
  /**
   * Also register service.makeOwnerRevocationChecker() into the
   * owner-identity registry (default true), replacing any previous
   * checker. The checker is only consulted when owner config sets
   * CLPA_OWNER_REQUIRE_REVOCATION_CHECK, and it denies on any failure.
   */
  registerOwnerChecker?: boolean;
}

export interface SessionRevocationRegistration {
  service: SessionRevocationService;
  store: Readonly<SessionRevocationServiceStore>;
  ownerCheckerRegistered: boolean;
}

let registered: {
  service: SessionRevocationService;
  store: Readonly<SessionRevocationServiceStore>;
  ownerChecker: RevocationChecker | undefined;
} | undefined;

/**
 * Register a service into both registry seams atomically: all
 * validation and construction happen before either registry changes.
 */
export function registerSessionRevocationService(
  service: SessionRevocationService,
  options: RegisterSessionRevocationServiceOptions = {},
): Readonly<SessionRevocationRegistration> {
  assertService(service);
  if (
    typeof options !== 'object' ||
    options === null ||
    Array.isArray(options) ||
    (options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))) ||
    (options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean') ||
    (options.registerOwnerChecker !== undefined &&
      typeof options.registerOwnerChecker !== 'boolean')
  ) {
    unavailable(
      'Session revocation registration options are malformed; failing closed.',
    );
  }
  const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
  if (nodeEnv === 'production' && !service.durable) {
    unavailable(
      'Durable session revocation store is not configured; refusing to register a non-durable service in production.',
    );
  }
  if (options.requireDurable === true && !service.durable) {
    unavailable(
      'Durable session revocation store is required but not configured; refusing registration rather than falling back to in-memory state.',
    );
  }
  const store = createSessionRevocationStoreFromService(service);
  const ownerChecker =
    options.registerOwnerChecker === false ? undefined : service.makeOwnerRevocationChecker();
  registerSessionRevocationStore(store);
  if (ownerChecker) registerOwnerRevocationChecker(ownerChecker);
  registered = { service, store, ownerChecker };
  return Object.freeze({
    service,
    store,
    ownerCheckerRegistered: ownerChecker !== undefined,
  });
}

export type RegisterSessionRevocationBackendOptions = Omit<
  SessionRevocationServiceOptions,
  'backend' | 'store'
> &
  Pick<RegisterSessionRevocationServiceOptions, 'registerOwnerChecker'>;

/**
 * Composition-root entry: build the service over an injected CAS
 * backend and register it. An absent/malformed backend, or a
 * non-durable backend in production / under requireDurable, throws
 * from service construction before either registry is touched — there
 * is no env-derived or preview fallback backend to silently allow
 * sessions with.
 */
export function registerSessionRevocationBackend(
  backend: SessionRevocationCasBackend,
  options: RegisterSessionRevocationBackendOptions = {},
): Readonly<SessionRevocationRegistration> {
  if (!backend || typeof options !== 'object' || options === null || Array.isArray(options)) {
    unavailable(
      'A session revocation backend must be injected; no live or preview fallback exists. Failing closed.',
    );
  }
  const { registerOwnerChecker, ...serviceOptions } = options;
  const service = createSessionRevocationService({ ...serviceOptions, backend });
  return registerSessionRevocationService(service, {
    env: serviceOptions.env,
    requireDurable: serviceOptions.requireDurable,
    registerOwnerChecker,
  });
}

/**
 * The service this module registered, but only while the store
 * registry still holds its adapter; a later replacement registration
 * means this module no longer owns the seam and reports undefined.
 */
export function getRegisteredSessionRevocationService():
  | SessionRevocationService
  | undefined {
  if (!registered || getSessionRevocationStore() !== registered.store) return undefined;
  return registered.service;
}

export interface SessionRevocationUnregistration {
  storeCleared: boolean;
  ownerCheckerCleared: boolean;
}

/**
 * Clear this module's registrations where they are still current.
 * A replacement store/checker registered afterwards is left intact.
 */
export function unregisterSessionRevocationService(): Readonly<SessionRevocationUnregistration> {
  const current = registered;
  registered = undefined;
  if (!current) {
    return Object.freeze({ storeCleared: false, ownerCheckerCleared: false });
  }
  const storeCleared = getSessionRevocationStore() === current.store;
  if (storeCleared) registerSessionRevocationStore(undefined);
  const ownerCheckerCleared =
    current.ownerChecker !== undefined &&
    getOwnerRevocationChecker() === current.ownerChecker;
  if (ownerCheckerCleared) registerOwnerRevocationChecker(undefined);
  return Object.freeze({ storeCleared, ownerCheckerCleared });
}

export interface SessionRevocationWiring {
  /** CLPA_REQUIRE_SESSION_REVOCATION demands a real check. */
  required: boolean;
  wired: boolean;
  durable: boolean;
}

/**
 * Startup/composition assertion over the current registry. When
 * revocation is required, an unwired registry — or a non-durable
 * store in production — throws 503 instead of letting the first
 * request discover it. When not required, reports the preview state
 * without changing it.
 */
export function assertSessionRevocationWiring(
  env: Record<string, string | undefined> = process.env,
): Readonly<SessionRevocationWiring> {
  if (
    !isRecord(env) ||
    (env.NODE_ENV !== undefined && typeof env.NODE_ENV !== 'string') ||
    (env.CLPA_REQUIRE_SESSION_REVOCATION !== undefined &&
      typeof env.CLPA_REQUIRE_SESSION_REVOCATION !== 'string')
  ) {
    unavailable(
      'Session revocation env declaration is malformed; failing closed.',
    );
  }
  // Declarations the caller omits resolve against process.env: an env
  // object without NODE_ENV / the required flag must not hide a
  // production process that requires revocation. Explicit values
  // (including a non-production NODE_ENV) still win.
  const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV;
  const required = sessionPolicyFromEnv({
    ...env,
    CLPA_REQUIRE_SESSION_REVOCATION:
      env.CLPA_REQUIRE_SESSION_REVOCATION ??
      process.env.CLPA_REQUIRE_SESSION_REVOCATION,
  }).required;
  const store = getSessionRevocationStore();
  const wiring: SessionRevocationWiring = {
    required,
    wired: store !== undefined,
    durable: store?.durable === true,
  };
  if (required && !store) {
    unavailable(
      'Session revocation check is required but no revocation store is registered; failing closed.',
    );
  }
  if (required && nodeEnv === 'production' && store && !store.durable) {
    unavailable(
      'Session revocation check is required in production but the registered store is not durable; failing closed.',
    );
  }
  return Object.freeze(wiring);
}

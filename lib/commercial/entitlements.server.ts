import { ACADEMY_IDENTITY } from '@/lib/env';
import { creditCostForFeature, type FeatureKey } from './features';
import {
  DurableStoreUnavailableError,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from './durable-store.server';
import { FREE_PLAN } from './plans';
import {
  getOwnerRevocationChecker,
  ownerIdentityConfigFromEnv,
  verifyOwnerIdentity,
} from '@/lib/owner-identity.server';
import {
  checkSessionRevocation,
  getSessionRevocationStore,
  makeOwnerRevocationChecker,
  sessionPolicyFromEnv,
  SessionRevocationUnavailableError,
  type SessionRevocationStore,
  type SessionRole,
} from '@/lib/session-revocation.server';
import {
  requireEntitlement,
  resolveEntitlement,
  type EntitlementCaller,
  type EntitlementSnapshot,
  type SubscriptionRecord,
} from './entitlements';
import {
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';

/**
 * Server entitlement resolution.
 *
 * Subscription state comes from the entitlement/quota store boundary
 * (./durable-store.server). No durable adapter is wired yet, so:
 * - development/test resolve through the in-memory store (empty by
 *   default: non-owners resolve to the free plan);
 * - production fails closed for paid / AI-quota features with
 *   DurableStoreUnavailableError (503) instead of silently treating a
 *   paying caller as free or enforcing quota from per-instance memory;
 * - free-plan features and the verified sole owner keep working in
 *   production preview, because neither grants paid access or spends AI
 *   credits.
 * Nothing here enables payments or external AI.
 */
export type SubscriptionLookup = (
  uid: string
) => Promise<SubscriptionRecord | null> | SubscriptionRecord | null;

export interface EntitlementResolutionOptions {
  /** Explicit lookup override (tests / future durable adapter). */
  lookup?: SubscriptionLookup;
  /** Explicit store override; production requires a durable store. */
  store?: EntitlementQuotaStore;
  /** Ops-alert dispatcher for quota-store failures (provider OFF). */
  alertDispatcher?: AlertDispatcher;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production checks. */
  env?: Record<string, string | undefined>;
  now?: Date;
  /** Explicit session-revocation store; defaults to the registered store. */
  sessionRevocationStore?: SessionRevocationStore;
  /** Session role for freshness policy; defaults to owner-email detection. */
  sessionRole?: SessionRole;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformed(what: string): DurableStoreUnavailableError {
  return new DurableStoreUnavailableError(
    `Entitlement ${what} declaration is malformed; failing closed.`
  );
}

/** Env keys this module (and its owner/session/store delegates) reads. */
const ENV_KEYS = [
  'NODE_ENV',
  'CLPA_DURABLE_STORE',
  'CLPA_REQUIRE_SESSION_REVOCATION',
  'CLPA_SESSION_CLOCK_SKEW_SECONDS',
  'CLPA_OWNER_MAX_AUTH_AGE_SECONDS',
  'CLPA_DELEGATED_ADMIN_MAX_AUTH_AGE_SECONDS',
  'CLPA_USER_MAX_AUTH_AGE_SECONDS',
  'CLPA_OWNER_UID',
  'CLPA_OWNER_REQUIRE_CLAIM',
  'CLPA_OWNER_REQUIRE_MFA',
  'CLPA_OWNER_REQUIRE_APP_CHECK',
  'CLPA_OWNER_REQUIRE_REVOCATION_CHECK',
] as const;

/**
 * Effective environment declaration. NODE_ENV falls back to
 * process.env when the injected env omits it: env:{} in a production
 * process must never read as non-production (it previously yielded
 * explicit production:false into session-revocation and
 * owner-identity, accepted an injected in-memory quota store, and
 * minted one through the resolver). An explicit NODE_ENV declaration
 * still wins, preserving dev/test behaviour. Malformed env refuses
 * 503 instead of crashing or reading as preview.
 */
function effectiveEnv(
  env: EntitlementResolutionOptions['env']
): Record<string, string | undefined> {
  if (env === undefined) return process.env;
  if (
    !isRecord(env) ||
    ENV_KEYS.some((key) => env[key] !== undefined && typeof env[key] !== 'string')
  ) {
    throw malformed('env');
  }
  return { ...env, NODE_ENV: env.NODE_ENV ?? process.env.NODE_ENV };
}

/**
 * A store declaration is only trusted when kind/durable agree exactly
 * and the store methods exist: a bogus kind ('volatile') or a
 * non-boolean durable ('yes', 1) must never read as durable (or as
 * safely non-durable) on any direct path.
 */
function assertQuotaStoreDeclaration(store: unknown): asserts store is EntitlementQuotaStore {
  const candidate = store as Partial<EntitlementQuotaStore> | null;
  if (
    !candidate ||
    typeof candidate.getSubscription !== 'function' ||
    typeof candidate.reserveUsage !== 'function' ||
    typeof candidate.commitUsage !== 'function' ||
    typeof candidate.releaseUsage !== 'function' ||
    typeof candidate.summarizeUsage !== 'function' ||
    (candidate.kind !== 'durable' && candidate.kind !== 'in-memory') ||
    typeof candidate.durable !== 'boolean' ||
    (candidate.kind === 'durable') !== candidate.durable
  ) {
    throw malformed('quota store');
  }
}

function assertSessionStoreDeclaration(
  store: unknown
): asserts store is SessionRevocationStore {
  const candidate = store as Partial<SessionRevocationStore> | null;
  if (
    !candidate ||
    typeof candidate.getRevokedBeforeSeconds !== 'function' ||
    typeof candidate.revokeSessionsIssuedBefore !== 'function' ||
    (candidate.kind !== 'durable' && candidate.kind !== 'in-memory') ||
    typeof candidate.durable !== 'boolean' ||
    (candidate.kind === 'durable') !== candidate.durable
  ) {
    throw new SessionRevocationUnavailableError(
      'Injected session revocation store is malformed; failing closed.'
    );
  }
}

const SESSION_ROLES: readonly SessionRole[] = ['user', 'delegated-admin', 'owner'];

/**
 * Validate caller/options declarations at the entry point, before any
 * gate runs, so a malformed declaration refuses 503 rather than
 * crashing with a TypeError, silently falling back to the in-memory
 * store (lookup/store: null), or bypassing a gate (non-boolean
 * emailVerified, bogus session role, invalid now).
 */
function assertCallerAndOptions(
  caller: EntitlementCaller,
  options: EntitlementResolutionOptions
): void {
  if (
    !isRecord(caller as unknown) ||
    typeof caller.uid !== 'string' ||
    typeof caller.email !== 'string' ||
    typeof caller.emailVerified !== 'boolean'
  ) {
    throw malformed('caller');
  }
  if (!isRecord(options as unknown)) throw malformed('options');
  if (options.lookup !== undefined && typeof options.lookup !== 'function') {
    throw malformed('lookup');
  }
  if (options.store !== undefined) assertQuotaStoreDeclaration(options.store);
  if (options.sessionRevocationStore !== undefined) {
    assertSessionStoreDeclaration(options.sessionRevocationStore);
  }
  if (
    options.sessionRole !== undefined &&
    !SESSION_ROLES.includes(options.sessionRole)
  ) {
    throw malformed('session role');
  }
  if (
    options.now !== undefined &&
    (!(options.now instanceof Date) || !Number.isFinite(options.now.getTime()))
  ) {
    throw malformed('now');
  }
  // Env shape is validated here so a malformed declaration refuses at
  // entry instead of being swallowed by the free-preview resolve.
  effectiveEnv(options.env);
}

async function isVerifiedOwner(
  caller: EntitlementCaller,
  env: Record<string, string | undefined>,
  sessionStore?: SessionRevocationStore
): Promise<boolean> {
  if (
    caller.emailVerified !== true ||
    caller.email.trim().toLowerCase() !==
      ACADEMY_IDENTITY.soleOwnerEmail.trim().toLowerCase()
  ) {
    return false;
  }
  const result = await verifyOwnerIdentity(
    caller,
    ownerIdentityConfigFromEnv(env, ACADEMY_IDENTITY.soleOwnerEmail),
    {
      production: env.NODE_ENV === 'production',
      revocationChecker:
        getOwnerRevocationChecker() ??
        (sessionStore ? makeOwnerRevocationChecker(sessionStore) : undefined),
    }
  );
  return result.isOwner;
}

function storeFor(options: EntitlementResolutionOptions): EntitlementQuotaStore {
  const env = effectiveEnv(options.env);
  if (options.store) {
    if (env.NODE_ENV === 'production' && !options.store.durable) {
      const error = new DurableStoreUnavailableError(
        'In-memory entitlement/quota store is development/test only; production requires a durable store.'
      );
      void alertOnQuotaStoreFailure(
        { operation: 'entitlement-quota-resolve', error },
        options.alertDispatcher
      );
      throw error;
    }
    return options.store;
  }
  // Resolver failures alert inside resolveEntitlementQuotaStore.
  return resolveEntitlementQuotaStore({
    env,
    alertDispatcher: options.alertDispatcher,
  });
}

function freeFeature(feature: FeatureKey): boolean {
  return FREE_PLAN.features.includes(feature);
}

/**
 * Session revocation/freshness gate, run before owner bypass and before
 * subscription resolution so a revoked session cannot pass any entitlement
 * path (including free features). Active when a store is injected or
 * registered, or when CLPA_REQUIRE_SESSION_REVOCATION=true (then a missing
 * or production non-durable store fails closed 503). Otherwise the
 * documented preview default applies: unchecked.
 */
async function assertSessionNotRevoked(
  caller: EntitlementCaller,
  options: EntitlementResolutionOptions
): Promise<void> {
  const env = effectiveEnv(options.env);
  const policy = sessionPolicyFromEnv(env);
  const store = options.sessionRevocationStore ?? getSessionRevocationStore();
  if (!store && !policy.required) return;
  const role: SessionRole =
    options.sessionRole ??
    (caller.email.trim().toLowerCase() ===
    ACADEMY_IDENTITY.soleOwnerEmail.trim().toLowerCase()
      ? 'owner'
      : 'user');
  await checkSessionRevocation(caller, {
    store,
    role,
    required: policy.required || Boolean(store),
    production: env.NODE_ENV === 'production',
    nowSeconds: Math.floor((options.now ?? new Date()).getTime() / 1000),
    clockSkewSeconds: policy.clockSkewSeconds,
    maxAuthAgeSeconds: policy.maxAuthAgeSecondsByRole[role],
  });
}

export async function resolveEntitlementForCaller(
  caller: EntitlementCaller,
  lookupOrOptions?: SubscriptionLookup | EntitlementResolutionOptions,
  now: Date = new Date()
): Promise<EntitlementSnapshot> {
  if (
    lookupOrOptions !== undefined &&
    typeof lookupOrOptions !== 'function' &&
    !isRecord(lookupOrOptions as unknown)
  ) {
    throw malformed('options');
  }
  const options: EntitlementResolutionOptions =
    typeof lookupOrOptions === 'function'
      ? { lookup: lookupOrOptions, now }
      : { ...lookupOrOptions, now: lookupOrOptions?.now ?? now };
  assertCallerAndOptions(caller, options);

  await assertSessionNotRevoked(caller, options);

  // Owner bypass never depends on subscription state, but always depends
  // on hardened owner identity (production: UID pin or owner claim).
  const ownerVerified = await isVerifiedOwner(
    caller,
    effectiveEnv(options.env),
    options.sessionRevocationStore ?? getSessionRevocationStore()
  );
  if (ownerVerified) {
    return resolveEntitlement(caller, {
      ownerEmail: ACADEMY_IDENTITY.soleOwnerEmail,
      subscription: null,
      now: options.now,
      ownerIdentityVerified: true,
    });
  }

  let subscription: SubscriptionRecord | null;
  if (options.lookup) {
    subscription = await options.lookup(caller.uid);
  } else {
    // Production preview without a durable store: a free snapshot grants
    // no paid feature and no AI credits, so resolving free is
    // deny-by-default. Paid/quota gating below re-checks and throws the
    // 503 explicitly instead of a misleading plan denial. Resolver
    // failures alert inside storeFor/resolveEntitlementQuotaStore; a
    // lookup failure on a resolved store alerts here, at the swallow
    // boundary, so neither is silent nor double-counted.
    let store: EntitlementQuotaStore | null = null;
    try {
      store = storeFor(options);
    } catch (error) {
      if (!(error instanceof DurableStoreUnavailableError)) throw error;
    }
    if (store) {
      try {
        subscription = await store.getSubscription(caller.uid);
      } catch (error) {
        if (!(error instanceof DurableStoreUnavailableError)) throw error;
        await alertOnQuotaStoreFailure(
          { operation: 'entitlement-subscription-lookup', error },
          options.alertDispatcher
        );
        subscription = null;
      }
    } else {
      subscription = null;
    }
  }
  return resolveEntitlement(caller, {
    ownerEmail: ACADEMY_IDENTITY.soleOwnerEmail,
    subscription,
    now: options.now,
    ownerIdentityVerified: false,
  });
}

/**
 * Throws EntitlementError (403) when the plan denies access, and
 * DurableStoreUnavailableError (503) in production when a paid or
 * credit-costing feature is requested but no durable store is configured.
 */
export async function requireEntitlementForCaller(
  caller: EntitlementCaller,
  feature: FeatureKey,
  quotaCost: number = creditCostForFeature(feature),
  lookupOrOptions?: SubscriptionLookup | EntitlementResolutionOptions
): Promise<EntitlementSnapshot> {
  if (
    lookupOrOptions !== undefined &&
    typeof lookupOrOptions !== 'function' &&
    !isRecord(lookupOrOptions as unknown)
  ) {
    throw malformed('options');
  }
  const options: EntitlementResolutionOptions =
    typeof lookupOrOptions === 'function'
      ? { lookup: lookupOrOptions }
      : (lookupOrOptions ?? {});
  assertCallerAndOptions(caller, options);

  const needsDurableStore = quotaCost > 0 || !freeFeature(feature);
  if (
    needsDurableStore &&
    !options.lookup &&
    !(await isVerifiedOwner(
      caller,
      effectiveEnv(options.env),
      options.sessionRevocationStore ?? getSessionRevocationStore()
    ))
  ) {
    // Throws in production without an injected durable adapter; returns
    // the in-memory store in development/test.
    storeFor(options);
  }

  const snapshot = await resolveEntitlementForCaller(caller, options);
  return requireEntitlement(snapshot, feature, quotaCost);
}

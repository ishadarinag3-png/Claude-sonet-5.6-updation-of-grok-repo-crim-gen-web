import crypto from 'node:crypto';
import { creditCostForFeature, isFeatureKey, type FeatureKey } from './features';
import {
  DurableStoreUnavailableError,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from './durable-store.server';
import { EntitlementError, type EntitlementCaller, type EntitlementSnapshot } from './entitlements';
import { UsageLedgerError } from './usage-ledger';
import {
  alertOnAiReserveExpired,
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';

/**
 * AI usage reservation around provider work (server-only).
 *
 * Policy (explicit):
 * - Reserve credits BEFORE provider work; insufficient credits or a missing
 *   durable store in production fail closed and provider work never runs.
 * - Commit only when provider work completes successfully.
 * - Release on ANY failure, including timeout (504) and client abort (499):
 *   the caller received no result, so no credits are charged. A provider may
 *   still bill started work internally; that spend risk is bounded by the
 *   route quota lease/abort, not by charging the user for a failed request.
 * - Idempotency: replaying a reserved/committed key never re-runs provider
 *   work and never double-charges; it fails 409 so the client retries with
 *   a new key or polls the original result.
 * - Verified owner bypasses credit reservation (unlimited allowance, and
 *   production preview must not depend on a durable store for the owner).
 * Nothing here enables external AI or payments.
 */
export class AiUsageReplayError extends Error {
  readonly status = 409;
  readonly code = 'AI_USAGE_REPLAY';
  constructor(message: string) {
    super(message);
    this.name = 'AiUsageReplayError';
  }
}

export interface AiUsageHandle {
  readonly idempotencyKey: string;
  readonly cost: number;
  readonly ownerBypass: boolean;
  commit(): Promise<void>;
  release(): Promise<void>;
}

export interface ReserveAiUsageOptions {
  caller: EntitlementCaller;
  snapshot: EntitlementSnapshot;
  feature: FeatureKey;
  idempotencyKey?: string | null;
  store?: EntitlementQuotaStore;
  /** Ops-alert dispatcher for quota-store failures (provider OFF). */
  alertDispatcher?: AlertDispatcher;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  now?: Date;
  ttlMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unavailable(message: string): never {
  throw new DurableStoreUnavailableError(message);
}

/**
 * Validate every declaration that could otherwise mint a bypass, and
 * resolve NODE_ENV against process.env so env:{} cannot mask production.
 * Returns the resolved NODE_ENV. Malformed declarations fail closed 503
 * before any owner/zero-cost bypass, store resolution or provider work.
 */
function validateReserveOptions(options: ReserveAiUsageOptions): string | undefined {
  if (!isRecord(options)) {
    unavailable('AI usage options are malformed; failing closed.');
  }
  if (
    options.env !== undefined &&
    (!isRecord(options.env) ||
      (options.env.NODE_ENV !== undefined &&
        typeof options.env.NODE_ENV !== 'string'))
  ) {
    unavailable('AI usage env declaration is malformed; failing closed.');
  }
  if (!isFeatureKey(options.feature)) {
    // An unknown feature would price at 0 credits and bypass reservation.
    unavailable('AI usage feature declaration is malformed; failing closed.');
  }
  if (
    !isRecord(options.caller) ||
    typeof options.caller.uid !== 'string' ||
    !options.caller.uid ||
    options.caller.uid.length > 128
  ) {
    unavailable('AI usage caller declaration is malformed; failing closed.');
  }
  const snapshot: unknown = options.snapshot;
  if (
    !isRecord(snapshot) ||
    typeof snapshot.isOwner !== 'boolean' ||
    !isRecord(snapshot.quotas) ||
    (snapshot.uid !== undefined && snapshot.uid !== options.caller.uid)
  ) {
    unavailable('AI usage entitlement snapshot is malformed; failing closed.');
  }
  if (
    options.idempotencyKey !== undefined &&
    options.idempotencyKey !== null &&
    typeof options.idempotencyKey !== 'string'
  ) {
    unavailable('AI usage idempotency key declaration is malformed; failing closed.');
  }
  if (
    options.now !== undefined &&
    (!(options.now instanceof Date) || !Number.isFinite(options.now.getTime()))
  ) {
    unavailable('AI usage timestamp declaration is malformed; failing closed.');
  }
  if (
    options.ttlMs !== undefined &&
    (!Number.isInteger(options.ttlMs) ||
      options.ttlMs < 1_000 ||
      options.ttlMs > 30 * 60_000)
  ) {
    unavailable('AI usage reservation TTL declaration is malformed; failing closed.');
  }
  if (options.store !== undefined) {
    const store: unknown = options.store;
    if (
      !isRecord(store) ||
      typeof store.durable !== 'boolean' ||
      (store.kind !== undefined &&
        store.kind !== 'durable' &&
        store.kind !== 'in-memory') ||
      (store.kind !== undefined && (store.kind === 'durable') !== store.durable) ||
      typeof store.reserveUsage !== 'function' ||
      typeof store.commitUsage !== 'function' ||
      typeof store.releaseUsage !== 'function'
    ) {
      unavailable('Injected entitlement/quota store is malformed; failing closed.');
    }
  }
  return options.env?.NODE_ENV ?? process.env.NODE_ENV;
}

function periodLabel(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function boundedKey(raw: string | null | undefined, feature: FeatureKey): string {
  const key = raw?.trim();
  if (!key) return `${feature}:${crypto.randomUUID()}`;
  if (key.length > 180 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
    throw new AiUsageReplayError('Invalid idempotency key.');
  }
  return `${feature}:${key}`;
}

export async function reserveAiUsage(options: ReserveAiUsageOptions): Promise<AiUsageHandle> {
  const nodeEnv = validateReserveOptions(options);
  const cost = creditCostForFeature(options.feature);
  const key = boundedKey(options.idempotencyKey, options.feature);
  if (options.snapshot.isOwner || cost === 0) {
    return { idempotencyKey: key, cost, ownerBypass: options.snapshot.isOwner,
      commit: async () => {}, release: async () => {} };
  }
  const allowance: unknown = options.snapshot.quotas.aiCreditsPerMonth;
  if (!Number.isInteger(allowance) || (allowance as number) < 0) {
    // Null allowance means unlimited and is owner-only (handled above);
    // a non-owner snapshot carrying it must not mint unlimited credits.
    unavailable('AI usage credit allowance declaration is malformed; failing closed.');
  }
  let store = options.store;
  if (store && nodeEnv === 'production' && !store.durable) {
    const error = new DurableStoreUnavailableError(
      'In-memory entitlement/quota store is development/test only; production requires a durable store.'
    );
    await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-reserve', error },
      options.alertDispatcher
    );
    throw error;
  }
  // Resolver failures alert inside resolveEntitlementQuotaStore; keeping
  // this outside the reserve try below avoids a duplicate alert.
  // Pass the resolved NODE_ENV through so an env object without NODE_ENV
  // cannot bypass the resolver's production check.
  store ??= resolveEntitlementQuotaStore({
    env: { ...options.env, NODE_ENV: nodeEnv },
    alertDispatcher: options.alertDispatcher,
  });
  const now = options.now ?? new Date();
  const period = periodLabel(now);
  let result;
  try {
    result = await store.reserveUsage({
      uid: options.caller.uid, period,
      allowance: allowance as number,
      idempotencyKey: key, feature: options.feature, cost,
      ttlMs: options.ttlMs, now,
    });
  } catch (error) {
    // Business denials (insufficient credits, replay) are not store
    // failures and never alert; unavailable/unexpected store errors do.
    if (error instanceof UsageLedgerError && error.code === 'INSUFFICIENT_CREDITS') {
      throw new EntitlementError('INSUFFICIENT_CREDITS', options.feature, error.message);
    }
    if (error instanceof UsageLedgerError) throw new AiUsageReplayError(error.message);
    await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-reserve', error },
      options.alertDispatcher
    );
    throw error;
  }
  if (!isRecord(result) || typeof result.replayed !== 'boolean') {
    const error = new DurableStoreUnavailableError(
      'Entitlement/quota store returned a malformed reservation result; failing closed.'
    );
    await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-reserve', error },
      options.alertDispatcher
    );
    throw error;
  }
  if (result.replayed) {
    throw new AiUsageReplayError(
      'This AI request was already reserved or completed with the same idempotency key; provider work was not re-run.'
    );
  }
  let settled: 'committed' | 'released' | null = null;
  return {
    idempotencyKey: key, cost, ownerBypass: false,
    commit: async () => {
      if (settled) return;
      try {
        await store.commitUsage(options.caller.uid, period, key, options.now ?? new Date());
      } catch (error) {
        // Commit-after-expiry is not a store failure: the ledger worked,
        // the reservation TTL elapsed first and credits were not
        // charged. Both ledger spellings count — expiry detected at
        // commit, and an already-reconciled 'expired' reservation. The
        // error thrown and reserve/commit/release semantics are
        // unchanged; only the alert classification differs. Every other
        // commit failure stays quota_store_failure critical.
        if (
          error instanceof UsageLedgerError &&
          error.code === 'INVALID_TRANSITION' &&
          /expired before commit|is expired and cannot become committed/.test(
            error.message
          )
        ) {
          await alertOnAiReserveExpired(
            { operation: 'ai-usage-commit', expiredCount: 1, error },
            options.alertDispatcher
          );
        } else {
          await alertOnQuotaStoreFailure(
            { operation: 'ai-usage-commit', error },
            options.alertDispatcher
          );
        }
        throw error;
      }
      settled = 'committed';
    },
    release: async () => {
      if (settled) return;
      try {
        await store.releaseUsage(options.caller.uid, period, key, options.now ?? new Date());
      } catch (error) {
        // Alert here, at the boundary: runWithAiUsageReservation swallows
        // release failures (TTL reconciles), so this is the only signal.
        await alertOnQuotaStoreFailure(
          { operation: 'ai-usage-release', error },
          options.alertDispatcher
        );
        throw error;
      }
      settled = 'released';
    },
  };
}

export async function runWithAiUsageReservation<T>(
  options: ReserveAiUsageOptions,
  work: () => Promise<T>
): Promise<T> {
  if (typeof work !== 'function') {
    throw new TypeError('AI usage work must be a function; no reservation was made.');
  }
  const usage = await reserveAiUsage(options);
  try {
    const value = await work();
    await usage.commit();
    return value;
  } catch (error) {
    // Release on provider failure/timeout/abort. If commit itself failed,
    // release is a no-op only when settled; otherwise freeing the
    // reservation avoids pinning credits, and the commit error propagates
    // fail-closed instead of returning an uncharged result.
    try { await usage.release(); } catch { /* TTL expiry reconciles */ }
    throw error;
  }
}

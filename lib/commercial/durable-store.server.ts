import {
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';
import type { FeatureKey } from './features';
import type { SubscriptionRecord, SubscriptionStatus } from './entitlements';
import {
  assertValidAllowance,
  commitCredits,
  createUsageAccount,
  isValidIsoTimestamp,
  releaseCredits,
  reserveCredits,
  summarizeUsage,
  USAGE_IDEMPOTENCY_KEY_PATTERN,
  USAGE_PERIOD_PATTERN,
  type CreditReservation,
  type UsageAccount,
  type UsageSummary,
} from './usage-ledger';

/**
 * Entitlement + usage-quota store boundary (server-only).
 *
 * The Firestore-like transactional adapter lives in
 * ./firestore-durable-store.server and plugs in here by injection. It is
 * not wired to live Firebase: there is no Admin SDK credential, no live
 * access and no rules deployment in this repo, and payments / external AI
 * remain OFF until the owner-approved server process injects a real client.
 *
 * Fail-closed contract:
 * - Production NEVER uses the in-memory store. Resolving a store in
 *   production without an injected durable adapter throws
 *   DurableStoreUnavailableError (503), whatever CLPA_DURABLE_STORE says —
 *   naming a backend in env is not an implementation.
 * - The in-memory implementation exists for development/test only. It is
 *   per-instance, loses state on restart and must never be presented as
 *   durable quota enforcement.
 * - A future adapter must set `durable: true` and apply reserve/commit/
 *   release atomically (transaction / compare-and-swap) with the same
 *   idempotency semantics as ./usage-ledger, so multi-instance quota
 *   multiplication (BUG-002) and double-charging cannot occur.
 */

export interface UsageReservationRequest {
  uid: string;
  /** Billing period label, e.g. "2026-12". */
  period: string;
  /** Monthly allowance from the caller's entitlement snapshot; null = owner. */
  allowance: number | null;
  idempotencyKey: string;
  feature: FeatureKey;
  cost: number;
  ttlMs?: number;
  now?: Date;
}

export interface UsageReservationResult {
  reservation: CreditReservation;
  /** True when an existing reservation was returned without new charge. */
  replayed: boolean;
  summary: UsageSummary;
}

export interface EntitlementQuotaStore {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  /** Server-written subscription record for the uid, or null. */
  getSubscription(uid: string): Promise<SubscriptionRecord | null>;
  reserveUsage(request: UsageReservationRequest): Promise<UsageReservationResult>;
  commitUsage(uid: string, period: string, idempotencyKey: string, now?: Date): Promise<UsageSummary>;
  releaseUsage(uid: string, period: string, idempotencyKey: string, now?: Date): Promise<UsageSummary>;
  summarizeUsage(
    uid: string,
    period: string,
    allowance: number | null,
    now?: Date
  ): Promise<UsageSummary>;
}

export class DurableStoreUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'DURABLE_STORE_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'DurableStoreUnavailableError';
  }
}

export class EntitlementQuotaStoreError extends Error {
  readonly status = 400;
  readonly code = 'INVALID_STORE_REQUEST';

  constructor(message: string) {
    super(message);
    this.name = 'EntitlementQuotaStoreError';
  }
}

const UID_MAX_LENGTH = 128;
// Identical to the usage-ledger patterns: an impossible month (2026-13)
// or a malformed key must be refused at the store boundary on BOTH
// adapters, never silently summarised as zero or leaked as a ledger error.
const PERIOD_PATTERN = USAGE_PERIOD_PATTERN;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function malformed(what: string): DurableStoreUnavailableError {
  return new DurableStoreUnavailableError(
    `Entitlement/quota store ${what} declaration is malformed; failing closed.`
  );
}

export function assertStoreUid(uid: string): void {
  // Whitespace anywhere in a uid would mint a split account/subscription
  // lookup (' user-1' vs 'user-1') and diverge from the ledger's trim rule.
  if (
    typeof uid !== 'string' ||
    !uid ||
    uid.length > UID_MAX_LENGTH ||
    /\s/.test(uid)
  ) {
    throw new EntitlementQuotaStoreError('A bounded uid is required.');
  }
}

export function assertStorePeriod(period: string): void {
  if (typeof period !== 'string' || !PERIOD_PATTERN.test(period)) {
    throw new EntitlementQuotaStoreError('Usage period must be a YYYY-MM label.');
  }
}

export function assertStoreIdempotencyKey(idempotencyKey: string): void {
  if (
    typeof idempotencyKey !== 'string' ||
    !USAGE_IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)
  ) {
    throw new EntitlementQuotaStoreError('A bounded idempotency key is required.');
  }
}

const SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set([
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
  'paused',
]);

function boundedLabel(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= maxLength &&
    !/\s/.test(value)
  );
}

/**
 * Shared subscription-record contract for BOTH adapters. A malformed or
 * mismatched record grants nothing (null -> free fallback upstream);
 * unknown extra fields are dropped so the in-memory reference adapter
 * returns exactly what the durable adapter would. Optional fields, when
 * present, must be well-formed — silently dropping e.g. a non-boolean
 * cancelAtPeriodEnd would rewrite billing intent.
 */
export function parseSubscriptionRecord(
  data: unknown,
  uid: string
): SubscriptionRecord | null {
  if (!isRecord(data)) return null;
  const snap = { ...data };
  if (
    snap.uid !== uid ||
    !boundedLabel(snap.planId, 100) ||
    !Number.isSafeInteger(snap.planVersion) ||
    (snap.planVersion as number) < 1 ||
    (snap.planVersion as number) > 1_000_000 ||
    typeof snap.status !== 'string' ||
    !SUBSCRIPTION_STATUSES.has(snap.status) ||
    !isValidIsoTimestamp(snap.currentPeriodStart) ||
    !isValidIsoTimestamp(snap.currentPeriodEnd)
  ) {
    return null;
  }
  const record: SubscriptionRecord = {
    uid,
    planId: snap.planId as SubscriptionRecord['planId'],
    planVersion: snap.planVersion as number,
    status: snap.status as SubscriptionStatus,
    currentPeriodStart: snap.currentPeriodStart,
    currentPeriodEnd: snap.currentPeriodEnd,
  };
  if (snap.cancelAtPeriodEnd !== undefined) {
    if (typeof snap.cancelAtPeriodEnd !== 'boolean') return null;
    record.cancelAtPeriodEnd = snap.cancelAtPeriodEnd;
  }
  if (snap.graceEndsAt !== undefined) {
    if (!isValidIsoTimestamp(snap.graceEndsAt)) return null;
    record.graceEndsAt = snap.graceEndsAt;
  }
  if (snap.orgId !== undefined) {
    if (!boundedLabel(snap.orgId, 200)) return null;
    record.orgId = snap.orgId;
  }
  if (snap.seats !== undefined) {
    if (
      !Number.isSafeInteger(snap.seats) ||
      (snap.seats as number) < 1 ||
      (snap.seats as number) > 1_000_000
    ) {
      return null;
    }
    record.seats = snap.seats as number;
  }
  return record;
}

export function assertStoreNow(now: Date | undefined): void {
  if (now !== undefined && (!(now instanceof Date) || !Number.isFinite(now.getTime()))) {
    throw new EntitlementQuotaStoreError('A valid timestamp is required.');
  }
}

export function assertStoreReservationRequest(
  request: UsageReservationRequest
): void {
  if (!isRecord(request as unknown)) {
    throw new EntitlementQuotaStoreError('A usage reservation request is required.');
  }
  assertStoreUid(request.uid);
  assertStorePeriod(request.period);
  assertStoreIdempotencyKey(request.idempotencyKey);
  assertStoreNow(request.now);
}

export interface InMemoryStoreOptions {
  subscriptions?: Iterable<SubscriptionRecord>;
  /** Fail-closed cap: new accounts beyond this are refused, never evicted. */
  maxAccounts?: number;
  maxReservationsPerAccount?: number;
}

export const IN_MEMORY_STORE_MAX_ACCOUNTS = 10_000;
export const IN_MEMORY_STORE_MAX_RESERVATIONS_PER_ACCOUNT = 10_000;

/**
 * Development/test store. Applies the pure usage-ledger transitions to
 * per-instance state. NOT durable, NOT shared across instances, and refused
 * in production by resolveEntitlementQuotaStore.
 */
export class InMemoryEntitlementQuotaStore implements EntitlementQuotaStore {
  readonly kind = 'in-memory' as const;
  readonly durable = false;

  private readonly subscriptions = new Map<string, SubscriptionRecord>();
  private readonly accounts = new Map<string, UsageAccount>();
  private readonly maxAccounts: number;
  private readonly maxReservationsPerAccount: number;

  constructor(options: InMemoryStoreOptions = {}) {
    if (!isRecord(options as unknown)) throw malformed('in-memory options');
    // A NaN/non-integer cap would make every capacity comparison false
    // and silently disable the fail-closed bound.
    for (const cap of [options.maxAccounts, options.maxReservationsPerAccount]) {
      if (cap !== undefined && (!Number.isInteger(cap) || cap < 0)) {
        throw malformed('in-memory capacity');
      }
    }
    if (
      options.subscriptions !== undefined &&
      (typeof options.subscriptions === 'string' ||
        typeof (options.subscriptions as Iterable<SubscriptionRecord>)?.[
          Symbol.iterator
        ] !== 'function')
    ) {
      throw malformed('in-memory subscriptions');
    }
    this.maxAccounts = options.maxAccounts ?? IN_MEMORY_STORE_MAX_ACCOUNTS;
    this.maxReservationsPerAccount =
      options.maxReservationsPerAccount ?? IN_MEMORY_STORE_MAX_RESERVATIONS_PER_ACCOUNT;
    for (const subscription of options.subscriptions ?? []) {
      this.seedSubscription(subscription);
    }
  }

  /** Dev/test seeding only; production records are server-written durably. */
  seedSubscription(subscription: SubscriptionRecord): void {
    if (!isRecord(subscription as unknown)) {
      throw new EntitlementQuotaStoreError('A subscription record is required.');
    }
    assertStoreUid(subscription.uid);
    // Same contract the durable adapter applies to stored records: a
    // malformed seed must not grant what Firestore would refuse.
    const record = parseSubscriptionRecord(subscription, subscription.uid);
    if (!record) {
      throw new EntitlementQuotaStoreError('A well-formed subscription record is required.');
    }
    this.subscriptions.set(record.uid, record);
  }

  async getSubscription(uid: string): Promise<SubscriptionRecord | null> {
    assertStoreUid(uid);
    const record = this.subscriptions.get(uid);
    // Re-validate on read (defence in depth) and return a copy.
    return record ? parseSubscriptionRecord(record, uid) : null;
  }

  private accountKey(uid: string, period: string): string {
    return `${uid}\n${period}`;
  }

  private getOrCreateAccount(uid: string, period: string, allowance: number | null): UsageAccount {
    // Validate before mutating an existing account: a NaN allowance would
    // make every credit comparison false and bypass quota entirely.
    assertValidAllowance(allowance);
    const key = this.accountKey(uid, period);
    const existing = this.accounts.get(key);
    if (existing) {
      // Allowance follows the latest entitlement snapshot (plan change
      // mid-period); committed/reserved history is preserved.
      existing.allowance = allowance;
      return existing;
    }
    if (this.accounts.size >= this.maxAccounts) {
      // Fail closed: evicting an account would reset its quota.
      throw new DurableStoreUnavailableError(
        'In-memory entitlement/quota store capacity reached; refusing new account.'
      );
    }
    const account = createUsageAccount(uid, period, allowance);
    this.accounts.set(key, account);
    return account;
  }

  private requireAccount(uid: string, period: string): UsageAccount {
    const account = this.accounts.get(this.accountKey(uid, period));
    if (!account) {
      throw new EntitlementQuotaStoreError('Unknown usage account for this period.');
    }
    return account;
  }

  async reserveUsage(request: UsageReservationRequest): Promise<UsageReservationResult> {
    assertStoreReservationRequest(request);
    const account = this.getOrCreateAccount(request.uid, request.period, request.allowance);
    if (
      !account.reservations[request.idempotencyKey] &&
      Object.keys(account.reservations).length >= this.maxReservationsPerAccount
    ) {
      throw new DurableStoreUnavailableError(
        'In-memory usage reservation capacity reached; refusing new reservation.'
      );
    }
    const result = reserveCredits(account, {
      idempotencyKey: request.idempotencyKey,
      feature: request.feature,
      cost: request.cost,
      ttlMs: request.ttlMs,
      now: request.now,
    });
    this.accounts.set(this.accountKey(request.uid, request.period), result.account);
    return {
      // Copy, as the durable adapter does: caller mutation of the returned
      // reservation must never rewrite stored quota state.
      reservation: { ...result.reservation },
      replayed: result.replayed,
      summary: summarizeUsage(result.account, request.now ?? new Date()),
    };
  }

  async commitUsage(
    uid: string,
    period: string,
    idempotencyKey: string,
    now: Date = new Date()
  ): Promise<UsageSummary> {
    assertStoreUid(uid);
    assertStorePeriod(period);
    assertStoreIdempotencyKey(idempotencyKey);
    assertStoreNow(now);
    const next = commitCredits(this.requireAccount(uid, period), idempotencyKey, now);
    this.accounts.set(this.accountKey(uid, period), next);
    return summarizeUsage(next, now);
  }

  async releaseUsage(
    uid: string,
    period: string,
    idempotencyKey: string,
    now: Date = new Date()
  ): Promise<UsageSummary> {
    assertStoreUid(uid);
    assertStorePeriod(period);
    assertStoreIdempotencyKey(idempotencyKey);
    assertStoreNow(now);
    const next = releaseCredits(this.requireAccount(uid, period), idempotencyKey, now);
    this.accounts.set(this.accountKey(uid, period), next);
    return summarizeUsage(next, now);
  }

  async summarizeUsage(
    uid: string,
    period: string,
    allowance: number | null,
    now: Date = new Date()
  ): Promise<UsageSummary> {
    assertStoreUid(uid);
    assertStorePeriod(period);
    assertStoreNow(now);
    assertValidAllowance(allowance);
    const account = this.accounts.get(this.accountKey(uid, period));
    if (!account) {
      return { allowance, committed: 0, reserved: 0, available: allowance };
    }
    return summarizeUsage({ ...account, allowance }, now);
  }
}

export interface ResolveStoreOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected durable adapter. Must declare durable: true. */
  durableStore?: EntitlementQuotaStore;
  /** Ops-alert dispatcher for store-unavailable failures (provider OFF). */
  alertDispatcher?: AlertDispatcher;
}

let sharedInMemoryStore: InMemoryEntitlementQuotaStore | null = null;

/**
 * Resolve the entitlement/quota store for this process.
 *
 * Production: only an injected durable adapter is accepted. Without one
 * this throws DurableStoreUnavailableError — including when
 * CLPA_DURABLE_STORE names a backend ('firestore', 'memory', ...) because
 * no live client is injected by this repo and env text must not unlock paid/AI paths.
 * Development/test: a shared in-memory store.
 */
export function resolveEntitlementQuotaStore(
  options: ResolveStoreOptions = {}
): EntitlementQuotaStore {
  try {
    return resolveEntitlementQuotaStoreInner(options);
  } catch (error) {
    if (error instanceof DurableStoreUnavailableError && isRecord(options as unknown)) {
      // Fire-and-forget: this resolver is synchronous, the helper never
      // throws, and the 503 below is unchanged. Cooldown dedupes repeats.
      void alertOnQuotaStoreFailure(
        { operation: 'entitlement-quota-resolve', error },
        options.alertDispatcher
      );
    }
    throw error;
  }
}

/**
 * Effective NODE_ENV. Falls back to process.env when the injected env
 * omits it: env:{} in a production process must never read as
 * non-production and mint the in-memory store. An explicit NODE_ENV
 * declaration still wins, preserving dev/test behaviour. Malformed
 * env refuses 503 instead of masking the process environment.
 */
function effectiveNodeEnv(env: ResolveStoreOptions['env']): string | undefined {
  if (env === undefined) return process.env.NODE_ENV;
  if (
    !isRecord(env) ||
    (env.NODE_ENV !== undefined && typeof env.NODE_ENV !== 'string') ||
    (env.CLPA_DURABLE_STORE !== undefined &&
      typeof env.CLPA_DURABLE_STORE !== 'string')
  ) {
    throw malformed('env');
  }
  return env.NODE_ENV ?? process.env.NODE_ENV;
}

/**
 * A store declaration is only trusted when kind/durable agree exactly
 * and the store methods exist: a bogus kind ('volatile') or a
 * non-boolean durable ('yes', 1) must never read as durable.
 */
function assertDurableStoreDeclaration(
  store: unknown
): asserts store is EntitlementQuotaStore {
  const candidate = store as Partial<EntitlementQuotaStore> | null;
  if (
    !isRecord(store) ||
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
    throw malformed('durable store');
  }
  if (candidate.kind !== 'durable') {
    throw new DurableStoreUnavailableError(
      'Injected entitlement/quota store is not a durable store; refusing it.'
    );
  }
}

function resolveEntitlementQuotaStoreInner(
  options: ResolveStoreOptions
): EntitlementQuotaStore {
  if (!isRecord(options as unknown)) throw malformed('options');
  if (
    options.alertDispatcher !== undefined &&
    (!isRecord(options.alertDispatcher as unknown) ||
      typeof options.alertDispatcher.dispatch !== 'function')
  ) {
    throw malformed('alert dispatcher');
  }
  const nodeEnv = effectiveNodeEnv(options.env);
  if (options.durableStore !== undefined) {
    assertDurableStoreDeclaration(options.durableStore);
    return options.durableStore;
  }
  if (nodeEnv === 'production') {
    throw new DurableStoreUnavailableError(
      'Durable entitlement/quota store is not configured; paid and AI-quota features fail closed in production. In-memory quota state is development/test only.'
    );
  }
  if (!sharedInMemoryStore) {
    sharedInMemoryStore = new InMemoryEntitlementQuotaStore();
  }
  return sharedInMemoryStore;
}

/** Test isolation: drop the shared dev/test in-memory store. */
export function resetEntitlementQuotaStoreForTests(): void {
  sharedInMemoryStore = null;
}

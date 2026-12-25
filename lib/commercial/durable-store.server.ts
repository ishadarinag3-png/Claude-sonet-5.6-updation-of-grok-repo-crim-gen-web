import {
  alertOnQuotaStoreFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';
import type { FeatureKey } from './features';
import type { SubscriptionRecord } from './entitlements';
import {
  assertValidAllowance,
  commitCredits,
  createUsageAccount,
  releaseCredits,
  reserveCredits,
  summarizeUsage,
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
const PERIOD_PATTERN = /^\d{4}-\d{2}$/;

export function assertStoreUid(uid: string): void {
  if (!uid || uid.length > UID_MAX_LENGTH) {
    throw new EntitlementQuotaStoreError('A bounded uid is required.');
  }
}

export function assertStorePeriod(period: string): void {
  if (!PERIOD_PATTERN.test(period)) {
    throw new EntitlementQuotaStoreError('Usage period must be a YYYY-MM label.');
  }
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
    this.maxAccounts = options.maxAccounts ?? IN_MEMORY_STORE_MAX_ACCOUNTS;
    this.maxReservationsPerAccount =
      options.maxReservationsPerAccount ?? IN_MEMORY_STORE_MAX_RESERVATIONS_PER_ACCOUNT;
    for (const subscription of options.subscriptions ?? []) {
      this.seedSubscription(subscription);
    }
  }

  /** Dev/test seeding only; production records are server-written durably. */
  seedSubscription(subscription: SubscriptionRecord): void {
    assertStoreUid(subscription.uid);
    this.subscriptions.set(subscription.uid, { ...subscription });
  }

  async getSubscription(uid: string): Promise<SubscriptionRecord | null> {
    assertStoreUid(uid);
    const record = this.subscriptions.get(uid);
    return record ? { ...record } : null;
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
    assertStoreUid(request.uid);
    assertStorePeriod(request.period);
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
      reservation: result.reservation,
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
    assertValidAllowance(allowance);
    const account = this.accounts.get(this.accountKey(uid, period));
    if (!account) {
      return { allowance, committed: 0, reserved: 0, available: allowance };
    }
    return summarizeUsage({ ...account, allowance }, now);
  }
}

export interface ResolveStoreOptions {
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
    if (error instanceof DurableStoreUnavailableError) {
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

function resolveEntitlementQuotaStoreInner(
  options: ResolveStoreOptions
): EntitlementQuotaStore {
  const env = options.env ?? process.env;
  if (options.durableStore) {
    if (!options.durableStore.durable || options.durableStore.kind !== 'durable') {
      throw new DurableStoreUnavailableError(
        'Injected entitlement/quota store is not a durable store; refusing it.'
      );
    }
    return options.durableStore;
  }
  if (env.NODE_ENV === 'production') {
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

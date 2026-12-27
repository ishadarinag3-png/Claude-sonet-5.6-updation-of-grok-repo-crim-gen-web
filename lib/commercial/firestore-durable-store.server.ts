import {
  assertStoreIdempotencyKey,
  assertStoreNow,
  assertStorePeriod,
  assertStoreReservationRequest,
  assertStoreUid,
  DurableStoreUnavailableError,
  EntitlementQuotaStoreError,
  parseSubscriptionRecord,
  type EntitlementQuotaStore,
  type UsageReservationRequest,
  type UsageReservationResult,
} from './durable-store.server';
import type { SubscriptionRecord } from './entitlements';
import { FEATURE_KEYS, type FeatureKey } from './features';
import {
  assertValidAllowance,
  commitCredits,
  createUsageAccount,
  isValidIsoTimestamp,
  MAX_ALLOWANCE,
  releaseCredits,
  reserveCredits,
  summarizeUsage,
  UsageLedgerError,
  USAGE_IDEMPOTENCY_KEY_PATTERN,
  type CreditReservation,
  type ReservationStatus,
  type UsageAccount,
  type UsageSummary,
} from './usage-ledger';

/**
 * Durable transactional entitlement/quota adapter (server-only).
 *
 * The adapter talks to an injected Firestore-like transaction client, never
 * to live Firebase directly: there is no Admin SDK credential, secret,
 * payment or AI activation in this module. Production use requires the
 * owner-approved server process to inject a real transactional client;
 * without injection resolveEntitlementQuotaStore still fails closed (503)
 * in production, and env text alone never enables this adapter.
 *
 * Atomicity contract required from the client: runTransaction callbacks may
 * be retried by the backend, staged writes apply only on successful commit,
 * and a throw rolls every staged write back. Each reserve/commit/release
 * reads the usage account, applies the pure usage-ledger transition and
 * writes the account back inside one transaction, preserving idempotency
 * and preventing multi-instance quota multiplication / double-charging.
 */

export interface FirestoreDocumentReferenceLike {
  readonly path: string;
}

export interface FirestoreDocumentSnapshotLike {
  readonly exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface FirestoreTransactionLike {
  get(ref: FirestoreDocumentReferenceLike): Promise<FirestoreDocumentSnapshotLike>;
  set(ref: FirestoreDocumentReferenceLike, data: Record<string, unknown>): unknown;
}

export interface FirestoreTransactionClientLike {
  /** Wrapper around a real shared transactional backend declares this. */
  readonly durable?: boolean;
  doc(path: string): FirestoreDocumentReferenceLike;
  runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T>;
  getDocument?(ref: FirestoreDocumentReferenceLike): Promise<FirestoreDocumentSnapshotLike>;
}

export interface FirestoreDurableStoreOptions {
  client: FirestoreTransactionClientLike;
  subscriptionsCollection?: string;
  usageCollection?: string;
}

const COLLECTION_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const RESERVATION_STATUSES: ReservationStatus[] = [
  'reserved',
  'committed',
  'released',
  'expired',
];

function corrupt(message: string): DurableStoreUnavailableError {
  // Corrupt durable state must never be silently reset: resetting a usage
  // account would refund quota, and inventing a subscription would grant
  // paid features. Fail closed until an operator repairs the record.
  return new DurableStoreUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseReservation(value: unknown): CreditReservation {
  if (!isRecord(value)) throw corrupt('Stored usage reservation is corrupt; failing closed.');
  // Mirror the usage-ledger clone() validation exactly: anything the
  // ledger would refuse is corrupt durable state (503 + ops alert), not
  // a ledger transition error (ai-usage maps those to 409 replay).
  if (
    typeof value.idempotencyKey !== 'string' ||
    !USAGE_IDEMPOTENCY_KEY_PATTERN.test(value.idempotencyKey) ||
    !FEATURE_KEYS.includes(value.feature as FeatureKey) ||
    !Number.isSafeInteger(value.cost) ||
    (value.cost as number) < 0 ||
    (value.cost as number) > MAX_ALLOWANCE ||
    !RESERVATION_STATUSES.includes(value.status as ReservationStatus) ||
    !isValidIsoTimestamp(value.reservedAt) ||
    !isValidIsoTimestamp(value.expiresAt) ||
    !(value.settledAt === null || isValidIsoTimestamp(value.settledAt)) ||
    (value.status === 'reserved') !== (value.settledAt === null)
  ) {
    throw corrupt('Stored usage reservation is corrupt; failing closed.');
  }
  return {
    idempotencyKey: value.idempotencyKey,
    feature: value.feature as FeatureKey,
    cost: value.cost as number,
    status: value.status as ReservationStatus,
    reservedAt: value.reservedAt,
    expiresAt: value.expiresAt,
    settledAt: value.settledAt as string | null,
  };
}

function parseUsageAccount(data: unknown, uid: string, period: string): UsageAccount {
  if (!isRecord(data) || data.uid !== uid || data.period !== period) {
    throw corrupt('Stored usage account is corrupt; failing closed.');
  }
  try {
    assertValidAllowance(data.allowance as number | null);
  } catch {
    throw corrupt('Stored usage allowance is corrupt; failing closed.');
  }
  if (!Array.isArray(data.reservations) || data.reservations.length > 100_000) {
    // Same cap the ledger clone() enforces, surfaced as corrupt (503).
    throw corrupt('Stored usage reservations are corrupt; failing closed.');
  }
  const account = createUsageAccount(uid, period, data.allowance as number | null);
  for (const raw of data.reservations) {
    const reservation = parseReservation(raw);
    if (Object.hasOwn(account.reservations, reservation.idempotencyKey)) {
      throw corrupt('Stored usage reservations contain duplicate keys; failing closed.');
    }
    account.reservations[reservation.idempotencyKey] = reservation;
  }
  return account;
}

function serializeUsageAccount(account: UsageAccount): Record<string, unknown> {
  return {
    uid: account.uid,
    period: account.period,
    allowance: account.allowance,
    // Array form preserves keys such as '__proto__' as ordinary data.
    reservations: Object.values(account.reservations).map((r) => ({ ...r })),
  };
}

export class FirestoreEntitlementQuotaStore implements EntitlementQuotaStore {
  readonly kind = 'durable' as const;
  readonly durable = true;

  private readonly client: FirestoreTransactionClientLike;
  private readonly subscriptionsCollection: string;
  private readonly usageCollection: string;

  constructor(options: FirestoreDurableStoreOptions) {
    const client = isRecord(options as unknown) ? options.client : undefined;
    // durable must be exactly true (as the webhook ledger requires):
    // wrapping an in-memory/undeclared client must not mint a store
    // that declares kind 'durable' / durable true.
    if (
      !client ||
      !isRecord(client as unknown) ||
      client.durable !== true ||
      typeof client.doc !== 'function' ||
      typeof client.runTransaction !== 'function' ||
      (client.getDocument !== undefined &&
        typeof client.getDocument !== 'function')
    ) {
      throw new DurableStoreUnavailableError(
        'A durable transactional Firestore-like client must be injected; durable entitlement/quota store is unavailable.'
      );
    }
    this.client = client;
    this.subscriptionsCollection = options.subscriptionsCollection ?? 'commercialSubscriptions';
    this.usageCollection = options.usageCollection ?? 'commercialUsageAccounts';
    for (const collection of [this.subscriptionsCollection, this.usageCollection]) {
      if (typeof collection !== 'string' || !COLLECTION_PATTERN.test(collection)) {
        throw new EntitlementQuotaStoreError('Durable store collection names must be bounded path segments.');
      }
    }
  }

  private subscriptionRef(uid: string): FirestoreDocumentReferenceLike {
    return this.client.doc(`${this.subscriptionsCollection}/${encodeURIComponent(uid)}`);
  }

  private usageRef(uid: string, period: string): FirestoreDocumentReferenceLike {
    return this.client.doc(
      `${this.usageCollection}/${period}__${encodeURIComponent(uid)}`
    );
  }

  private async transact<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    try {
      return await this.client.runTransaction(fn);
    } catch (error) {
      if (
        error instanceof UsageLedgerError ||
        error instanceof EntitlementQuotaStoreError ||
        error instanceof DurableStoreUnavailableError
      ) {
        throw error;
      }
      throw new DurableStoreUnavailableError(
        'Durable entitlement/quota transaction failed; failing closed.'
      );
    }
  }

  async getSubscription(uid: string): Promise<SubscriptionRecord | null> {
    assertStoreUid(uid);
    const ref = this.subscriptionRef(uid);
    let snapshot: FirestoreDocumentSnapshotLike;
    try {
      snapshot = this.client.getDocument
        ? await this.client.getDocument(ref)
        : await this.client.runTransaction((tx) => tx.get(ref));
    } catch {
      throw new DurableStoreUnavailableError(
        'Durable subscription lookup failed; failing closed.'
      );
    }
    if (
      !isRecord(snapshot as unknown) ||
      typeof snapshot.exists !== 'boolean' ||
      typeof snapshot.data !== 'function'
    ) {
      throw new DurableStoreUnavailableError(
        'Durable subscription lookup returned a malformed snapshot; failing closed.'
      );
    }
    if (!snapshot.exists) return null;
    // Malformed or mismatched records grant nothing (free fallback upstream).
    return parseSubscriptionRecord(snapshot.data(), uid);
  }

  async reserveUsage(request: UsageReservationRequest): Promise<UsageReservationResult> {
    assertStoreReservationRequest(request);
    assertValidAllowance(request.allowance);
    const ref = this.usageRef(request.uid, request.period);
    return this.transact(async (tx) => {
      const snapshot = await tx.get(ref);
      const account = snapshot.exists
        ? parseUsageAccount(snapshot.data(), request.uid, request.period)
        : createUsageAccount(request.uid, request.period, request.allowance);
      // Allowance follows the latest entitlement snapshot; history preserved.
      account.allowance = request.allowance;
      const result = reserveCredits(account, {
        idempotencyKey: request.idempotencyKey,
        feature: request.feature,
        cost: request.cost,
        ttlMs: request.ttlMs,
        now: request.now,
      });
      tx.set(ref, serializeUsageAccount(result.account));
      return {
        reservation: { ...result.reservation },
        replayed: result.replayed,
        summary: summarizeUsage(result.account, request.now ?? new Date()),
      };
    });
  }

  private async settle(
    uid: string,
    period: string,
    idempotencyKey: string,
    now: Date,
    settleFn: typeof commitCredits
  ): Promise<UsageSummary> {
    assertStoreUid(uid);
    assertStorePeriod(period);
    assertStoreIdempotencyKey(idempotencyKey);
    assertStoreNow(now);
    const ref = this.usageRef(uid, period);
    return this.transact(async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) {
        throw new EntitlementQuotaStoreError('Unknown usage account for this period.');
      }
      const next = settleFn(parseUsageAccount(snapshot.data(), uid, period), idempotencyKey, now);
      tx.set(ref, serializeUsageAccount(next));
      return summarizeUsage(next, now);
    });
  }

  commitUsage(
    uid: string,
    period: string,
    idempotencyKey: string,
    now: Date = new Date()
  ): Promise<UsageSummary> {
    return this.settle(uid, period, idempotencyKey, now, commitCredits);
  }

  releaseUsage(
    uid: string,
    period: string,
    idempotencyKey: string,
    now: Date = new Date()
  ): Promise<UsageSummary> {
    return this.settle(uid, period, idempotencyKey, now, releaseCredits);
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
    const ref = this.usageRef(uid, period);
    return this.transact(async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) {
        return { allowance, committed: 0, reserved: 0, available: allowance };
      }
      const account = parseUsageAccount(snapshot.data(), uid, period);
      return summarizeUsage({ ...account, allowance }, now);
    });
  }
}

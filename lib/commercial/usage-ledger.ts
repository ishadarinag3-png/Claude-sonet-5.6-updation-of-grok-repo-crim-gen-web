import type { FeatureKey } from './features';

/**
 * Usage-credit ledger (pure logic): reserve -> commit / release.
 *
 * The durable store (Firestore transactional counters + append-only events)
 * will apply these same transitions server-side. Keeping the state machine
 * pure makes idempotency and timeout behaviour testable without Firebase:
 *  - reserve before the AI call, with a caller-supplied idempotency key;
 *  - commit on success, release on failure/timeout;
 *  - replaying the same key+cost never double-charges;
 *  - expired reservations free their credits (orphan reconciliation).
 */

export type ReservationStatus = 'reserved' | 'committed' | 'released' | 'expired';

export interface CreditReservation {
  idempotencyKey: string;
  feature: FeatureKey;
  cost: number;
  status: ReservationStatus;
  reservedAt: string;
  expiresAt: string;
  settledAt: string | null;
}

export interface UsageAccount {
  uid: string;
  /** Billing period label, e.g. "2026-12". */
  period: string;
  /** Monthly allowance; null = unlimited (owner). */
  allowance: number | null;
  reservations: Record<string, CreditReservation>;
}

export class UsageLedgerError extends Error {
  readonly code:
    | 'INSUFFICIENT_CREDITS'
    | 'IDEMPOTENCY_CONFLICT'
    | 'UNKNOWN_RESERVATION'
    | 'INVALID_TRANSITION'
    | 'INVALID_COST';

  constructor(code: UsageLedgerError['code'], message: string) {
    super(message);
    this.name = 'UsageLedgerError';
    this.code = code;
  }
}

export function assertValidAllowance(allowance: number | null): void {
  if (allowance !== null && (!Number.isInteger(allowance) || allowance < 0)) {
    throw new UsageLedgerError('INVALID_COST', 'Allowance must be a non-negative integer or null.');
  }
}

export function createUsageAccount(
  uid: string,
  period: string,
  allowance: number | null
): UsageAccount {
  assertValidAllowance(allowance);
  // Null-prototype map: '__proto__'/'constructor' idempotency keys are
  // ordinary keys, never prototype access.
  return { uid, period, allowance, reservations: Object.create(null) };
}

function clone(account: UsageAccount): UsageAccount {
  return {
    ...account,
    reservations: Object.assign(
      Object.create(null),
      Object.fromEntries(
        Object.entries(account.reservations).map(([key, value]) => [key, { ...value }])
      )
    ),
  };
}

export interface UsageSummary {
  allowance: number | null;
  committed: number;
  reserved: number;
  /** null = unlimited. */
  available: number | null;
}

export function summarizeUsage(account: UsageAccount, now: Date = new Date()): UsageSummary {
  assertValidAllowance(account.allowance);
  let committed = 0;
  let reserved = 0;
  for (const reservation of Object.values(account.reservations)) {
    if (reservation.status === 'committed') committed += reservation.cost;
    if (
      reservation.status === 'reserved' &&
      Date.parse(reservation.expiresAt) > now.getTime()
    ) {
      reserved += reservation.cost;
    }
  }
  return {
    allowance: account.allowance,
    committed,
    reserved,
    available: account.allowance === null ? null : account.allowance - committed - reserved,
  };
}

export interface ReserveInput {
  idempotencyKey: string;
  feature: FeatureKey;
  cost: number;
  ttlMs?: number;
  now?: Date;
}

export interface ReserveResult {
  account: UsageAccount;
  reservation: CreditReservation;
  /** True when an existing reservation was returned without new charge. */
  replayed: boolean;
}

const DEFAULT_RESERVATION_TTL_MS = 5 * 60_000;

export function reserveCredits(account: UsageAccount, input: ReserveInput): ReserveResult {
  if (!Number.isInteger(input.cost) || input.cost < 0) {
    throw new UsageLedgerError('INVALID_COST', 'Credit cost must be a non-negative integer.');
  }
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new UsageLedgerError('IDEMPOTENCY_CONFLICT', 'A bounded idempotency key is required.');
  }
  const ttlMs = input.ttlMs ?? DEFAULT_RESERVATION_TTL_MS;
  if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 30 * 60_000) {
    // Unbounded/NaN TTLs either crash date handling or pin/free credits
    // unpredictably; reservations are short-lived by design.
    throw new UsageLedgerError('INVALID_COST', 'Reservation TTL must be between 1s and 30m.');
  }
  const now = input.now ?? new Date();
  const next = clone(account);

  // Reconcile orphans first so expired reservations free their credits.
  for (const reservation of Object.values(next.reservations)) {
    if (
      reservation.status === 'reserved' &&
      Date.parse(reservation.expiresAt) <= now.getTime()
    ) {
      reservation.status = 'expired';
      reservation.settledAt = now.toISOString();
    }
  }

  const existing = Object.hasOwn(next.reservations, input.idempotencyKey)
    ? next.reservations[input.idempotencyKey]
    : undefined;
  if (existing) {
    if (existing.cost !== input.cost || existing.feature !== input.feature) {
      throw new UsageLedgerError(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used with a different feature or cost.'
      );
    }
    if (existing.status === 'reserved' || existing.status === 'committed') {
      return { account: next, reservation: existing, replayed: true };
    }
    throw new UsageLedgerError(
      'INVALID_TRANSITION',
      `Reservation ${input.idempotencyKey} is already ${existing.status}; use a new key to retry.`
    );
  }

  const summary = summarizeUsage(next, now);
  if (summary.available !== null && input.cost > summary.available) {
    throw new UsageLedgerError(
      'INSUFFICIENT_CREDITS',
      `Insufficient AI credits: need ${input.cost}, available ${summary.available}.`
    );
  }

  const reservation: CreditReservation = {
    idempotencyKey: input.idempotencyKey,
    feature: input.feature,
    cost: input.cost,
    status: 'reserved',
    reservedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    settledAt: null,
  };
  next.reservations[input.idempotencyKey] = reservation;
  return { account: next, reservation, replayed: false };
}

function settle(
  account: UsageAccount,
  idempotencyKey: string,
  target: 'committed' | 'released',
  now: Date
): UsageAccount {
  const next = clone(account);
  const reservation = next.reservations[idempotencyKey];
  if (!reservation) {
    throw new UsageLedgerError('UNKNOWN_RESERVATION', `Unknown reservation ${idempotencyKey}.`);
  }
  if (reservation.status === target) return next; // idempotent settle
  if (reservation.status !== 'reserved') {
    throw new UsageLedgerError(
      'INVALID_TRANSITION',
      `Reservation ${idempotencyKey} is ${reservation.status} and cannot become ${target}.`
    );
  }
  if (target === 'committed' && Date.parse(reservation.expiresAt) <= now.getTime()) {
    reservation.status = 'expired';
    reservation.settledAt = now.toISOString();
    throw new UsageLedgerError(
      'INVALID_TRANSITION',
      `Reservation ${idempotencyKey} expired before commit; credits were not charged.`
    );
  }
  reservation.status = target;
  reservation.settledAt = now.toISOString();
  return next;
}

export function commitCredits(
  account: UsageAccount,
  idempotencyKey: string,
  now: Date = new Date()
): UsageAccount {
  return settle(account, idempotencyKey, 'committed', now);
}

export function releaseCredits(
  account: UsageAccount,
  idempotencyKey: string,
  now: Date = new Date()
): UsageAccount {
  return settle(account, idempotencyKey, 'released', now);
}

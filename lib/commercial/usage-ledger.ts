import { isFeatureKey, type FeatureKey } from './features';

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

// Finite allowances are bounded well below the safe-integer ceiling so
// available = allowance - committed - reserved can never round. Unlimited
// is represented by null (owner), never by a huge number.
export const MAX_ALLOWANCE = 1_000_000_000;
const MAX_RESERVATIONS = 100_000;

export function assertValidAllowance(allowance: number | null): void {
  if (
    allowance !== null &&
    (!Number.isSafeInteger(allowance) || allowance < 0 || allowance > MAX_ALLOWANCE)
  ) {
    throw new UsageLedgerError('INVALID_COST', 'Allowance must be a bounded non-negative integer or null.');
  }
}

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
// '__proto__'/'constructor' remain ordinary keys (null-prototype map).
// Exported so every store adapter enforces the identical key/period/ISO
// contract at its boundary instead of re-deriving (and drifting from) it.
export const USAGE_PERIOD_PATTERN = PERIOD_PATTERN;
export const USAGE_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/;
const KEY_PATTERN = USAGE_IDEMPOTENCY_KEY_PATTERN;
const RESERVATION_STATUSES: ReadonlySet<string> = new Set([
  'reserved', 'committed', 'released', 'expired',
]);
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
/** Strict ISO-8601-with-zone check shared by the store adapters. */
export function isValidIsoTimestamp(value: unknown): value is string {
  return validIso(value);
}
function validIso(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64 || !ISO_WITH_ZONE.test(value)) return false;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}
function validNow(now: unknown): now is Date {
  return now instanceof Date && Number.isFinite(now.getTime());
}

export function createUsageAccount(
  uid: string,
  period: string,
  allowance: number | null
): UsageAccount {
  if (typeof uid !== 'string' || uid.length === 0 || uid.length > 200 || uid.trim() !== uid) {
    throw new UsageLedgerError('INVALID_COST', 'Usage account uid must be a bounded string.');
  }
  if (typeof period !== 'string' || !PERIOD_PATTERN.test(period)) {
    throw new UsageLedgerError('INVALID_COST', 'Usage account period must be YYYY-MM.');
  }
  assertValidAllowance(allowance);
  // Null-prototype map: '__proto__'/'constructor' idempotency keys are
  // ordinary keys, never prototype access.
  return { uid, period, allowance, reservations: Object.create(null) };
}

/**
 * Validated plain snapshot of an account. Malformed reservations (bogus
 * status, negative/NaN/string cost, malformed dates, key mismatch) refuse
 * instead of inflating available credits in summaries/reserve checks.
 */
function clone(account: UsageAccount): UsageAccount {
  const snap =
    account && typeof account === 'object' ? { ...account } : null;
  if (
    !snap ||
    typeof snap.uid !== 'string' || snap.uid.length === 0 || snap.uid.length > 200 ||
    typeof snap.period !== 'string' || !PERIOD_PATTERN.test(snap.period) ||
    !snap.reservations || typeof snap.reservations !== 'object' ||
    Array.isArray(snap.reservations)
  ) {
    throw new UsageLedgerError('INVALID_COST', 'Malformed usage account.');
  }
  assertValidAllowance(snap.allowance);
  const reservationEntries = Object.entries(snap.reservations);
  if (reservationEntries.length > MAX_RESERVATIONS) {
    throw new UsageLedgerError('INVALID_COST', 'Malformed usage account: too many reservations.');
  }
  const reservations: Record<string, CreditReservation> = Object.create(null);
  for (const [key, raw] of reservationEntries) {
    const value = raw && typeof raw === 'object' ? { ...raw } : null;
    if (
      !value ||
      value.idempotencyKey !== key ||
      !KEY_PATTERN.test(key) ||
      !isFeatureKey(value.feature) ||
      !Number.isSafeInteger(value.cost) || (value.cost as number) < 0 ||
      (value.cost as number) > MAX_ALLOWANCE ||
      !RESERVATION_STATUSES.has(value.status as string) ||
      !validIso(value.reservedAt) ||
      !validIso(value.expiresAt) ||
      (value.settledAt !== null && !validIso(value.settledAt)) ||
      (value.status === 'reserved') !== (value.settledAt === null)
    ) {
      throw new UsageLedgerError('INVALID_TRANSITION', `Malformed reservation ${key}.`);
    }
    reservations[key] = value as CreditReservation;
  }
  return { uid: snap.uid, period: snap.period, allowance: snap.allowance, reservations };
}

export interface UsageSummary {
  allowance: number | null;
  committed: number;
  reserved: number;
  /** null = unlimited. */
  available: number | null;
}

export function summarizeUsage(rawAccount: UsageAccount, now: Date = new Date()): UsageSummary {
  if (!validNow(now)) {
    throw new UsageLedgerError('INVALID_COST', 'Usage summary requires a valid instant.');
  }
  const account = clone(rawAccount);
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
    // Individually-safe costs can still sum past the safe range; refuse
    // rather than reporting a rounded committed/reserved/available.
    if (!Number.isSafeInteger(committed) || !Number.isSafeInteger(reserved)) {
      throw new UsageLedgerError('INVALID_COST', 'Usage totals exceed the safe integer range.');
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

export function reserveCredits(account: UsageAccount, rawInput: ReserveInput): ReserveResult {
  const input =
    rawInput && typeof rawInput === 'object' ? { ...rawInput } : ({} as ReserveInput);
  if (!Number.isSafeInteger(input.cost) || input.cost < 0 || input.cost > MAX_ALLOWANCE) {
    throw new UsageLedgerError('INVALID_COST', 'Credit cost must be a bounded non-negative integer.');
  }
  if (!isFeatureKey(input.feature)) {
    throw new UsageLedgerError('INVALID_COST', 'Unknown feature for credit reservation.');
  }
  if (typeof input.idempotencyKey !== 'string' || !KEY_PATTERN.test(input.idempotencyKey)) {
    throw new UsageLedgerError('IDEMPOTENCY_CONFLICT', 'A bounded idempotency key is required.');
  }
  if (input.now !== undefined && !validNow(input.now)) {
    throw new UsageLedgerError('INVALID_COST', 'Reservation instant must be a valid Date.');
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
  if (typeof idempotencyKey !== 'string' || !KEY_PATTERN.test(idempotencyKey)) {
    throw new UsageLedgerError('UNKNOWN_RESERVATION', 'A bounded idempotency key is required.');
  }
  if (!validNow(now)) {
    throw new UsageLedgerError('INVALID_TRANSITION', 'Settle instant must be a valid Date.');
  }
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

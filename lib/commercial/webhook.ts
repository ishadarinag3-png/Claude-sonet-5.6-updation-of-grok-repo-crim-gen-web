import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  applyBillingEvent,
  IllegalBillingTransitionError,
  type BillingEventType,
  type BillingState,
  billingStatusGrantsAccess,
} from './billing-state-machine';

/**
 * Webhook signature + idempotency pure logic (preview/sandbox).
 *
 * Signatures are HMAC-SHA256 over the RAW request body — re-serialised JSON
 * must fail verification. No real provider secret exists in this codebase;
 * the sandbox secret is supplied by the caller from server env only.
 * Entitlement is granted only after a verified, non-duplicate webhook is
 * applied — never by a client redirect.
 */

export interface NormalizedBillingEvent {
  /** Provider event id; the idempotency key. */
  id: string;
  type: BillingEventType;
  subscriptionId: string;
  uid?: string;
  planId?: string;
  amountPaise?: number;
  currency?: string;
  createdAt?: string;
}

export function signWebhookPayload(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

/** Constant-time verification. Malformed signatures reject cleanly. */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string
): boolean {
  if (!signature || !secret) return false;
  const provided = signature.trim().toLowerCase().replace(/^sha256=/, '');
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Timestamped signature (replay window): header `t=<unixSeconds>,sha256=<hex>`
 * where the HMAC covers `${t}.${rawBody}`, so the timestamp cannot be edited
 * without breaking the signature. Verification fails closed on a missing or
 * malformed timestamp, an invalid tolerance/clock, or a timestamp outside
 * the tolerance — a captured delivery cannot be replayed indefinitely, and
 * event-id dedupe (below / durable ledger) covers replays inside the window.
 */
export const WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 300;
const WEBHOOK_SIGNATURE_TOLERANCE_MAX_SECONDS = 3600;

export function signWebhookPayloadWithTimestamp(
  rawBody: string,
  secret: string,
  timestampSeconds: number
): string {
  const t = Math.trunc(timestampSeconds);
  const hex = createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex');
  return `t=${t},sha256=${hex}`;
}

export type CheckTimestampedSignatureResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | 'MISSING_SIGNATURE'
        | 'MALFORMED_TIMESTAMP'
        | 'TIMESTAMP_OUT_OF_TOLERANCE'
        | 'INVALID_SIGNATURE'
        | 'INVALID_TOLERANCE';
    };

export function checkWebhookSignatureWithTimestamp(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  options: { nowSeconds?: number; toleranceSeconds?: number } = {}
): CheckTimestampedSignatureResult {
  const tolerance = options.toleranceSeconds ?? WEBHOOK_SIGNATURE_TOLERANCE_SECONDS;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(tolerance) ||
    tolerance <= 0 ||
    tolerance > WEBHOOK_SIGNATURE_TOLERANCE_MAX_SECONDS ||
    !Number.isFinite(nowSeconds)
  ) {
    return { ok: false, code: 'INVALID_TOLERANCE' };
  }
  if (!header || !secret) return { ok: false, code: 'MISSING_SIGNATURE' };
  let timestampRaw: string | undefined;
  let signature: string | undefined;
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === 't') timestampRaw = value;
    if (key === 'sha256') signature = value;
  }
  if (!signature) return { ok: false, code: 'MISSING_SIGNATURE' };
  if (!timestampRaw || !/^\d{1,12}$/.test(timestampRaw)) {
    return { ok: false, code: 'MALFORMED_TIMESTAMP' };
  }
  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp)) return { ok: false, code: 'MALFORMED_TIMESTAMP' };
  if (Math.abs(nowSeconds - timestamp) > tolerance) {
    return { ok: false, code: 'TIMESTAMP_OUT_OF_TOLERANCE' };
  }
  const provided = signature.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return { ok: false, code: 'INVALID_SIGNATURE' };
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b)
    ? { ok: true }
    : { ok: false, code: 'INVALID_SIGNATURE' };
}

export function verifyWebhookSignatureWithTimestamp(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  options: { nowSeconds?: number; toleranceSeconds?: number } = {}
): boolean {
  return checkWebhookSignatureWithTimestamp(rawBody, header, secret, options).ok;
}

const KNOWN_EVENT_TYPES: ReadonlySet<string> = new Set<BillingEventType>([
  'checkout.completed',
  'trial.started',
  'payment.succeeded',
  'payment.failed',
  'grace.started',
  'grace.expired',
  'subscription.cancel_scheduled',
  'subscription.cancelled',
  'subscription.expired',
  'subscription.resumed',
]);

export type ParseWebhookResult =
  | { ok: true; event: NormalizedBillingEvent }
  | {
      ok: false;
      code: 'MALFORMED_JSON' | 'MISSING_EVENT_ID' | 'UNKNOWN_EVENT_TYPE' | 'MISSING_SUBSCRIPTION_ID';
      /** Bounded identifiers for quarantine recording (unknown types). */
      eventId?: string;
      eventType?: string;
    };

/** Parse after signature verification. Unknown types ack-ignore upstream. */
export function parseBillingWebhook(rawBody: string): ParseWebhookResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, code: 'MALFORMED_JSON' };
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, code: 'MALFORMED_JSON' };
  const body = parsed as Record<string, unknown>;
  if (typeof body.id !== 'string' || body.id.length === 0 || body.id.length > 200) {
    return { ok: false, code: 'MISSING_EVENT_ID' };
  }
  if (typeof body.type !== 'string' || !KNOWN_EVENT_TYPES.has(body.type)) {
    return {
      ok: false,
      code: 'UNKNOWN_EVENT_TYPE',
      eventId: body.id,
      eventType: typeof body.type === 'string' ? body.type.slice(0, 128) : undefined,
    };
  }
  if (
    typeof body.subscriptionId !== 'string' ||
    body.subscriptionId.length === 0 ||
    body.subscriptionId.length > 200
  ) {
    return { ok: false, code: 'MISSING_SUBSCRIPTION_ID' };
  }
  return {
    ok: true,
    event: {
      id: body.id,
      type: body.type as BillingEventType,
      subscriptionId: body.subscriptionId,
      uid: typeof body.uid === 'string' && body.uid.length <= 128 ? body.uid : undefined,
      planId: typeof body.planId === 'string' && body.planId.length <= 64 ? body.planId : undefined,
      amountPaise:
        typeof body.amountPaise === 'number' &&
        Number.isInteger(body.amountPaise) &&
        body.amountPaise >= 0
          ? body.amountPaise
          : undefined,
      currency:
        typeof body.currency === 'string' && body.currency.length <= 8 ? body.currency : undefined,
      createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
    },
  };
}

export type BillingEventOutcome = 'applied' | 'duplicate' | 'rejected' | 'stale' | 'quarantined';

export interface ProcessBillingEventResult {
  outcome: BillingEventOutcome;
  state: BillingState;
  /** True only on first successful application — the sole grant point. */
  grantsEntitlement: boolean;
  /** On duplicate: outcome of the first delivery, whose result is returned. */
  priorOutcome?: Exclude<BillingEventOutcome, 'duplicate'>;
  /** On duplicate: same event id arrived with a different payload. */
  fingerprintMismatch?: boolean;
}

export interface QuarantinedWebhookEvent {
  eventId: string;
  eventType: string;
}

/** Stable payload fingerprint for same-id/different-payload detection. */
export function billingEventFingerprint(event: NormalizedBillingEvent): string {
  return JSON.stringify([event.type, event.subscriptionId, event.uid ?? null]);
}

/**
 * Idempotent event application. In production the seen-set is a Firestore
 * collection keyed by provider event id (create-if-absent); this in-memory
 * store serves sandbox/tests and pins the semantics.
 */
export class BillingEventStoreCapacityError extends Error {
  readonly status = 503;
  readonly code = 'BILLING_EVENT_STORE_FULL';
  constructor() {
    super('Billing event idempotency store capacity reached; refusing new event.');
    this.name = 'BillingEventStoreCapacityError';
  }
}

export const BILLING_EVENT_STORE_MAX_SEEN = 10_000;

export interface SeenBillingEvent {
  fingerprint: string;
  outcome: Exclude<BillingEventOutcome, 'duplicate'>;
  state: BillingState;
}

/** Serializable snapshot of BillingEventStore (see billing-state-persistence). */
export interface BillingEventStoreState {
  seen: Array<[string, SeenBillingEvent]>;
  lastAppliedAt: Array<[string, number]>;
  quarantineLog: QuarantinedWebhookEvent[];
}

/**
 * In-memory sandbox store. The durable equivalent is
 * ./webhook-ledger.server (transactional, shared across instances);
 * semantics are identical: first delivery decides, duplicates return the
 * prior result and grant nothing, unknown types are quarantined under
 * their event id so a later same-id delivery can never apply.
 */
export class BillingEventStore {
  private readonly seen = new Map<string, SeenBillingEvent>();
  private readonly lastAppliedAt = new Map<string, number>();
  private readonly quarantineLog: QuarantinedWebhookEvent[] = [];
  private readonly maxSeen: number;

  constructor(maxSeen: number = BILLING_EVENT_STORE_MAX_SEEN) {
    this.maxSeen = maxSeen;
  }

  private duplicateResult(
    prior: SeenBillingEvent,
    fingerprint: string
  ): ProcessBillingEventResult {
    return {
      outcome: 'duplicate',
      state: { ...prior.state },
      grantsEntitlement: false,
      priorOutcome: prior.outcome,
      fingerprintMismatch: prior.fingerprint !== fingerprint,
    };
  }

  private assertCapacity(): void {
    if (this.seen.size >= this.maxSeen) {
      // Fail closed rather than evicting: eviction would let a replayed
      // event apply (and grant) a second time.
      throw new BillingEventStoreCapacityError();
    }
  }

  process(event: NormalizedBillingEvent, state: BillingState): ProcessBillingEventResult {
    const fingerprint = billingEventFingerprint(event);
    const prior = this.seen.get(event.id);
    if (prior !== undefined) return this.duplicateResult(prior, fingerprint);
    this.assertCapacity();
    // Out-of-order guard: once a timestamped event has applied for this
    // subscription, an older (or undated/malformed-dated) event is stale
    // and must not resurrect or cancel newer state.
    const createdMs = event.createdAt ? Date.parse(event.createdAt) : NaN;
    const lastApplied = this.lastAppliedAt.get(event.subscriptionId);
    if (lastApplied !== undefined && !(Number.isFinite(createdMs) && createdMs >= lastApplied)) {
      this.seen.set(event.id, { fingerprint, outcome: 'stale', state: { ...state } });
      return { outcome: 'stale', state, grantsEntitlement: false };
    }
    try {
      const next = applyBillingEvent(state, event.type);
      if (Number.isFinite(createdMs)) this.lastAppliedAt.set(event.subscriptionId, createdMs);
      this.seen.set(event.id, { fingerprint, outcome: 'applied', state: { ...next } });
      return {
        outcome: 'applied',
        state: next,
        grantsEntitlement: billingStatusGrantsAccess(next.status),
      };
    } catch (error) {
      if (error instanceof IllegalBillingTransitionError) {
        this.seen.set(event.id, { fingerprint, outcome: 'rejected', state: { ...state } });
        return { outcome: 'rejected', state, grantsEntitlement: false };
      }
      throw error;
    }
  }

  /** Record an unknown-type event under its id; never grants, ack-ignore. */
  quarantine(eventId: string, eventType: string): ProcessBillingEventResult {
    const fingerprint = JSON.stringify(['quarantined', eventType]);
    const prior = this.seen.get(eventId);
    if (prior !== undefined) return this.duplicateResult(prior, fingerprint);
    this.assertCapacity();
    const state: BillingState = { status: 'incomplete', cancelAtPeriodEnd: false };
    this.seen.set(eventId, { fingerprint, outcome: 'quarantined', state: { ...state } });
    this.quarantineLog.push({ eventId, eventType });
    return { outcome: 'quarantined', state, grantsEntitlement: false };
  }

  quarantined(): QuarantinedWebhookEvent[] {
    return this.quarantineLog.map((q) => ({ ...q }));
  }

  has(eventId: string): boolean {
    return this.seen.has(eventId);
  }

  /** Deep-copied snapshot for durable state persistence; no live references. */
  exportState(): BillingEventStoreState {
    return {
      seen: [...this.seen.entries()].map(([id, seen]) => [
        id,
        { ...seen, state: { ...seen.state } },
      ]),
      lastAppliedAt: [...this.lastAppliedAt.entries()],
      quarantineLog: this.quarantined(),
    };
  }

  /**
   * Replace contents from a snapshot. Caller must validate the snapshot
   * first (billing-state-persistence does); this only swaps atomically
   * in-process so a validated restore cannot half-apply.
   */
  restoreState(state: BillingEventStoreState): void {
    this.seen.clear();
    for (const [id, seen] of state.seen) {
      this.seen.set(id, { ...seen, state: { ...seen.state } });
    }
    this.lastAppliedAt.clear();
    for (const [subscriptionId, at] of state.lastAppliedAt) {
      this.lastAppliedAt.set(subscriptionId, at);
    }
    this.quarantineLog.length = 0;
    this.quarantineLog.push(...state.quarantineLog.map((q) => ({ ...q })));
  }
}

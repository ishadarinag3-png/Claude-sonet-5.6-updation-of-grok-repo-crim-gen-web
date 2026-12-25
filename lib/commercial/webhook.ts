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
  | { ok: false; code: 'MALFORMED_JSON' | 'MISSING_EVENT_ID' | 'UNKNOWN_EVENT_TYPE' | 'MISSING_SUBSCRIPTION_ID' };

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
    return { ok: false, code: 'UNKNOWN_EVENT_TYPE' };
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

export interface ProcessBillingEventResult {
  outcome: 'applied' | 'duplicate' | 'rejected' | 'stale';
  state: BillingState;
  /** True only on first successful application — the sole grant point. */
  grantsEntitlement: boolean;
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

export class BillingEventStore {
  private readonly seen = new Map<string, string>();
  private readonly lastAppliedAt = new Map<string, number>();
  private readonly maxSeen: number;

  constructor(maxSeen: number = BILLING_EVENT_STORE_MAX_SEEN) {
    this.maxSeen = maxSeen;
  }

  process(event: NormalizedBillingEvent, state: BillingState): ProcessBillingEventResult {
    const fingerprint = JSON.stringify([event.type, event.subscriptionId, event.uid ?? null]);
    const prior = this.seen.get(event.id);
    if (prior !== undefined) {
      // Same id, same or different payload: original stands, never re-apply.
      return { outcome: 'duplicate', state, grantsEntitlement: false };
    }
    if (this.seen.size >= this.maxSeen) {
      // Fail closed rather than evicting: eviction would let a replayed
      // event apply (and grant) a second time.
      throw new BillingEventStoreCapacityError();
    }
    // Out-of-order guard: once a timestamped event has applied for this
    // subscription, an older (or undated/malformed-dated) event is stale
    // and must not resurrect or cancel newer state.
    const createdMs = event.createdAt ? Date.parse(event.createdAt) : NaN;
    const lastApplied = this.lastAppliedAt.get(event.subscriptionId);
    if (lastApplied !== undefined && !(Number.isFinite(createdMs) && createdMs >= lastApplied)) {
      this.seen.set(event.id, fingerprint);
      return { outcome: 'stale', state, grantsEntitlement: false };
    }
    this.seen.set(event.id, fingerprint);
    try {
      const next = applyBillingEvent(state, event.type);
      if (Number.isFinite(createdMs)) this.lastAppliedAt.set(event.subscriptionId, createdMs);
      return {
        outcome: 'applied',
        state: next,
        grantsEntitlement: billingStatusGrantsAccess(next.status),
      };
    } catch (error) {
      if (error instanceof IllegalBillingTransitionError) {
        return { outcome: 'rejected', state, grantsEntitlement: false };
      }
      throw error;
    }
  }

  has(eventId: string): boolean {
    return this.seen.has(eventId);
  }
}

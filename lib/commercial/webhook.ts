import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  applyBillingEvent,
  IllegalBillingTransitionError,
  isBillingEventType,
  isBillingStatus,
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

function assertSignable(rawBody: string, secret: string): void {
  if (typeof rawBody !== 'string' || typeof secret !== 'string' || secret.length === 0) {
    throw new TypeError('Webhook signing requires a string body and a non-empty string secret.');
  }
}

export function signWebhookPayload(rawBody: string, secret: string): string {
  assertSignable(rawBody, secret);
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

/** Constant-time verification. Malformed signatures reject cleanly. */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string
): boolean {
  if (typeof rawBody !== 'string' || typeof signature !== 'string' ||
      typeof secret !== 'string' || !signature || !secret) return false;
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
  assertSignable(rawBody, secret);
  if (typeof timestampSeconds !== 'number' || !Number.isSafeInteger(Math.trunc(timestampSeconds)) ||
      !Number.isFinite(timestampSeconds) || timestampSeconds < 0) {
    throw new TypeError('Webhook signing timestamp must be a finite non-negative number.');
  }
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
  const opts =
    options && typeof options === 'object' ? { ...options } : null;
  if (opts === null) return { ok: false, code: 'INVALID_TOLERANCE' };
  const tolerance = opts.toleranceSeconds ?? WEBHOOK_SIGNATURE_TOLERANCE_SECONDS;
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(tolerance) ||
    tolerance <= 0 ||
    tolerance > WEBHOOK_SIGNATURE_TOLERANCE_MAX_SECONDS ||
    !Number.isFinite(nowSeconds)
  ) {
    return { ok: false, code: 'INVALID_TOLERANCE' };
  }
  if (typeof rawBody !== 'string' || typeof header !== 'string' ||
      typeof secret !== 'string' || !header || !secret) {
    return { ok: false, code: 'MISSING_SIGNATURE' };
  }
  let timestampRaw: string | undefined;
  let signature: string | undefined;
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    // Duplicate t/sha256 parts are ambiguous (parser-differential replay
    // risk): refuse rather than last-wins.
    if (key === 't') {
      if (timestampRaw !== undefined) return { ok: false, code: 'MALFORMED_TIMESTAMP' };
      timestampRaw = value;
    }
    if (key === 'sha256') {
      if (signature !== undefined) return { ok: false, code: 'INVALID_SIGNATURE' };
      signature = value;
    }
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
      code: 'MALFORMED_JSON' | 'MISSING_EVENT_ID' | 'UNKNOWN_EVENT_TYPE' | 'MISSING_SUBSCRIPTION_ID' | 'MALFORMED_EVENT';
      /** Bounded identifiers for quarantine recording (unknown types). */
      eventId?: string;
      eventType?: string;
    };

/** Parse after signature verification. Unknown types ack-ignore upstream. */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
function validIsoMs(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64 || !ISO_WITH_ZONE.test(value)) return false;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}
function boundedId(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

export const MAX_BILLING_WEBHOOK_BODY_LENGTH = 64 * 1024;

export function parseBillingWebhook(rawBody: string): ParseWebhookResult {
  if (
    typeof rawBody !== 'string' ||
    rawBody.length > MAX_BILLING_WEBHOOK_BODY_LENGTH
  ) {
    return { ok: false, code: 'MALFORMED_JSON' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, code: 'MALFORMED_JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'MALFORMED_JSON' };
  }
  const body = parsed as Record<string, unknown>;
  if (!boundedId(body.id, 200)) {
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
  if (!boundedId(body.subscriptionId, 200)) {
    return { ok: false, code: 'MISSING_SUBSCRIPTION_ID' };
  }
  // Optional fields, when present, must be well-formed: silently dropping
  // a malformed amount/date would let a payment claim grant without the
  // ordering/amount evidence it arrived with.
  const malformed =
    (body.uid !== undefined && !boundedId(body.uid, 128)) ||
    (body.planId !== undefined && !boundedId(body.planId, 64)) ||
    (body.amountPaise !== undefined &&
      !(typeof body.amountPaise === 'number' &&
        Number.isSafeInteger(body.amountPaise) &&
        body.amountPaise >= 0)) ||
    (body.currency !== undefined &&
      !(typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency))) ||
    (body.createdAt !== undefined && !validIsoMs(body.createdAt));
  if (malformed) return { ok: false, code: 'MALFORMED_EVENT', eventId: body.id };
  return {
    ok: true,
    event: {
      id: body.id,
      type: body.type as BillingEventType,
      subscriptionId: body.subscriptionId,
      uid: body.uid as string | undefined,
      planId: body.planId as string | undefined,
      amountPaise: body.amountPaise as number | undefined,
      currency: body.currency as string | undefined,
      createdAt: body.createdAt as string | undefined,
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
  const snap = event && typeof event === 'object' ? { ...event } : ({} as NormalizedBillingEvent);
  return JSON.stringify([
    snap.type ?? null,
    snap.subscriptionId ?? null,
    snap.uid ?? null,
    snap.planId ?? null,
    snap.amountPaise ?? null,
    snap.currency ?? null,
    snap.createdAt ?? null,
  ]);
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
    if (!Number.isSafeInteger(maxSeen) || maxSeen < 1 || maxSeen > 1_000_000) {
      // NaN/string capacity would disable the fail-closed capacity check.
      throw new TypeError('BillingEventStore capacity must be a positive integer.');
    }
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
    // Snapshot event + state once and validate shape before any grant:
    // direct callers bypassing parseBillingWebhook get the same refusal.
    const ev = event && typeof event === 'object' ? { ...event } : null;
    const st =
      state && typeof state === 'object'
        ? { ...(state as unknown as Record<string, unknown>) }
        : null;
    const safeState: BillingState =
      st && isBillingStatus(st.status) && typeof st.cancelAtPeriodEnd === 'boolean'
        ? { status: st.status, cancelAtPeriodEnd: st.cancelAtPeriodEnd }
        : { status: 'incomplete', cancelAtPeriodEnd: false };
    const malformedEvent =
      !ev ||
      !boundedId(ev.id, 200) ||
      !isBillingEventType(ev.type) ||
      !boundedId(ev.subscriptionId, 200) ||
      (ev.uid !== undefined && !boundedId(ev.uid, 128)) ||
      (ev.planId !== undefined && !boundedId(ev.planId, 64)) ||
      (ev.amountPaise !== undefined &&
        !(typeof ev.amountPaise === 'number' &&
          Number.isSafeInteger(ev.amountPaise) &&
          ev.amountPaise >= 0)) ||
      (ev.currency !== undefined &&
        !(typeof ev.currency === 'string' && /^[A-Z]{3}$/.test(ev.currency)));
    const malformedCreatedAt = !!ev && ev.createdAt !== undefined && !validIsoMs(ev.createdAt);
    if (malformedEvent || !st || !isBillingStatus(st.status) ||
        typeof st.cancelAtPeriodEnd !== 'boolean') {
      // Record under a well-formed id so the same delivery cannot later
      // apply with a repaired payload; unrecordable ids just refuse.
      if (ev && boundedId(ev.id, 200) && !this.seen.has(ev.id)) {
        this.assertCapacity();
        this.seen.set(ev.id, {
          fingerprint: billingEventFingerprint(ev as NormalizedBillingEvent),
          outcome: 'rejected',
          state: { ...safeState },
        });
      } else if (ev && boundedId(ev.id, 200)) {
        return this.duplicateResult(
          this.seen.get(ev.id)!,
          billingEventFingerprint(ev as NormalizedBillingEvent)
        );
      }
      return { outcome: 'rejected', state: safeState, grantsEntitlement: false };
    }
    if (malformedCreatedAt) {
      // A malformed date can never prove freshness: stale, never applied
      // (and recorded, so a repaired redelivery is a duplicate).
      const fingerprint = billingEventFingerprint(ev as NormalizedBillingEvent);
      const prior = this.seen.get(ev!.id);
      if (prior !== undefined) return this.duplicateResult(prior, fingerprint);
      this.assertCapacity();
      this.seen.set(ev!.id, { fingerprint, outcome: 'stale', state: { ...safeState } });
      return { outcome: 'stale', state: safeState, grantsEntitlement: false };
    }
    const snapshotEvent = ev as NormalizedBillingEvent;
    const fingerprint = billingEventFingerprint(snapshotEvent);
    const prior = this.seen.get(snapshotEvent.id);
    if (prior !== undefined) return this.duplicateResult(prior, fingerprint);
    this.assertCapacity();
    // Out-of-order guard: once a timestamped event has applied for this
    // subscription, an older (or undated) event is stale and must not
    // resurrect or cancel newer state. Malformed dates were refused above.
    const createdMs = snapshotEvent.createdAt ? Date.parse(snapshotEvent.createdAt) : NaN;
    const lastApplied = this.lastAppliedAt.get(snapshotEvent.subscriptionId);
    if (lastApplied !== undefined && !(Number.isFinite(createdMs) && createdMs >= lastApplied)) {
      this.seen.set(snapshotEvent.id, { fingerprint, outcome: 'stale', state: { ...safeState } });
      return { outcome: 'stale', state: safeState, grantsEntitlement: false };
    }
    try {
      const next = applyBillingEvent(safeState, snapshotEvent.type);
      if (Number.isFinite(createdMs)) this.lastAppliedAt.set(snapshotEvent.subscriptionId, createdMs);
      this.seen.set(snapshotEvent.id, { fingerprint, outcome: 'applied', state: { ...next } });
      return {
        outcome: 'applied',
        state: next,
        grantsEntitlement: billingStatusGrantsAccess(next.status),
      };
    } catch (error) {
      if (error instanceof IllegalBillingTransitionError) {
        this.seen.set(snapshotEvent.id, { fingerprint, outcome: 'rejected', state: { ...safeState } });
        return { outcome: 'rejected', state: safeState, grantsEntitlement: false };
      }
      throw error;
    }
  }

  /** Record an unknown-type event under its id; never grants, ack-ignore. */
  quarantine(eventId: string, eventType: string): ProcessBillingEventResult {
    if (!boundedId(eventId, 200) || typeof eventType !== 'string' ||
        eventType.length === 0 || eventType.length > 128) {
      throw new TypeError('Quarantine requires a bounded event id and type.');
    }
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
   * Replace contents from a snapshot, validating every entry before the
   * swap so a malformed restore cannot half-apply or clear the seen-set.
   */
  restoreState(state: BillingEventStoreState): void {
    // Validate and build the replacement fully BEFORE swapping: clearing
    // first would leave a half-restored store whose seen-set no longer
    // blocks replays if a later entry is malformed/flipping.
    const snap = state && typeof state === 'object' ? { ...state } : null;
    if (!snap || !Array.isArray(snap.seen) || !Array.isArray(snap.lastAppliedAt) ||
        !Array.isArray(snap.quarantineLog) || snap.seen.length > this.maxSeen) {
      throw new TypeError('Malformed BillingEventStore snapshot.');
    }
    const outcomes = new Set(['applied', 'rejected', 'stale', 'quarantined']);
    const nextSeen = new Map<string, SeenBillingEvent>();
    for (const entry of [...snap.seen]) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new TypeError('Malformed seen entry.');
      const [id, rawSeen] = entry;
      const seen = rawSeen && typeof rawSeen === 'object' ? { ...rawSeen } : null;
      const seenState =
        seen?.state && typeof seen.state === 'object' ? { ...seen.state } : null;
      if (!boundedId(id, 200) || nextSeen.has(id) || !seen ||
          typeof seen.fingerprint !== 'string' || seen.fingerprint.length > 4096 ||
          !outcomes.has(seen.outcome as string) || !seenState ||
          !isBillingStatus(seenState.status) ||
          typeof seenState.cancelAtPeriodEnd !== 'boolean') {
        throw new TypeError('Malformed seen entry.');
      }
      nextSeen.set(id, {
        fingerprint: seen.fingerprint,
        outcome: seen.outcome,
        state: { status: seenState.status, cancelAtPeriodEnd: seenState.cancelAtPeriodEnd },
      });
    }
    const nextLast = new Map<string, number>();
    for (const entry of [...snap.lastAppliedAt]) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new TypeError('Malformed lastAppliedAt entry.');
      const [subscriptionId, at] = entry;
      if (!boundedId(subscriptionId, 200) || nextLast.has(subscriptionId) ||
          typeof at !== 'number' || !Number.isFinite(at)) {
        throw new TypeError('Malformed lastAppliedAt entry.');
      }
      nextLast.set(subscriptionId, at);
    }
    const nextQuarantine: QuarantinedWebhookEvent[] = [];
    for (const raw of [...snap.quarantineLog]) {
      const q = raw && typeof raw === 'object' ? { ...raw } : null;
      if (!q || !boundedId(q.eventId, 200) || typeof q.eventType !== 'string' ||
          q.eventType.length === 0 || q.eventType.length > 128) {
        throw new TypeError('Malformed quarantine entry.');
      }
      nextQuarantine.push({ eventId: q.eventId, eventType: q.eventType });
    }
    this.seen.clear();
    for (const [id, seen] of nextSeen) this.seen.set(id, seen);
    this.lastAppliedAt.clear();
    for (const [subscriptionId, at] of nextLast) this.lastAppliedAt.set(subscriptionId, at);
    this.quarantineLog.length = 0;
    this.quarantineLog.push(...nextQuarantine);
  }
}

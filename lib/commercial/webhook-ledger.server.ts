import {
  applyBillingEvent,
  billingStatusGrantsAccess,
  IllegalBillingTransitionError,
  INITIAL_BILLING_STATE,
  type BillingEventType,
  type BillingState,
  type BillingStatus,
} from './billing-state-machine';
import { DurableStoreUnavailableError } from './durable-store.server';
import type { FirestoreTransactionClientLike } from './firestore-durable-store.server';
import { resolveCommercialMode } from './plans';
import type {
  BillingEventOutcome,
  NormalizedBillingEvent,
  ProcessBillingEventResult,
} from './webhook';
import {
  alertOnWebhookFailure,
  type AlertDispatcher,
} from '../ops-alerting.server';

/**
 * Durable webhook event ledger (server-only, interface/sandbox only).
 *
 * Event-id dedupe, the subscription state transition and the recorded
 * result happen in ONE transaction over the injected Firestore-like
 * client (same boundary as ./firestore-durable-store.server): a duplicate
 * delivery — including on another instance — returns the prior recorded
 * result and grants nothing a second time; a commit failure rolls the
 * whole thing back so a provider retry can apply exactly once.
 *
 * No live client, provider SDK, secret or payment activation exists here:
 * construction refuses a non-durable client, and nothing in this repo
 * injects one. Payments remain OFF until the owner-approved server
 * process wires a real transactional backend.
 *
 * Fail-closed environment/declaration contract (mirroring
 * ./billing-coordinator.server, 956ba69): env keys omitted from the
 * declaration (env:{} included) resolve against process.env, never as
 * non-production/sandbox; malformed env/options/client/collection/
 * dispatcher declarations refuse 503 instead of TypeError or silent
 * defaults; a client kind/durable declaration must be exact (kind, when
 * declared, is 'durable' and durable is boolean true — 'in-memory' or
 * bogus kinds refuse in every environment); live/payments-enabled
 * declarations refuse, since payments are OFF and an applied event is
 * the entitlement grant point. The env and client declarations are
 * re-read on every operation, so flipping either to live/non-durable
 * after construction refuses subsequent work before any write.
 * Malformed events/quarantine inputs and corrupt snapshot/ref/result
 * shapes likewise refuse 503 without recording anything, so a later
 * valid delivery still applies exactly once.
 *
 * Ops alerting (provider OFF / no-send, lib/ops-alerting.server.ts) is
 * wired into the failure paths only: duplicate replay (critical on
 * fingerprint mismatch), unknown-type quarantine and any store /
 * corrupt-record failure. Only the coarse category plus error
 * name/code reach an alert — never event/subscription ids, UIDs or
 * amounts — repeats are cooldown-deduped, and alerting never changes
 * acceptance semantics: results and rethrows are exactly as before,
 * and a failing alert sink cannot break or open this path.
 */
export interface DurableWebhookEventLedger {
  readonly kind: 'durable';
  readonly durable: true;
  process(event: NormalizedBillingEvent): Promise<ProcessBillingEventResult>;
  quarantine(eventId: string, eventType: string): Promise<ProcessBillingEventResult>;
}

/** Transactional client; kind, when declared, must be exactly 'durable'. */
export type WebhookLedgerClient = FirestoreTransactionClientLike & {
  readonly kind?: 'durable' | 'in-memory';
};

export interface FirestoreWebhookLedgerOptions {
  client: WebhookLedgerClient;
  /** Environment declaration; keys omitted here (NODE_ENV, CLPA_*)
   * resolve against process.env, never as non-production/sandbox.
   * Live/payments-enabled declarations refuse: payments remain OFF. */
  env?: Record<string, string | undefined>;
  eventsCollection?: string;
  subscriptionsCollection?: string;
  /** Injectable for tests; defaults to the ops-alerting default dispatcher. */
  alertDispatcher?: AlertDispatcher;
}

const COLLECTION_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const BILLING_STATUSES: readonly BillingStatus[] = [
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'grace',
  'suspended',
  'cancelled',
  'expired',
];
const RECORDED_OUTCOMES: readonly Exclude<BillingEventOutcome, 'duplicate'>[] = [
  'applied',
  'rejected',
  'stale',
  'quarantined',
];

interface RecordedEvent {
  fingerprint: string;
  outcome: Exclude<BillingEventOutcome, 'duplicate'>;
  state: BillingState;
}

function corrupt(message: string): DurableStoreUnavailableError {
  // Corrupt ledger state must never be silently reset: forgetting a
  // processed event would let a replay grant entitlement a second time.
  return new DurableStoreUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Env keys this module (via resolveCommercialMode) actually reads. */
const ENV_KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_EXTERNAL_AI_ENABLED',
] as const;

/**
 * Effective env fail-closed: a malformed declaration refuses 503 instead
 * of masking process.env, and declared keys with undefined values (or
 * omitted entirely, e.g. env:{}) resolve against process.env.
 */
function effectiveEnv(
  declared: Record<string, string | undefined> | undefined,
): Record<string, string | undefined> {
  if (declared !== undefined) {
    if (!isRecord(declared)) {
      throw corrupt('Webhook ledger env declaration is malformed; failing closed.');
    }
    for (const key of ENV_KEYS) {
      const value = declared[key];
      if (value !== undefined && typeof value !== 'string') {
        throw corrupt(
          `Webhook ledger env declaration is malformed: ${key} must be a string; failing closed.`,
        );
      }
    }
  }
  const env: Record<string, string | undefined> = { ...process.env };
  if (declared) {
    for (const [key, value] of Object.entries(declared)) {
      if (value !== undefined) env[key] = value;
    }
  }
  return env;
}

function assertPaymentsOff(
  declaredEnv: Record<string, string | undefined> | undefined,
): void {
  const { mode, paymentsEnabled } = resolveCommercialMode(effectiveEnv(declaredEnv));
  if (mode === 'live' || paymentsEnabled) {
    throw corrupt(
      'Live billing mode is refused: payments remain OFF, the webhook ledger grants nothing live.',
    );
  }
}

/**
 * The injected client must be structurally sound and its kind/durable
 * declaration exact in every environment: durable boolean true, and
 * kind — when declared — exactly 'durable' (an 'in-memory' or bogus
 * kind with durable:true previously passed). Re-checked per operation.
 */
function assertClientDeclaration(client: WebhookLedgerClient): void {
  if (
    !client ||
    typeof client !== 'object' ||
    Array.isArray(client) ||
    typeof client.doc !== 'function' ||
    typeof client.runTransaction !== 'function'
  ) {
    throw corrupt(
      'Webhook event ledger requires an injected durable transactional client; refusing a malformed one.',
    );
  }
  if (client.durable !== true || (client.kind !== undefined && client.kind !== 'durable')) {
    throw corrupt(
      'Webhook event ledger requires an injected durable transactional client; refusing a non-durable one.',
    );
  }
}

const KNOWN_EVENT_TYPES: readonly BillingEventType[] = [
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
];

function boundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

/**
 * A malformed event refuses 503 and records nothing: recording it as
 * rejected/quarantined under a caller-supplied id would block the later
 * valid delivery, and applying it could grant on garbage. Unknown types
 * belong to quarantine(), never process().
 */
function assertValidEvent(event: NormalizedBillingEvent): void {
  if (
    !isRecord(event) ||
    !boundedString(event.id, 200) ||
    !boundedString(event.subscriptionId, 200) ||
    !KNOWN_EVENT_TYPES.includes(event.type) ||
    (event.createdAt !== undefined &&
      !(boundedString(event.createdAt, 128) && Number.isFinite(Date.parse(event.createdAt)))) ||
    (event.uid !== undefined &&
      !(typeof event.uid === 'string' && event.uid.length <= 128)) ||
    (event.planId !== undefined &&
      !(typeof event.planId === 'string' && event.planId.length <= 64)) ||
    (event.currency !== undefined &&
      !(typeof event.currency === 'string' && event.currency.length <= 8)) ||
    (event.amountPaise !== undefined &&
      !(Number.isSafeInteger(event.amountPaise) && event.amountPaise >= 0))
  ) {
    throw corrupt('Webhook event is malformed; refusing to record or apply it.');
  }
}

/**
 * Same-id/different-payload fingerprint. Wider than the in-memory
 * store's (./webhook billingEventFingerprint): amount, currency, plan
 * and createdAt differences are also mismatches, so a replay that
 * changes what was paid is flagged critical, never a clean duplicate.
 * A fingerprint recorded by an older build simply mismatches on replay
 * — duplicate, grants nothing: the safe direction.
 */
function ledgerEventFingerprint(event: NormalizedBillingEvent): string {
  return JSON.stringify([
    event.type,
    event.subscriptionId,
    event.uid ?? null,
    event.planId ?? null,
    event.amountPaise ?? null,
    event.currency ?? null,
    event.createdAt ?? null,
  ]);
}

function parseRecordedEvent(data: Record<string, unknown> | undefined): RecordedEvent {
  const state = isRecord(data) ? data.state : undefined;
  if (
    !isRecord(data) ||
    !boundedString(data.fingerprint, 1024) ||
    !RECORDED_OUTCOMES.includes(data.outcome as RecordedEvent['outcome']) ||
    !isRecord(state) ||
    !BILLING_STATUSES.includes(state.status as BillingStatus) ||
    typeof state.cancelAtPeriodEnd !== 'boolean'
  ) {
    throw corrupt('Stored webhook event record is corrupt; refusing to re-apply.');
  }
  return {
    fingerprint: data.fingerprint,
    outcome: data.outcome as RecordedEvent['outcome'],
    state: {
      status: state.status as BillingStatus,
      cancelAtPeriodEnd: state.cancelAtPeriodEnd,
    },
  };
}

function duplicateResult(prior: RecordedEvent, fingerprint: string): ProcessBillingEventResult {
  return {
    outcome: 'duplicate',
    state: { ...prior.state },
    grantsEntitlement: false,
    priorOutcome: prior.outcome,
    fingerprintMismatch: prior.fingerprint !== fingerprint,
  };
}

/** Firestore-safe document id: prefixed, URI-encoded, bounded. */
function docId(prefix: string, id: string): string {
  if (!boundedString(id, 200)) {
    throw corrupt('Webhook identifier is missing or oversized; refusing.');
  }
  return `${prefix}_${encodeURIComponent(id)}`;
}

type DocRef = ReturnType<FirestoreTransactionClientLike['doc']>;

/** A malformed ref from the injected client fails closed, never writes. */
function assertDocRef(ref: DocRef): DocRef {
  if (
    !ref ||
    typeof ref !== 'object' ||
    typeof (ref as { path?: unknown }).path !== 'string' ||
    !(ref as { path: string }).path
  ) {
    throw corrupt('Webhook ledger client returned a malformed document reference; refusing.');
  }
  return ref;
}

/**
 * Snapshot shape is validated before anything is read from it: a lying
 * or broken client must not turn a recorded event into "not exists"
 * (which would re-apply a replay) or crash with a TypeError.
 */
async function readSnapshot(
  tx: Parameters<Parameters<FirestoreTransactionClientLike['runTransaction']>[0]>[0],
  ref: DocRef,
): Promise<{ exists: boolean; data: Record<string, unknown> | undefined }> {
  const snap: unknown = await tx.get(ref);
  if (
    !snap ||
    typeof snap !== 'object' ||
    typeof (snap as { exists?: unknown }).exists !== 'boolean' ||
    typeof (snap as { data?: unknown }).data !== 'function'
  ) {
    throw corrupt('Webhook ledger client returned a malformed snapshot; refusing.');
  }
  const exists = (snap as { exists: boolean }).exists;
  if (!exists) return { exists: false, data: undefined };
  const data: unknown = (snap as { data: () => unknown }).data();
  if (!isRecord(data)) {
    throw corrupt('Stored webhook ledger record is corrupt; refusing to re-apply.');
  }
  return { exists: true, data };
}

/**
 * The transaction result is validated before it is returned or alerted
 * on: only an applied outcome may grant, and only per the status. A
 * malformed result throws 503; any writes that did commit dedupe the
 * provider retry, so nothing can grant twice.
 */
function assertValidResult(result: ProcessBillingEventResult): ProcessBillingEventResult {
  const outcomes: readonly BillingEventOutcome[] = [
    'applied',
    'duplicate',
    'rejected',
    'stale',
    'quarantined',
  ];
  if (
    !isRecord(result) ||
    !outcomes.includes(result.outcome) ||
    !isRecord(result.state) ||
    !BILLING_STATUSES.includes(result.state.status) ||
    typeof result.state.cancelAtPeriodEnd !== 'boolean' ||
    typeof result.grantsEntitlement !== 'boolean' ||
    (result.outcome === 'applied'
      ? result.grantsEntitlement !== billingStatusGrantsAccess(result.state.status)
      : result.grantsEntitlement !== false) ||
    (result.priorOutcome !== undefined &&
      !RECORDED_OUTCOMES.includes(result.priorOutcome)) ||
    (result.fingerprintMismatch !== undefined &&
      typeof result.fingerprintMismatch !== 'boolean')
  ) {
    throw corrupt('Webhook ledger transaction returned a malformed result; refusing it.');
  }
  return result;
}

export class FirestoreWebhookEventLedger implements DurableWebhookEventLedger {
  readonly kind = 'durable' as const;
  readonly durable = true as const;
  private readonly client: WebhookLedgerClient;
  /** Declared env, re-read per operation so flips refuse later work. */
  private readonly declaredEnv: Record<string, string | undefined> | undefined;
  private readonly eventsCollection: string;
  private readonly subscriptionsCollection: string;
  private readonly alertDispatcher?: AlertDispatcher;

  constructor(options: FirestoreWebhookLedgerOptions) {
    if (!isRecord(options)) {
      throw corrupt('Webhook ledger options are malformed; failing closed.');
    }
    this.declaredEnv = options.env;
    assertPaymentsOff(this.declaredEnv);
    assertClientDeclaration(options.client);
    this.client = options.client;
    if (
      options.alertDispatcher !== undefined &&
      (!options.alertDispatcher ||
        typeof options.alertDispatcher !== 'object' ||
        Array.isArray(options.alertDispatcher) ||
        typeof options.alertDispatcher.dispatch !== 'function')
    ) {
      throw corrupt('Webhook ledger alert dispatcher is malformed; failing closed.');
    }
    this.alertDispatcher = options.alertDispatcher;
    // null is a malformed declaration, not "use the default".
    this.eventsCollection =
      options.eventsCollection === undefined
        ? 'billingWebhookEvents'
        : options.eventsCollection;
    this.subscriptionsCollection =
      options.subscriptionsCollection === undefined
        ? 'billingSubscriptionStates'
        : options.subscriptionsCollection;
    for (const name of [this.eventsCollection, this.subscriptionsCollection]) {
      if (typeof name !== 'string' || !COLLECTION_PATTERN.test(name)) {
        throw corrupt('Invalid webhook ledger collection name.');
      }
    }
  }

  /** Env/client declarations are re-checked before every operation. */
  private assertOperational(): void {
    assertPaymentsOff(this.declaredEnv);
    assertClientDeclaration(this.client);
  }

  private eventRef(eventId: string) {
    return assertDocRef(
      this.client.doc(`${this.eventsCollection}/${docId('evt', eventId)}`),
    );
  }

  async process(event: NormalizedBillingEvent): Promise<ProcessBillingEventResult> {
    let fingerprint: string;
    let eventRef: DocRef;
    let subRef: DocRef;
    try {
      this.assertOperational();
      assertValidEvent(event);
      fingerprint = ledgerEventFingerprint(event);
      eventRef = this.eventRef(event.id);
      subRef = assertDocRef(
        this.client.doc(
          `${this.subscriptionsCollection}/${docId('sub', event.subscriptionId)}`
        ),
      );
    } catch (error) {
      await alertOnWebhookFailure(
        { category: 'ledger_store_failure', error },
        this.alertDispatcher
      );
      throw error;
    }
    let result: ProcessBillingEventResult;
    try {
      result = assertValidResult(
        await this.client.runTransaction(async (tx) => {
      const priorSnap = await readSnapshot(tx, eventRef);
      if (priorSnap.exists) {
        return duplicateResult(parseRecordedEvent(priorSnap.data), fingerprint);
      }
      const subSnap = await readSnapshot(tx, subRef);
      let state: BillingState = { ...INITIAL_BILLING_STATE };
      let lastAppliedAtMs: number | undefined;
      if (subSnap.exists) {
        const data = subSnap.data as Record<string, unknown>;
        const stored = data.state;
        if (
          !isRecord(stored) ||
          !BILLING_STATUSES.includes(stored.status as BillingStatus) ||
          typeof stored.cancelAtPeriodEnd !== 'boolean' ||
          (data.lastAppliedAtMs !== undefined &&
            (typeof data.lastAppliedAtMs !== 'number' ||
              !Number.isFinite(data.lastAppliedAtMs) ||
              data.lastAppliedAtMs < 0))
        ) {
          throw corrupt('Stored billing subscription state is corrupt; refusing event.');
        }
        state = {
          status: stored.status as BillingStatus,
          cancelAtPeriodEnd: stored.cancelAtPeriodEnd,
        };
        lastAppliedAtMs = data.lastAppliedAtMs as number | undefined;
      }
      const createdMs = event.createdAt ? Date.parse(event.createdAt) : NaN;
      // Out-of-order guard against durable last-applied (see webhook.ts).
      if (
        lastAppliedAtMs !== undefined &&
        !(Number.isFinite(createdMs) && createdMs >= lastAppliedAtMs)
      ) {
        tx.set(eventRef, {
          fingerprint,
          outcome: 'stale',
          state,
          subscriptionId: event.subscriptionId,
          type: event.type,
        });
        return { outcome: 'stale' as const, state, grantsEntitlement: false };
      }
      let next: BillingState;
      try {
        next = applyBillingEvent(state, event.type);
      } catch (error) {
        if (error instanceof IllegalBillingTransitionError) {
          tx.set(eventRef, {
            fingerprint,
            outcome: 'rejected',
            state,
            subscriptionId: event.subscriptionId,
            type: event.type,
          });
          return { outcome: 'rejected' as const, state, grantsEntitlement: false };
        }
        throw error;
      }
      tx.set(eventRef, {
        fingerprint,
        outcome: 'applied',
        state: next,
        subscriptionId: event.subscriptionId,
        type: event.type,
      });
      tx.set(subRef, {
        state: next,
        ...(Number.isFinite(createdMs)
          ? { lastAppliedAtMs: createdMs }
          : lastAppliedAtMs !== undefined
            ? { lastAppliedAtMs }
            : {}),
      });
        return {
          outcome: 'applied' as const,
          state: next,
          grantsEntitlement: billingStatusGrantsAccess(next.status),
        };
        }),
      );
    } catch (error) {
      await alertOnWebhookFailure(
        { category: 'ledger_store_failure', error },
        this.alertDispatcher
      );
      throw error;
    }
    if (result.outcome === 'duplicate') {
      await alertOnWebhookFailure(
        {
          category: result.fingerprintMismatch
            ? 'fingerprint_mismatch'
            : 'duplicate_replay',
        },
        this.alertDispatcher
      );
    }
    return result;
  }

  async quarantine(eventId: string, eventType: string): Promise<ProcessBillingEventResult> {
    let result: ProcessBillingEventResult;
    try {
      this.assertOperational();
      if (!boundedString(eventId, 200) || !boundedString(eventType, 1024)) {
        throw corrupt('Webhook quarantine input is malformed; refusing to record it.');
      }
      const fingerprint = JSON.stringify(['quarantined', eventType.slice(0, 128)]);
      const eventRef = this.eventRef(eventId);
      result = assertValidResult(
        await this.client.runTransaction(async (tx) => {
      const priorSnap = await readSnapshot(tx, eventRef);
      if (priorSnap.exists) {
        return duplicateResult(parseRecordedEvent(priorSnap.data), fingerprint);
      }
      const state: BillingState = { ...INITIAL_BILLING_STATE };
      tx.set(eventRef, {
        fingerprint,
        outcome: 'quarantined',
        state,
        type: eventType.slice(0, 128),
      });
        return { outcome: 'quarantined' as const, state, grantsEntitlement: false };
        }),
      );
    } catch (error) {
      await alertOnWebhookFailure(
        { category: 'ledger_store_failure', error },
        this.alertDispatcher
      );
      throw error;
    }
    await alertOnWebhookFailure(
      {
        category:
          result.outcome === 'duplicate' && result.fingerprintMismatch
            ? 'fingerprint_mismatch'
            : result.outcome === 'duplicate'
              ? 'duplicate_replay'
              : 'quarantined_unknown_type',
      },
      this.alertDispatcher
    );
    return result;
  }
}

import {
  applyBillingEvent,
  billingStatusGrantsAccess,
  IllegalBillingTransitionError,
  INITIAL_BILLING_STATE,
  type BillingState,
  type BillingStatus,
} from './billing-state-machine';
import { DurableStoreUnavailableError } from './durable-store.server';
import type { FirestoreTransactionClientLike } from './firestore-durable-store.server';
import {
  billingEventFingerprint,
  type BillingEventOutcome,
  type NormalizedBillingEvent,
  type ProcessBillingEventResult,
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
  readonly durable: true;
  process(event: NormalizedBillingEvent): Promise<ProcessBillingEventResult>;
  quarantine(eventId: string, eventType: string): Promise<ProcessBillingEventResult>;
}

export interface FirestoreWebhookLedgerOptions {
  client: FirestoreTransactionClientLike;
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

function parseRecordedEvent(data: Record<string, unknown> | undefined): RecordedEvent {
  const state = data?.state as Record<string, unknown> | undefined;
  if (
    !data ||
    typeof data.fingerprint !== 'string' ||
    !RECORDED_OUTCOMES.includes(data.outcome as RecordedEvent['outcome']) ||
    !state ||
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
  if (!id || id.length > 200) {
    throw corrupt('Webhook identifier is missing or oversized; refusing.');
  }
  return `${prefix}_${encodeURIComponent(id)}`;
}

export class FirestoreWebhookEventLedger implements DurableWebhookEventLedger {
  readonly durable = true as const;
  private readonly client: FirestoreTransactionClientLike;
  private readonly eventsCollection: string;
  private readonly subscriptionsCollection: string;
  private readonly alertDispatcher?: AlertDispatcher;

  constructor(options: FirestoreWebhookLedgerOptions) {
    if (!options.client || options.client.durable !== true) {
      throw new DurableStoreUnavailableError(
        'Webhook event ledger requires an injected durable transactional client; refusing a non-durable one.'
      );
    }
    this.client = options.client;
    this.alertDispatcher = options.alertDispatcher;
    this.eventsCollection = options.eventsCollection ?? 'billingWebhookEvents';
    this.subscriptionsCollection =
      options.subscriptionsCollection ?? 'billingSubscriptionStates';
    for (const name of [this.eventsCollection, this.subscriptionsCollection]) {
      if (!COLLECTION_PATTERN.test(name)) {
        throw new DurableStoreUnavailableError('Invalid webhook ledger collection name.');
      }
    }
  }

  private eventRef(eventId: string) {
    return this.client.doc(`${this.eventsCollection}/${docId('evt', eventId)}`);
  }

  async process(event: NormalizedBillingEvent): Promise<ProcessBillingEventResult> {
    const fingerprint = billingEventFingerprint(event);
    let eventRef: ReturnType<FirestoreTransactionClientLike['doc']>;
    let subRef: ReturnType<FirestoreTransactionClientLike['doc']>;
    try {
      eventRef = this.eventRef(event.id);
      subRef = this.client.doc(
        `${this.subscriptionsCollection}/${docId('sub', event.subscriptionId)}`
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
      result = await this.client.runTransaction(async (tx) => {
      const priorSnap = await tx.get(eventRef);
      if (priorSnap.exists) {
        return duplicateResult(parseRecordedEvent(priorSnap.data()), fingerprint);
      }
      const subSnap = await tx.get(subRef);
      let state: BillingState = { ...INITIAL_BILLING_STATE };
      let lastAppliedAtMs: number | undefined;
      if (subSnap.exists) {
        const data = subSnap.data();
        const stored = data?.state as Record<string, unknown> | undefined;
        if (
          !stored ||
          !BILLING_STATUSES.includes(stored.status as BillingStatus) ||
          typeof stored.cancelAtPeriodEnd !== 'boolean' ||
          (data?.lastAppliedAtMs !== undefined &&
            (typeof data.lastAppliedAtMs !== 'number' || !Number.isFinite(data.lastAppliedAtMs)))
        ) {
          throw corrupt('Stored billing subscription state is corrupt; refusing event.');
        }
        state = {
          status: stored.status as BillingStatus,
          cancelAtPeriodEnd: stored.cancelAtPeriodEnd,
        };
        lastAppliedAtMs = data?.lastAppliedAtMs as number | undefined;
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
      });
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
    const fingerprint = JSON.stringify(['quarantined', eventType.slice(0, 128)]);
    let result: ProcessBillingEventResult;
    try {
      const eventRef = this.eventRef(eventId);
      result = await this.client.runTransaction(async (tx) => {
      const priorSnap = await tx.get(eventRef);
      if (priorSnap.exists) {
        return duplicateResult(parseRecordedEvent(priorSnap.data()), fingerprint);
      }
      const state: BillingState = { ...INITIAL_BILLING_STATE };
      tx.set(eventRef, {
        fingerprint,
        outcome: 'quarantined',
        state,
        type: eventType.slice(0, 128),
      });
        return { outcome: 'quarantined' as const, state, grantsEntitlement: false };
      });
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

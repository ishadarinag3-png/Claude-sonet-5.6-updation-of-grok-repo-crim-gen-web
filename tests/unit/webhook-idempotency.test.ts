import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingEventStore,
  BillingEventStoreCapacityError,
  checkWebhookSignatureWithTimestamp,
  parseBillingWebhook,
  signWebhookPayloadWithTimestamp,
  verifyWebhookSignatureWithTimestamp,
  WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
} from '../../lib/commercial/webhook';
import { INITIAL_BILLING_STATE } from '../../lib/commercial/billing-state-machine';
import { DurableStoreUnavailableError } from '../../lib/commercial/durable-store.server';
import type {
  FirestoreDocumentReferenceLike,
  FirestoreTransactionClientLike,
  FirestoreTransactionLike,
} from '../../lib/commercial/firestore-durable-store.server';
import { FirestoreWebhookEventLedger } from '../../lib/commercial/webhook-ledger.server';

const SECRET = 'sandbox-test-secret';
const NOW_S = 1_767_225_600; // fixed instant; no wall-clock dependence

type DocData = Record<string, unknown>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Serialised, staged-write mock: the atomicity contract a real client owes. */
class MockFirestore implements FirestoreTransactionClientLike {
  readonly durable = true;
  docs = new Map<string, DocData>();
  failNextCommit = false;
  private queue: Promise<unknown> = Promise.resolve();
  doc(path: string): FirestoreDocumentReferenceLike {
    return { path };
  }
  runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const staged = new Map<string, DocData>();
      const tx: FirestoreTransactionLike = {
        get: async (ref) => {
          const data = staged.get(ref.path) ?? this.docs.get(ref.path);
          return { exists: data !== undefined, data: () => (data === undefined ? undefined : clone(data)) };
        },
        set: (ref, data) => staged.set(ref.path, clone(data)),
      };
      const result = await fn(tx);
      if (this.failNextCommit) {
        this.failNextCommit = false;
        throw new Error('mock commit failure');
      }
      for (const [p, d] of staged) this.docs.set(p, d);
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

describe('webhook signature timestamp tolerance (replay window, fail-closed)', () => {
  const raw = JSON.stringify({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' });

  it('accepts a fresh timestamped signature, including at the tolerance boundary', () => {
    const header = signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S);
    assert.equal(verifyWebhookSignatureWithTimestamp(raw, header, SECRET, { nowSeconds: NOW_S }), true);
    const edge = signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S - WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
    assert.equal(verifyWebhookSignatureWithTimestamp(raw, edge, SECRET, { nowSeconds: NOW_S }), true);
  });

  it('rejects stale and far-future timestamps even with a valid HMAC', () => {
    for (const t of [NOW_S - WEBHOOK_SIGNATURE_TOLERANCE_SECONDS - 1, NOW_S + WEBHOOK_SIGNATURE_TOLERANCE_SECONDS + 1]) {
      const header = signWebhookPayloadWithTimestamp(raw, SECRET, t);
      assert.deepEqual(checkWebhookSignatureWithTimestamp(raw, header, SECRET, { nowSeconds: NOW_S }), {
        ok: false,
        code: 'TIMESTAMP_OUT_OF_TOLERANCE',
      });
    }
  });

  it('timestamp is inside the signed payload: editing t breaks the signature', () => {
    const header = signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S - 10_000);
    const forged = header.replace(`t=${NOW_S - 10_000}`, `t=${NOW_S}`);
    assert.equal(verifyWebhookSignatureWithTimestamp(raw, forged, SECRET, { nowSeconds: NOW_S }), false);
    assert.equal(
      verifyWebhookSignatureWithTimestamp(raw.replace('s1', 's2'), signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S), SECRET, { nowSeconds: NOW_S }),
      false
    );
  });

  it('missing/malformed timestamp or header fails closed', () => {
    const good = signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S);
    for (const bad of [null, undefined, '', 'sha256=' + 'a'.repeat(64), `t=abc,${good.split(',')[1]}`, `t=${NOW_S}.5,${good.split(',')[1]}`, `t=-1,${good.split(',')[1]}`, `t=${NOW_S}`]) {
      assert.equal(verifyWebhookSignatureWithTimestamp(raw, bad, SECRET, { nowSeconds: NOW_S }), false, String(bad));
    }
    assert.equal(verifyWebhookSignatureWithTimestamp(raw, good, '', { nowSeconds: NOW_S }), false);
  });

  it('invalid tolerance or clock fails closed (never unlimited replay)', () => {
    const header = signWebhookPayloadWithTimestamp(raw, SECRET, NOW_S - 10_000);
    for (const toleranceSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 86_400]) {
      assert.equal(
        verifyWebhookSignatureWithTimestamp(raw, header, SECRET, { nowSeconds: NOW_S, toleranceSeconds }),
        false,
        String(toleranceSeconds)
      );
    }
    assert.equal(verifyWebhookSignatureWithTimestamp(raw, header, SECRET, { nowSeconds: Number.NaN }), false);
  });
});

describe('duplicate delivery returns the prior result, grants nothing twice', () => {
  it('prior applied result is returned verbatim after later state moved on', () => {
    const store = new BillingEventStore();
    const first = store.process(
      { id: 'e1', type: 'checkout.completed', subscriptionId: 's1', createdAt: '2026-12-25T01:00:00Z' },
      { ...INITIAL_BILLING_STATE }
    );
    assert.equal(first.grantsEntitlement, true);
    const cancelled = store.process(
      { id: 'e2', type: 'subscription.cancelled', subscriptionId: 's1', createdAt: '2026-12-25T02:00:00Z' },
      first.state
    );
    assert.equal(cancelled.state.status, 'cancelled');
    const replay = store.process(
      { id: 'e1', type: 'checkout.completed', subscriptionId: 's1', createdAt: '2026-12-25T01:00:00Z' },
      cancelled.state
    );
    assert.equal(replay.outcome, 'duplicate');
    assert.equal(replay.priorOutcome, 'applied');
    assert.equal(replay.state.status, 'active', 'prior result, not current state');
    assert.equal(replay.grantsEntitlement, false, 'no second grant');
    assert.equal(replay.fingerprintMismatch, false);
  });

  it('same id with a different payload is flagged as fingerprint mismatch', () => {
    const store = new BillingEventStore();
    store.process({ id: 'e1', type: 'checkout.completed', subscriptionId: 's1' }, { ...INITIAL_BILLING_STATE });
    const replay = store.process(
      { id: 'e1', type: 'payment.failed', subscriptionId: 's1' },
      { status: 'active', cancelAtPeriodEnd: false }
    );
    assert.equal(replay.outcome, 'duplicate');
    assert.equal(replay.fingerprintMismatch, true);
    assert.equal(replay.grantsEntitlement, false);
  });

  it('duplicate of a rejected event returns prior rejected result', () => {
    const store = new BillingEventStore();
    const rejected = store.process({ id: 'e9', type: 'grace.expired', subscriptionId: 's1' }, { ...INITIAL_BILLING_STATE });
    assert.equal(rejected.outcome, 'rejected');
    const replay = store.process({ id: 'e9', type: 'grace.expired', subscriptionId: 's1' }, rejected.state);
    assert.equal(replay.outcome, 'duplicate');
    assert.equal(replay.priorOutcome, 'rejected');
    assert.equal(replay.grantsEntitlement, false);
  });
});

describe('unknown event type quarantine', () => {
  it('parse surfaces bounded id/type for quarantine', () => {
    const parsed = parseBillingWebhook('{"id":"evt_u","type":"provider.future_event","subscriptionId":"s1"}');
    assert.equal(parsed.ok, false);
    if (!parsed.ok) {
      assert.equal(parsed.code, 'UNKNOWN_EVENT_TYPE');
      assert.equal(parsed.eventId, 'evt_u');
      assert.equal(parsed.eventType, 'provider.future_event');
    }
  });

  it('quarantine is idempotent, recorded, and blocks later same-id application', () => {
    const store = new BillingEventStore();
    const q1 = store.quarantine('evt_u', 'provider.future_event');
    assert.equal(q1.outcome, 'quarantined');
    assert.equal(q1.grantsEntitlement, false);
    const q2 = store.quarantine('evt_u', 'provider.future_event');
    assert.equal(q2.outcome, 'duplicate');
    assert.equal(q2.priorOutcome, 'quarantined');
    assert.deepEqual(store.quarantined(), [{ eventId: 'evt_u', eventType: 'provider.future_event' }]);
    const later = store.process(
      { id: 'evt_u', type: 'checkout.completed', subscriptionId: 's1' },
      { ...INITIAL_BILLING_STATE }
    );
    assert.equal(later.outcome, 'duplicate');
    assert.equal(later.priorOutcome, 'quarantined');
    assert.equal(later.grantsEntitlement, false);
  });

  it('quarantine capacity fails closed instead of evicting', () => {
    const store = new BillingEventStore(1);
    store.quarantine('a', 'x.y');
    assert.throws(() => store.quarantine('b', 'x.y'), BillingEventStoreCapacityError);
  });
});

describe('durable webhook ledger (transactional boundary, sandbox/interface only)', () => {
  it('refuses a non-durable client', () => {
    const client = new MockFirestore();
    Object.defineProperty(client, 'durable', { value: false });
    assert.throws(
      () => new FirestoreWebhookEventLedger({ client }),
      (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
    );
  });

  it('applies once across instances sharing the backend; duplicate returns prior result', async () => {
    const backend = new MockFirestore();
    const a = new FirestoreWebhookEventLedger({ client: backend });
    const b = new FirestoreWebhookEventLedger({ client: backend });
    const event = { id: 'evt_1', type: 'checkout.completed' as const, subscriptionId: 's1', uid: 'u1', createdAt: '2026-12-25T01:00:00Z' };
    const first = await a.process(event);
    assert.equal(first.outcome, 'applied');
    assert.equal(first.state.status, 'active');
    assert.equal(first.grantsEntitlement, true);
    const dup = await b.process(event);
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.priorOutcome, 'applied');
    assert.equal(dup.state.status, 'active');
    assert.equal(dup.grantsEntitlement, false);
  });

  it('out-of-order event is stale against durable last-applied; state untouched', async () => {
    const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    await ledger.process({ id: 'e2', type: 'checkout.completed', subscriptionId: 's1', createdAt: '2026-12-25T02:00:00Z' });
    const stale = await ledger.process({ id: 'e1', type: 'subscription.cancelled', subscriptionId: 's1', createdAt: '2026-12-25T01:00:00Z' });
    assert.equal(stale.outcome, 'stale');
    assert.equal(stale.state.status, 'active');
    assert.equal(stale.grantsEntitlement, false);
    const dupStale = await ledger.process({ id: 'e1', type: 'subscription.cancelled', subscriptionId: 's1', createdAt: '2026-12-25T01:00:00Z' });
    assert.equal(dupStale.outcome, 'duplicate');
    assert.equal(dupStale.priorOutcome, 'stale');
  });

  it('illegal transition is recorded rejected; redelivery is duplicate, never applied', async () => {
    const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    const rejected = await ledger.process({ id: 'e9', type: 'grace.expired', subscriptionId: 's1' });
    assert.equal(rejected.outcome, 'rejected');
    const dup = await ledger.process({ id: 'e9', type: 'grace.expired', subscriptionId: 's1' });
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.priorOutcome, 'rejected');
    assert.equal(dup.grantsEntitlement, false);
  });

  it('unknown type quarantined durably; same id later known type cannot apply', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend });
    const q = await ledger.quarantine('evt_u', 'provider.future_event');
    assert.equal(q.outcome, 'quarantined');
    assert.equal(q.grantsEntitlement, false);
    const later = await new FirestoreWebhookEventLedger({ client: backend }).process({
      id: 'evt_u',
      type: 'checkout.completed',
      subscriptionId: 's1',
    });
    assert.equal(later.outcome, 'duplicate');
    assert.equal(later.priorOutcome, 'quarantined');
    assert.equal(later.grantsEntitlement, false);
  });

  it('commit failure rolls back: retry after failure applies exactly once', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend });
    backend.failNextCommit = true;
    await assert.rejects(() => ledger.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' }));
    const retry = await ledger.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' });
    assert.equal(retry.outcome, 'applied');
    const dup = await ledger.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' });
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.grantsEntitlement, false);
  });

  it('corrupt stored event record fails closed, never silently re-applies', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend });
    await ledger.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' });
    for (const [path, data] of backend.docs) {
      if (path.includes('evt_1')) backend.docs.set(path, { ...data, outcome: 'applied', state: { status: 'bogus' } });
    }
    await assert.rejects(
      () => ledger.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' }),
      (e: unknown) => e instanceof DurableStoreUnavailableError
    );
  });

  it('concurrent duplicate deliveries grant at most once', async () => {
    const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    const event = { id: 'evt_c', type: 'checkout.completed' as const, subscriptionId: 's1' };
    const results = await Promise.all([ledger.process(event), ledger.process(event), ledger.process(event)]);
    assert.equal(results.filter((r) => r.outcome === 'applied').length, 1);
    assert.equal(results.filter((r) => r.grantsEntitlement).length, 1);
  });
});

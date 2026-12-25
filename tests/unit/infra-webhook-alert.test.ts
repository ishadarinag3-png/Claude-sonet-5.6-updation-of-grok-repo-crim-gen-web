import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  alertOnWebhookFailure,
  buildWebhookFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
  type WebhookFailureCategory,
} from '../../lib/ops-alerting.server';
import { DurableStoreUnavailableError } from '../../lib/commercial/durable-store.server';
import type {
  FirestoreDocumentReferenceLike,
  FirestoreTransactionClientLike,
  FirestoreTransactionLike,
} from '../../lib/commercial/firestore-durable-store.server';
import { FirestoreWebhookEventLedger } from '../../lib/commercial/webhook-ledger.server';

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

type DocData = Record<string, unknown>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Minimal staged-write mock, mirroring webhook-idempotency.test.ts. */
class MockFirestore implements FirestoreTransactionClientLike {
  readonly durable = true;
  docs = new Map<string, DocData>();
  failNextCommit = false;
  failWith: Error | null = null;
  doc(path: string): FirestoreDocumentReferenceLike {
    return { path };
  }
  async runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    if (this.failWith) throw this.failWith;
    const staged = new Map<string, DocData>();
    const tx: FirestoreTransactionLike = {
      get: async (ref) => {
        const data = staged.get(ref.path) ?? this.docs.get(ref.path);
        return {
          exists: data !== undefined,
          data: () => (data === undefined ? undefined : clone(data)),
        };
      },
      set: (ref, data) => staged.set(ref.path, clone(data)),
    };
    const result = await fn(tx);
    if (this.failNextCommit) {
      this.failNextCommit = false;
      throw new Error('mock commit failure for person@example.com evt_secret_1');
    }
    for (const [p, d] of staged) this.docs.set(p, d);
    return result;
  }
}

const event = {
  id: 'evt_secret_1',
  type: 'checkout.completed' as const,
  subscriptionId: 'sub_secret_1',
  uid: 'u-secret-1',
  amountPaise: 49900,
  createdAt: '2026-12-25T01:00:00Z',
};

describe('webhook failure alerting (provider OFF, fail-closed)', () => {
  it('helper records warning signature alert, category only, cooldown-deduped', async () => {
    const { sink, alertDispatcher } = harness();
    const first = await alertOnWebhookFailure(
      { category: 'signature_rejected' },
      alertDispatcher
    );
    assert.equal(first?.status, 'recorded');
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'webhook_failure');
    assert.equal(record.severity, 'warning');
    assert.deepEqual(record.routes, ['ops']);
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
    assert.equal(record.dedupeKey, 'webhook:signature_rejected');
    assert.deepEqual(record.context, { category: 'signature_rejected' });

    const repeat = await alertOnWebhookFailure(
      { category: 'signature_rejected' },
      alertDispatcher
    );
    assert.equal(repeat?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);

    const other = await alertOnWebhookFailure(
      { category: 'quarantined_unknown_type' },
      alertDispatcher
    );
    assert.equal(other?.status, 'recorded');
    assert.equal(sink.records.length, 2);
  });

  it('critical categories route to ops+owner; error is name/code only', async () => {
    const { sink, alertDispatcher } = harness();
    const error = new DurableStoreUnavailableError(
      'ledger down for person@example.com evt_secret_1 sha256=deadbeef amount=49900'
    );
    const result = await alertOnWebhookFailure(
      { category: 'ledger_store_failure', error },
      alertDispatcher
    );
    assert.equal(result?.status, 'recorded');
    const record = sink.records[0];
    assert.equal(record.severity, 'critical');
    assert.deepEqual(record.routes, ['ops', 'owner']);
    const serialized = JSON.stringify(record);
    assert.doesNotMatch(
      serialized,
      /person@example\.com|evt_secret_1|deadbeef|49900|ledger down/
    );
    assert.match(serialized, /DurableStoreUnavailableError/);
    assert.match(serialized, /DURABLE_STORE_UNAVAILABLE/);

    for (const category of ['fingerprint_mismatch', 'event_store_capacity'] as const) {
      const built = buildWebhookFailureAlert({ category });
      assert.equal(built.severity, 'critical', category);
      assert.equal(built.dedupeKey, `webhook:${category}`);
      assert.deepEqual(built.context, { category });
    }
    for (const category of ['duplicate_replay', 'quarantined_unknown_type'] as const) {
      assert.equal(buildWebhookFailureAlert({ category }).severity, 'warning', category);
    }
  });

  it('unknown runtime category is bucketed unclassified, never echoed', async () => {
    const { sink, alertDispatcher } = harness();
    await alertOnWebhookFailure(
      { category: 'person@example.com' as WebhookFailureCategory },
      alertDispatcher
    );
    assert.equal(sink.records[0].dedupeKey, 'webhook:unclassified');
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com/);
  });

  it('helper never throws, even when the dispatcher throws; non-Error dropped', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down for person@example.com');
      },
    };
    assert.equal(
      await alertOnWebhookFailure({ category: 'signature_rejected' }, throwing),
      null
    );
    const { sink, alertDispatcher } = harness();
    await alertOnWebhookFailure(
      { category: 'ledger_store_failure', error: 'raw secret person@example.com' },
      alertDispatcher
    );
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com|raw secret/);
  });

  it('no local sink means fail-closed no-send even if env names a provider', async () => {
    const dispatcher = createAlertDispatcher({
      env: { CLPA_ALERT_PROVIDER: 'pagerduty' },
    });
    const result = await alertOnWebhookFailure(
      { category: 'signature_rejected' },
      dispatcher
    );
    assert.equal(result?.status, 'no_send_provider_off');
    assert.equal(result?.record.provider, 'off');
    assert.equal(result?.record.externalSendingEnabled, false);
  });

  it('ledger: applied event does not alert; duplicate replay alerts, grants nothing', async () => {
    const { sink, alertDispatcher } = harness();
    const ledger = new FirestoreWebhookEventLedger({
      client: new MockFirestore(),
      alertDispatcher,
    });
    const first = await ledger.process(event);
    assert.equal(first.outcome, 'applied');
    assert.equal(first.grantsEntitlement, true);
    assert.equal(sink.records.length, 0);

    const dup = await ledger.process(event);
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.grantsEntitlement, false);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'webhook:duplicate_replay');
    assert.equal(sink.records[0].severity, 'warning');
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /evt_secret_1|sub_secret_1|u-secret-1|49900/
    );
  });

  it('ledger: same id different payload is critical fingerprint_mismatch', async () => {
    const { sink, alertDispatcher } = harness();
    const ledger = new FirestoreWebhookEventLedger({
      client: new MockFirestore(),
      alertDispatcher,
    });
    await ledger.process(event);
    const dup = await ledger.process({ ...event, uid: 'u-other-2' });
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.fingerprintMismatch, true);
    assert.equal(dup.grantsEntitlement, false);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'webhook:fingerprint_mismatch');
    assert.equal(sink.records[0].severity, 'critical');
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /u-secret-1|u-other-2|evt_secret_1/);
  });

  it('ledger: quarantine alerts and still grants nothing', async () => {
    const { sink, alertDispatcher } = harness();
    const ledger = new FirestoreWebhookEventLedger({
      client: new MockFirestore(),
      alertDispatcher,
    });
    const q = await ledger.quarantine('evt_secret_1', 'provider.future_event');
    assert.equal(q.outcome, 'quarantined');
    assert.equal(q.grantsEntitlement, false);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'webhook:quarantined_unknown_type');
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /evt_secret_1|provider\.future_event/
    );
  });

  it('ledger: store failure alerts critical, rethrows unchanged, retry applies once', async () => {
    const { sink, alertDispatcher } = harness();
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend, alertDispatcher });
    backend.failNextCommit = true;
    await assert.rejects(() => ledger.process(event), /mock commit failure/);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'webhook:ledger_store_failure');
    assert.equal(sink.records[0].severity, 'critical');
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com|evt_secret_1/);

    const retry = await ledger.process(event);
    assert.equal(retry.outcome, 'applied');
    assert.equal(sink.records.length, 1);
  });

  it('ledger: corrupt record alerts and still fails closed', async () => {
    const { sink, alertDispatcher } = harness();
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend, alertDispatcher });
    await ledger.process(event);
    for (const [path, data] of backend.docs) {
      if (path.includes('evt_secret_1')) {
        backend.docs.set(path, { ...data, outcome: 'applied', state: { status: 'bogus' } });
      }
    }
    await assert.rejects(
      () => ledger.process(event),
      (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'webhook:ledger_store_failure');
  });

  it('ledger: throwing alert sink never changes acceptance semantics', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('sink down');
      },
    };
    const ledger = new FirestoreWebhookEventLedger({
      client: new MockFirestore(),
      alertDispatcher: throwing,
    });
    const first = await ledger.process(event);
    assert.equal(first.outcome, 'applied');
    const dup = await ledger.process(event);
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.grantsEntitlement, false);
    const q = await ledger.quarantine('evt_q', 'provider.future_event');
    assert.equal(q.outcome, 'quarantined');
  });

  it('webhook route wires alerting without changing response semantics', () => {
    const route = read('app/api/billing/webhook/route.ts');
    assert.match(route, /alertOnWebhookFailure/);
    assert.match(route, /category: 'signature_rejected'/);
    assert.match(route, /'quarantined_unknown_type'/);
    assert.match(route, /'duplicate_replay'/);
    assert.match(route, /'fingerprint_mismatch'/);
    assert.match(route, /category: 'event_store_capacity'/);
    // Acceptance semantics untouched: same codes/statuses as before.
    assert.match(route, /INVALID_SIGNATURE' \}, \{ status: 400 \}/);
    assert.match(route, /PAYMENTS_DISABLED/);
    assert.match(route, /entitlementGranted: false/);
    // No payload/signature/identity material passed to the alert helper.
    assert.doesNotMatch(
      route,
      /alertOnWebhookFailure\(\{[^}]*\b(rawBody|signature|eventId|subscriptionId|amountPaise)\b/
    );
  });
});

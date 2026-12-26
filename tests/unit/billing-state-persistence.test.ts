import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSandboxBillingCoordinator,
  type SandboxBillingCoordinator,
  type SandboxInvoiceTemplate,
} from '../../lib/commercial/billing-coordinator.server';
import {
  InMemoryBillingStateStore,
  billingStateChecksum,
  type BillingStateStore,
} from '../../lib/commercial/billing-state-persistence.server';
import {
  InMemoryInvoiceSequenceStore,
  createInvoiceSequenceAllocator,
  type InvoiceSequenceAllocator,
} from '../../lib/commercial/invoice-sequence.server';
import type { NormalizedBillingEvent } from '../../lib/commercial/webhook';

const CREATED = '2026-12-25T10:00:00.000Z';
const ISSUED = '2026-12-25T11:00:00.000Z';
const PAID = '2026-12-26T09:00:00.000Z';
const LATER = '2026-12-27T09:00:00.000Z';
const SAVED = '2026-12-28T09:00:00.000Z';
const KEY = 'sandbox-billing-state';

function template(over: Partial<SandboxInvoiceTemplate> = {}): SandboxInvoiceTemplate {
  return {
    supplierStateCode: '03',
    placeOfSupplyStateCode: '03',
    buyerLabel: 'Sandbox Buyer',
    createdAt: CREATED,
    issuedAt: ISSUED,
    paidAt: PAID,
    lines: [
      { description: 'Advocate plan (sandbox)', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 },
    ],
    ...over,
  };
}

function event(over: Partial<NormalizedBillingEvent> = {}): NormalizedBillingEvent {
  return {
    id: 'evt_1',
    type: 'checkout.completed',
    subscriptionId: 'sandbox_sub_1',
    createdAt: PAID,
    ...over,
  };
}

function makeCoordinator(
  allocator: InvoiceSequenceAllocator,
  env: Record<string, string | undefined> = { NODE_ENV: 'test' },
): SandboxBillingCoordinator {
  return createSandboxBillingCoordinator({ env, sequenceAllocator: allocator });
}

function makeAllocator(): InvoiceSequenceAllocator {
  return createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), {
    env: { NODE_ENV: 'test' },
  });
}

/** Production coordinators refuse a non-durable allocator declaration. */
function makeDurableAllocator(): InvoiceSequenceAllocator {
  const inner = new InMemoryInvoiceSequenceStore();
  return createInvoiceSequenceAllocator(
    {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
    },
    { env: { NODE_ENV: 'production' } },
  );
}

/** Coordinator with a paid invoice, a second issued invoice and a refund. */
async function populated() {
  const allocator = makeAllocator();
  const coordinator = makeCoordinator(allocator);
  const checkout = await coordinator.handleBillingEvent(event(), template());
  assert.equal(checkout.outcome, 'applied');
  const refund = await coordinator.requestRefund({
    subscriptionId: 'sandbox_sub_1',
    idempotencyKey: 'refund-key-0001',
    reason: 'Sandbox partial refund',
    createdAt: LATER,
    mode: 'partial',
    amountPaise: 10000,
  });
  const issued = await coordinator.issueInvoice({
    subscriptionId: 'sandbox_sub_1',
    idempotencyKey: 'issue-key-0001',
    invoice: template({ createdAt: LATER, issuedAt: LATER }),
  });
  return { allocator, coordinator, checkout, refund, issued };
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.equal((err as { code?: string }).code, code, `expected ${code}, got ${String(err)}`);
    return true;
  });
}

describe('billing state persistence: round-trip + idempotency across restore', () => {
  it('saves a versioned checksummed envelope and restores identical state', async () => {
    const { allocator, coordinator } = await populated();
    const store = new InMemoryBillingStateStore();
    const saved = await coordinator.saveState(store, {
      key: KEY,
      expectedVersion: null,
      savedAt: SAVED,
    });
    assert.equal(saved.version, 1);
    assert.equal(saved.sandboxOnly, true);
    assert.equal(saved.liveIssuance, false);
    assert.equal(saved.paymentsEnabled, false);
    assert.equal(saved.provider, 'off');
    assert.equal(saved.durable, false);
    assert.match(saved.checksum, /^[0-9a-f]{64}$/);

    const raw = (await store.read(KEY)) as Record<string, unknown>;
    assert.equal(raw.schemaVersion, 1);
    assert.equal(raw.version, 1);
    assert.equal(raw.checksum, billingStateChecksum(raw.payload));

    // Fresh coordinator (simulated restart), same durable sequence allocator.
    const restored = makeCoordinator(allocator);
    const result = await restored.restoreState(store, { key: KEY });
    assert.equal(result.version, 1);
    assert.equal(result.liveIssuance, false);
    assert.deepEqual(restored.snapshot('sandbox_sub_1'), coordinator.snapshot('sandbox_sub_1'));
  });

  it('preserves event, invoice-issue and refund idempotency keys after restore', async () => {
    const { allocator, coordinator, checkout, refund, issued } = await populated();
    const store = new InMemoryBillingStateStore();
    await coordinator.saveState(store, { key: KEY, expectedVersion: null, savedAt: SAVED });
    const restored = makeCoordinator(allocator);
    await restored.restoreState(store, { key: KEY });

    const dupEvent = await restored.handleBillingEvent(event(), template());
    assert.equal(dupEvent.duplicate, true);
    assert.equal(dupEvent.invoice?.invoiceNumber, checkout.invoice?.invoiceNumber);

    const dupIssue = await restored.issueInvoice({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'issue-key-0001',
      invoice: template({ createdAt: LATER, issuedAt: LATER }),
    });
    assert.equal(dupIssue.duplicate, true);
    assert.equal(dupIssue.invoice.invoiceNumber, issued.invoice.invoiceNumber);
    await expectCode(
      restored.issueInvoice({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'issue-key-0001',
        invoice: template({ buyerLabel: 'Someone Else' }),
      }),
      'IDEMPOTENCY_CONFLICT',
    );

    const dupRefund = await restored.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0001',
      reason: 'Sandbox partial refund',
      createdAt: LATER,
      mode: 'partial',
      amountPaise: 10000,
    });
    assert.equal(dupRefund.duplicate, true);
    assert.equal(dupRefund.refund.refundNumber, refund.refund.refundNumber);
    await expectCode(
      restored.requestRefund({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'refund-key-0001',
        reason: 'Different reason',
        createdAt: LATER,
        mode: 'partial',
        amountPaise: 10000,
      }),
      'IDEMPOTENCY_CONFLICT',
    );

    // Refund lifecycle continues from restored ledger + sequence refs.
    const approved = await restored.transitionRefund({
      idempotencyKey: 'refund-key-0001',
      action: 'approve',
      at: SAVED,
    });
    assert.equal(approved.status, 'approved');

    // Next refund sequence does not collide with the restored one.
    const second = await restored.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0002',
      reason: 'Second sandbox refund',
      createdAt: SAVED,
      mode: 'partial',
      amountPaise: 5000,
    });
    assert.notEqual(second.refund.refundNumber, refund.refund.refundNumber);
  });
});

describe('billing state persistence: CAS versioning', () => {
  it('refuses stale expectedVersion and increments on each save', async () => {
    const { coordinator } = await populated();
    const store = new InMemoryBillingStateStore();
    await coordinator.saveState(store, { key: KEY, expectedVersion: null, savedAt: SAVED });
    await expectCode(
      coordinator.saveState(store, { key: KEY, expectedVersion: null, savedAt: SAVED }),
      'STATE_VERSION_CONFLICT',
    );
    await expectCode(
      coordinator.saveState(store, { key: KEY, expectedVersion: 7, savedAt: SAVED }),
      'STATE_VERSION_CONFLICT',
    );
    const second = await coordinator.saveState(store, {
      key: KEY,
      expectedVersion: 1,
      savedAt: SAVED,
    });
    assert.equal(second.version, 2);
  });

  it('restore of a missing key fails closed', async () => {
    const coordinator = makeCoordinator(makeAllocator());
    await expectCode(
      coordinator.restoreState(new InMemoryBillingStateStore(), { key: 'absent' }),
      'STATE_NOT_FOUND',
    );
  });
});

describe('billing state persistence: fail-closed validation', () => {
  async function savedStore() {
    const { allocator, coordinator } = await populated();
    const store = new InMemoryBillingStateStore();
    await coordinator.saveState(store, { key: KEY, expectedVersion: null, savedAt: SAVED });
    return { allocator, coordinator, store };
  }

  it('rejects a tampered payload (checksum mismatch) and leaves target untouched', async () => {
    const { allocator, store } = await savedStore();
    const raw = (await store.read(KEY)) as { payload: { nextRefundSequence: number } };
    raw.payload.nextRefundSequence = 999;
    store.seedRawForTests(KEY, raw);

    const target = makeCoordinator(allocator);
    await target.handleBillingEvent(event({ id: 'evt_other', subscriptionId: 'other_sub' }));
    await expectCode(target.restoreState(store, { key: KEY }), 'STATE_CORRUPT');
    assert.equal(target.snapshot('other_sub')?.state.status, 'active');
    assert.equal(target.snapshot('sandbox_sub_1'), null);
  });

  it('rejects structurally corrupt payload even with a recomputed checksum', async () => {
    const { allocator, store } = await savedStore();
    const raw = (await store.read(KEY)) as Record<string, unknown>;
    raw.payload = { subscriptions: 'not-an-array' };
    raw.checksum = billingStateChecksum(raw.payload);
    store.seedRawForTests(KEY, raw);
    await expectCode(
      makeCoordinator(allocator).restoreState(store, { key: KEY }),
      'STATE_CORRUPT',
    );
  });

  it('rejects unknown schemaVersion', async () => {
    const { allocator, store } = await savedStore();
    const raw = (await store.read(KEY)) as Record<string, unknown>;
    raw.schemaVersion = 2;
    store.seedRawForTests(KEY, raw);
    await expectCode(
      makeCoordinator(allocator).restoreState(store, { key: KEY }),
      'STATE_VERSION_MISMATCH',
    );
  });

  it('rejects live-mode / payments-enabled envelopes however checksummed', async () => {
    for (const tamper of [
      { mode: 'live' },
      { paymentsEnabled: true },
      { liveIssuance: true },
      { provider: 'razorpay' },
      { sandboxOnly: false },
    ]) {
      const { allocator, store } = await savedStore();
      const raw = (await store.read(KEY)) as Record<string, unknown>;
      Object.assign(raw, tamper);
      store.seedRawForTests(KEY, raw);
      await expectCode(
        makeCoordinator(allocator).restoreState(store, { key: KEY }),
        'LIVE_MODE_REFUSED',
      );
    }
  });

  it('refuses save/restore when env flips to live', async () => {
    const env: Record<string, string | undefined> = { NODE_ENV: 'test' };
    const coordinator = makeCoordinator(makeAllocator(), env);
    const store = new InMemoryBillingStateStore();
    env.CLPA_COMMERCIAL_MODE = 'live';
    await expectCode(
      coordinator.saveState(store, { key: KEY, expectedVersion: null, savedAt: SAVED }),
      'LIVE_MODE_REFUSED',
    );
    await expectCode(coordinator.restoreState(store, { key: KEY }), 'LIVE_MODE_REFUSED');
  });

  it('refuses a non-durable store in production; accepts an injected durable one', async () => {
    const prod = makeCoordinator(makeDurableAllocator(), { NODE_ENV: 'production' });
    await expectCode(
      prod.saveState(new InMemoryBillingStateStore(), {
        key: KEY,
        expectedVersion: null,
        savedAt: SAVED,
      }),
      'STATE_STORE_UNAVAILABLE',
    );
    const backing = new InMemoryBillingStateStore();
    const durable: BillingStateStore = {
      kind: 'durable',
      durable: true,
      read: (k) => backing.read(k),
      compareAndSwap: (k, v, next) => backing.compareAndSwap(k, v, next),
    };
    const saved = await prod.saveState(durable, {
      key: KEY,
      expectedVersion: null,
      savedAt: SAVED,
    });
    assert.equal(saved.durable, true);
    const restored = await makeCoordinator(makeDurableAllocator(), {
      NODE_ENV: 'production',
    }).restoreState(durable, { key: KEY });
    assert.equal(restored.version, 1);
  });
});

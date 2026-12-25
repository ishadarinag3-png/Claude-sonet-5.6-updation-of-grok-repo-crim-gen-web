import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingCoordinatorError,
  createSandboxBillingCoordinator,
  type SandboxInvoiceTemplate,
} from '../../lib/commercial/billing-coordinator.server';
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
const FY = '2026-27';
// Intra-state: taxable 99900, CGST 8991, SGST 8991, grand 117882.
const GRAND = 117882;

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

function setup(env: Record<string, string | undefined> = { NODE_ENV: 'test' }) {
  const allocator: InvoiceSequenceAllocator = createInvoiceSequenceAllocator(
    new InMemoryInvoiceSequenceStore(),
    { env: { NODE_ENV: 'test' } },
  );
  const coordinator = createSandboxBillingCoordinator({ env, sequenceAllocator: allocator });
  return { allocator, coordinator };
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

async function paidSubscription() {
  const ctx = setup();
  const result = await ctx.coordinator.handleBillingEvent(event(), template());
  assert.equal(result.outcome, 'applied');
  assert.ok(result.invoice);
  return { ...ctx, invoice: result.invoice };
}

function expectSyncCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => {
    assert.equal((err as { code?: string }).code, code, `expected ${code}, got ${String(err)}`);
    return true;
  });
}

async function expectAsyncCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.equal((err as { code?: string }).code, code, `expected ${code}, got ${String(err)}`);
    return true;
  });
}

describe('sandbox billing coordinator: payments OFF guard', () => {
  it('refuses live mode at construction, however it is requested', () => {
    expectSyncCode(
      () => createSandboxBillingCoordinator({ env: { CLPA_COMMERCIAL_MODE: 'live' } }),
      'LIVE_MODE_REFUSED',
    );
    expectSyncCode(
      () =>
        createSandboxBillingCoordinator({
          env: {
            CLPA_COMMERCIAL_MODE: 'live',
            CLPA_PAYMENTS_ENABLED: 'true',
            CLPA_OWNER_LIVE_APPROVAL: 'true',
          },
        }),
      'LIVE_MODE_REFUSED',
    );
    expectSyncCode(
      () => createSandboxBillingCoordinator({ env: { NODE_ENV: 'test' }, mode: 'live' }),
      'LIVE_MODE_REFUSED',
    );
  });

  it('re-checks the guard on every operation if env flips to live', async () => {
    const env: Record<string, string | undefined> = { NODE_ENV: 'test' };
    const { allocator, coordinator } = setup(env);
    env.CLPA_COMMERCIAL_MODE = 'live';
    await expectAsyncCode(coordinator.handleBillingEvent(event(), template()), 'LIVE_MODE_REFUSED');
    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.equal(gaps.allocatedCount, 0);
  });
});

describe('sandbox billing coordinator: idempotent event handling', () => {
  it('applies checkout once, allocates one sandbox sequence and pays the invoice', async () => {
    const { allocator, coordinator } = setup();
    const first = await coordinator.handleBillingEvent(event(), template());
    assert.equal(first.outcome, 'applied');
    assert.equal(first.state.status, 'active');
    assert.equal(first.previewAccess, true);
    assert.equal(first.realEntitlementGranted, false);
    assert.equal(first.sandboxOnly, true);
    assert.equal(first.liveIssuance, false);
    assert.equal(first.paymentsEnabled, false);
    assert.equal(first.provider, 'off');
    assert.equal(first.dryRun, true);
    assert.ok(first.invoice);
    assert.equal(first.invoice.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(first.invoice.status, 'paid');
    assert.equal(first.invoice.grandTotalPaise, GRAND);
    assert.equal(first.invoice.liveIssuance, false);

    const duplicate = await coordinator.handleBillingEvent(event(), template());
    assert.equal(duplicate.outcome, 'duplicate');
    assert.equal(duplicate.invoice?.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(duplicate.realEntitlementGranted, false);

    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.equal(gaps.allocatedCount, 1);
    assert.equal(gaps.issuedCount, 1);
    assert.equal(gaps.hasGaps, false);
    assert.equal(gaps.liveIssuance, false);
  });

  it('refuses an illegal transition without burning a sequence', async () => {
    const { allocator, coordinator } = setup();
    // payment.failed is illegal from the initial 'incomplete' state.
    const result = await coordinator.handleBillingEvent(
      event({ id: 'evt_bad', type: 'payment.failed' }),
      template(),
    );
    assert.equal(result.outcome, 'rejected');
    assert.equal(result.state.status, 'incomplete');
    assert.equal(result.invoice, null);
    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.equal(gaps.allocatedCount, 0);
  });

  it('voids the allocated sequence when the event turns out stale', async () => {
    const { allocator, coordinator } = setup();
    await coordinator.handleBillingEvent(event({ createdAt: LATER }), template());
    // Older payment.succeeded with a renewal template: stale, must not apply.
    const stale = await coordinator.handleBillingEvent(
      event({ id: 'evt_old', type: 'payment.succeeded', createdAt: CREATED }),
      template(),
    );
    assert.equal(stale.outcome, 'stale');
    assert.equal(stale.invoice, null);
    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.deepEqual(gaps.voidedSequences, [2]);
    assert.equal(gaps.hasGaps, false);
  });

  it('rejects malformed events before recording anything', async () => {
    const { coordinator } = setup();
    await expectAsyncCode(
      coordinator.handleBillingEvent(event({ id: '' }), template()),
      'INVALID_INPUT',
    );
    await expectAsyncCode(
      coordinator.handleBillingEvent(event({ subscriptionId: '' }), template()),
      'INVALID_INPUT',
    );
  });
});

describe('sandbox billing coordinator: invoice issue/transition', () => {
  it('issues idempotently and refuses a conflicting replay', async () => {
    const { allocator, coordinator } = setup();
    await coordinator.handleBillingEvent(event());
    const issued = await coordinator.issueInvoice({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'issue-key-0001',
      invoice: template(),
    });
    assert.equal(issued.duplicate, false);
    assert.equal(issued.invoice.status, 'issued');
    assert.equal(issued.invoice.invoiceNumber, 'SANDBOX-INV-000001');

    const replay = await coordinator.issueInvoice({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'issue-key-0001',
      invoice: template(),
    });
    assert.equal(replay.duplicate, true);
    assert.equal(replay.invoice.invoiceNumber, 'SANDBOX-INV-000001');

    await expectAsyncCode(
      coordinator.issueInvoice({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'issue-key-0001',
        invoice: template({ buyerLabel: 'Someone Else' }),
      }),
      'IDEMPOTENCY_CONFLICT',
    );
    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.equal(gaps.allocatedCount, 1);
  });

  it('refuses to invoice an unknown or non-active subscription', async () => {
    const { coordinator } = setup();
    await expectAsyncCode(
      coordinator.issueInvoice({
        subscriptionId: 'nope',
        idempotencyKey: 'issue-key-0002',
        invoice: template(),
      }),
      'UNKNOWN_SUBSCRIPTION',
    );
    await coordinator.handleBillingEvent(event({ id: 'evt_cancel', type: 'subscription.cancelled' }));
    await expectAsyncCode(
      coordinator.issueInvoice({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'issue-key-0003',
        invoice: template(),
      }),
      'ILLEGAL_TRANSITION',
    );
  });

  it('refuses illegal invoice transitions and voids the sequence on void', async () => {
    const { allocator, coordinator } = setup();
    await coordinator.handleBillingEvent(event());
    await coordinator.issueInvoice({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'issue-key-0004',
      invoice: template(),
    });
    const paid = await coordinator.transitionInvoice({
      subscriptionId: 'sandbox_sub_1',
      action: 'pay',
      at: PAID,
    });
    assert.equal(paid.status, 'paid');
    await expectAsyncCode(
      coordinator.transitionInvoice({ subscriptionId: 'sandbox_sub_1', action: 'void', at: LATER }),
      'ILLEGAL_TRANSITION',
    );
    await expectAsyncCode(
      coordinator.transitionInvoice({ subscriptionId: 'sandbox_sub_1', action: 'pay', at: LATER }),
      'ILLEGAL_TRANSITION',
    );
    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: FY });
    assert.deepEqual(gaps.voidedSequences, []);
  });
});

describe('sandbox billing coordinator: refunds', () => {
  it('refunds partially, idempotently, and never beyond the invoiced total', async () => {
    const { allocator, coordinator } = await paidSubscription();
    const refund = await coordinator.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0001',
      reason: 'Sandbox partial refund',
      createdAt: LATER,
      mode: 'partial',
      amountPaise: 10000,
    });
    assert.equal(refund.duplicate, false);
    assert.equal(refund.refund.grossRefundPaise, 10000);
    assert.equal(refund.refund.creditNote.creditNoteNumber, 'SANDBOX-CN-000001');
    assert.equal(refund.refund.provider, 'off');
    assert.equal(refund.refund.providerCallMade, false);
    assert.equal(refund.refund.liveIssuance, false);
    assert.equal(refund.remainingRefundablePaise, GRAND - 10000);

    const replay = await coordinator.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0001',
      reason: 'Sandbox partial refund',
      createdAt: LATER,
      mode: 'partial',
      amountPaise: 10000,
    });
    assert.equal(replay.duplicate, true);
    assert.equal(replay.refund.refundNumber, refund.refund.refundNumber);

    await expectAsyncCode(
      coordinator.requestRefund({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'refund-key-0001',
        reason: 'Sandbox partial refund',
        createdAt: LATER,
        mode: 'partial',
        amountPaise: 20000,
      }),
      'IDEMPOTENCY_CONFLICT',
    );

    // Cumulative cap: remaining is GRAND-10000, one paise more must fail
    // before any credit-note sequence is allocated.
    await expectAsyncCode(
      coordinator.requestRefund({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'refund-key-0002',
        reason: 'Too much',
        createdAt: LATER,
        mode: 'partial',
        amountPaise: GRAND - 10000 + 1,
      }),
      'REFUND_EXCEEDS_INVOICE',
    );
    const cnGaps = await allocator.gapReport({ series: 'credit-note', financialYear: FY });
    assert.equal(cnGaps.allocatedCount, 1);

    const rest = await coordinator.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0003',
      reason: 'Refund the remainder',
      createdAt: LATER,
      mode: 'full',
    });
    assert.equal(rest.refund.grossRefundPaise, GRAND - 10000);
    assert.equal(rest.remainingRefundablePaise, 0);
  });

  it('refuses a refund when no paid invoice exists', async () => {
    const { coordinator } = setup();
    await coordinator.handleBillingEvent(event());
    await coordinator.issueInvoice({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'issue-key-0005',
      invoice: template(),
    });
    await expectAsyncCode(
      coordinator.requestRefund({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'refund-key-0004',
        reason: 'Not paid yet',
        createdAt: LATER,
        mode: 'full',
      }),
      'INVOICE_NOT_PAID',
    );
  });

  it('drives the refund lifecycle and refuses illegal refund transitions', async () => {
    const { allocator, coordinator } = await paidSubscription();
    await coordinator.requestRefund({
      subscriptionId: 'sandbox_sub_1',
      idempotencyKey: 'refund-key-0005',
      reason: 'Lifecycle',
      createdAt: LATER,
      mode: 'partial',
      amountPaise: 5000,
    });
    await expectAsyncCode(
      coordinator.transitionRefund({
        idempotencyKey: 'refund-key-0005',
        action: 'simulate-settle',
        at: LATER,
      }),
      'ILLEGAL_TRANSITION',
    );
    await coordinator.transitionRefund({
      idempotencyKey: 'refund-key-0005',
      action: 'approve',
      at: LATER,
    });
    const issued = await coordinator.transitionRefund({
      idempotencyKey: 'refund-key-0005',
      action: 'issue-credit-note',
      at: LATER,
    });
    assert.equal(issued.creditNote.status, 'issued');
    const cnGaps = await allocator.gapReport({ series: 'credit-note', financialYear: FY });
    assert.equal(cnGaps.issuedCount, 1);
    const settled = await coordinator.transitionRefund({
      idempotencyKey: 'refund-key-0005',
      action: 'simulate-settle',
      at: LATER,
    });
    assert.equal(settled.status, 'simulated-settled');
    assert.equal(settled.provider, 'off');
    await expectAsyncCode(
      coordinator.transitionRefund({ idempotencyKey: 'refund-key-9999', action: 'approve', at: LATER }),
      'UNKNOWN_REFUND',
    );
  });
});

describe('sandbox billing coordinator: lifecycle policy + snapshot', () => {
  it('exposes preview lifecycle caps and an honest snapshot', async () => {
    const { coordinator } = await paidSubscription();
    const start = Date.parse(CREATED);
    const caps = coordinator.lifecycleCaps({ periodStartMs: start, periodEndMs: start });
    assert.equal(caps.policy.mode, 'preview');
    assert.equal(caps.policy.ownerApproved, false);
    assert.equal(caps.trialAccessEndsAt, start + 30 * 86_400_000);
    assert.equal(caps.pastDueGraceCapAt, start + 7 * 86_400_000);
    assert.equal(caps.liveIssuance, false);

    const snapshot = coordinator.snapshot('sandbox_sub_1');
    assert.ok(snapshot);
    assert.equal(snapshot.state.status, 'active');
    assert.equal(snapshot.invoices.length, 1);
    assert.equal(snapshot.refunds.length, 0);
    assert.equal(snapshot.remainingRefundablePaise, GRAND);
    assert.equal(snapshot.sandboxOnly, true);
    assert.equal(snapshot.paymentsEnabled, false);
    assert.equal(coordinator.snapshot('unknown'), null);
  });

  it('error type carries a stable code', () => {
    const err = new BillingCoordinatorError('LIVE_MODE_REFUSED', 'nope');
    assert.equal(err.code, 'LIVE_MODE_REFUSED');
    assert.equal(err.name, 'BillingCoordinatorError');
  });
});

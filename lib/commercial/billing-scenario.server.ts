import {
  createSandboxBillingCoordinator,
  type SandboxBillingCoordinator,
  type SandboxInvoiceTemplate,
} from './billing-coordinator.server';
import {
  InMemoryBillingStateStore,
  type BillingStateStore,
} from './billing-state-persistence.server';
import {
  InMemoryInvoiceSequenceStore,
  createInvoiceSequenceAllocator,
  financialYearForTimestamp,
  type InvoiceSequenceAllocator,
  type InvoiceSequenceGapReport,
  type InvoiceSequenceStore,
} from './invoice-sequence.server';
import type { BillingStatus } from './billing-state-machine';
import type { NormalizedBillingEvent } from './webhook';

/**
 * End-to-end sandbox billing scenario runner (server-only, DRY-RUN ONLY).
 *
 * Deterministic integration harness composing the pieces that unit tests
 * cover in isolation — coordinator + durable state persistence + invoice
 * sequence allocator — across simulated process restarts:
 *
 *   subscribe (trial) -> invoice issue (sequence allocated)
 *   -> [restart] -> webhook payment.succeeded -> invoice paid
 *   -> webhook / invoice-issue replays (no double-apply)
 *   -> partial refund -> approve -> credit note issued -> simulated settle
 *   -> refund replay -> [restart] -> webhook + refund replays again
 *   -> cancel-scheduled -> cancelled (or expired)
 *   -> payment replay after the end + a fresh late payment (rejected)
 *
 * A "restart" is a brand-new coordinator (and a brand-new sequence
 * allocator) over the same injected stores, restored via restoreState —
 * exactly the production shape once a durable adapter is injected. The
 * harness asserts its own invariants (markers, counts, snapshot equality
 * across restart, no sequence gaps) and throws BillingScenarioError if
 * any step diverges, so it can run as a smoke check anywhere.
 *
 * Hard boundaries, inherited from the composed modules: payments OFF,
 * live mode refused before anything is written, provider 'off', no
 * network, no real entitlement, liveIssuance false on every step. All
 * timestamps, ids and amounts are fixed defaults (overridable ids only),
 * so two runs over fresh stores produce identical traces.
 */

export class BillingScenarioError extends Error {
  readonly code = 'SCENARIO_ASSERTION_FAILED';
  constructor(message: string) {
    super(message);
    this.name = 'BillingScenarioError';
  }
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new BillingScenarioError(message);
}

export interface SandboxBillingScenarioOptions {
  env?: Record<string, string | undefined>;
  /** Only 'dry-run' (default) or 'sandbox'; 'live' is always refused. */
  mode?: 'dry-run' | 'sandbox' | 'live';
  /** Injected billing-state store; defaults to a fresh in-memory store. */
  stateStore?: BillingStateStore;
  /** Injected invoice-sequence store; defaults to a fresh in-memory store. */
  sequenceStore?: InvoiceSequenceStore;
  stateKey?: string;
  subscriptionId?: string;
  /** Terminal transition: scheduled cancel (default) or expiry. */
  end?: 'cancel' | 'expire';
  /** Partial refund amount in paise (default 10000, below the grand total). */
  refundAmountPaise?: number;
}

export interface SandboxBillingScenarioStep {
  step: string;
  sandboxOnly: true;
  liveIssuance: false;
  paymentsEnabled: false;
  status?: BillingStatus;
  outcome?: string;
  duplicate?: boolean;
  previewAccess?: boolean;
  cancelAtPeriodEnd?: boolean;
  invoiceNumber?: string;
  invoiceStatus?: string;
  refundNumber?: string;
  refundStatus?: string;
  creditNoteNumber?: string;
}

export interface SandboxBillingScenarioResult {
  sandboxOnly: true;
  liveIssuance: false;
  taxAdvice: false;
  paymentsEnabled: false;
  provider: 'off';
  providerCallMade: false;
  realEntitlementGranted: false;
  dryRun: boolean;
  subscriptionId: string;
  stateKey: string;
  /** CAS revision of the final persisted envelope. */
  stateVersion: number;
  restartCount: number;
  steps: SandboxBillingScenarioStep[];
  finalStatus: BillingStatus;
  previewAccess: boolean;
  invoiceCount: number;
  refundCount: number;
  invoiceNumber: string;
  invoiceStatus: string;
  grandTotalPaise: number;
  refundNumber: string;
  creditNoteNumber: string;
  creditNoteStatus: string;
  remainingRefundablePaise: number | null;
  invoiceSequence: InvoiceSequenceGapReport;
  creditNoteSequence: InvoiceSequenceGapReport;
}

const T = {
  subscribe: '2026-12-25T09:00:00.000Z',
  invoiceCreated: '2026-12-25T10:00:00.000Z',
  invoiceIssued: '2026-12-25T11:00:00.000Z',
  save1: '2026-12-25T12:00:00.000Z',
  payment: '2026-12-26T09:00:00.000Z',
  refundCreated: '2026-12-27T09:00:00.000Z',
  refundApproved: '2026-12-27T10:00:00.000Z',
  creditNoteIssued: '2026-12-27T11:00:00.000Z',
  refundSettled: '2026-12-27T12:00:00.000Z',
  save2: '2026-12-27T13:00:00.000Z',
  cancelScheduled: '2026-12-28T09:00:00.000Z',
  ended: '2026-12-29T09:00:00.000Z',
  latePayment: '2026-12-30T09:00:00.000Z',
  saveFinal: '2026-12-30T10:00:00.000Z',
} as const;

export async function runSandboxBillingScenario(
  options: SandboxBillingScenarioOptions = {},
): Promise<SandboxBillingScenarioResult> {
  const env = options.env ?? { NODE_ENV: 'test' };
  const stateStore = options.stateStore ?? new InMemoryBillingStateStore();
  const sequenceStore = options.sequenceStore ?? new InMemoryInvoiceSequenceStore();
  const stateKey = options.stateKey ?? 'sandbox-billing-scenario';
  const subscriptionId = options.subscriptionId ?? 'sandbox_sub_scenario';
  const end = options.end ?? 'cancel';
  const refundAmountPaise = options.refundAmountPaise ?? 10000;

  const steps: SandboxBillingScenarioStep[] = [];
  const record = (step: Omit<SandboxBillingScenarioStep, 'sandboxOnly' | 'liveIssuance' | 'paymentsEnabled'>) => {
    steps.push({ sandboxOnly: true, liveIssuance: false, paymentsEnabled: false, ...step });
  };

  // Construction refuses live mode / payments-enabled env before any write.
  const makeAllocator = (): InvoiceSequenceAllocator =>
    createInvoiceSequenceAllocator(sequenceStore, { env });
  const makeCoordinator = (): SandboxBillingCoordinator =>
    createSandboxBillingCoordinator({
      env,
      mode: options.mode,
      sequenceAllocator: makeAllocator(),
    });

  let allocator = makeAllocator();
  let coordinator = createSandboxBillingCoordinator({
    env,
    mode: options.mode,
    sequenceAllocator: allocator,
  });
  let stateVersion: number | null = null;
  let restartCount = 0;

  const restart = async (step: string, savedAt: string): Promise<void> => {
    const before = coordinator.snapshot(subscriptionId);
    check(before !== null, `${step}: snapshot missing before restart`);
    const saved = await coordinator.saveState(stateStore, {
      key: stateKey,
      expectedVersion: stateVersion,
      savedAt,
    });
    check(saved.liveIssuance === false && saved.paymentsEnabled === false, `${step}: save markers`);
    stateVersion = saved.version;
    // Simulated process restart: fresh coordinator + fresh allocator over
    // the same injected stores; only persisted state may carry over.
    allocator = makeAllocator();
    coordinator = makeCoordinator();
    const restored = await coordinator.restoreState(stateStore, { key: stateKey });
    check(restored.version === saved.version, `${step}: restored version mismatch`);
    check(restored.liveIssuance === false && restored.paymentsEnabled === false, `${step}: restore markers`);
    const after = coordinator.snapshot(subscriptionId);
    check(
      JSON.stringify(after) === JSON.stringify(before),
      `${step}: snapshot changed across restart`,
    );
    restartCount += 1;
    record({ step, status: after?.state.status, previewAccess: after?.previewAccess });
  };

  const template: SandboxInvoiceTemplate = {
    supplierStateCode: '03',
    placeOfSupplyStateCode: '03',
    buyerLabel: 'Sandbox Buyer',
    createdAt: T.invoiceCreated,
    issuedAt: T.invoiceIssued,
    paidAt: T.payment,
    lines: [
      { description: 'Advocate plan (sandbox)', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 },
    ],
  };
  const event = (over: Partial<NormalizedBillingEvent>): NormalizedBillingEvent => ({
    id: 'evt_scenario',
    type: 'trial.started',
    subscriptionId,
    createdAt: T.subscribe,
    ...over,
  });

  // 1. Subscribe (trial).
  const subscribed = await coordinator.handleBillingEvent(event({ id: 'evt_scenario_subscribe' }));
  check(subscribed.outcome === 'applied' && subscribed.state.status === 'trialing', 'subscribe');
  check(subscribed.realEntitlementGranted === false, 'subscribe: no real entitlement');
  record({
    step: 'subscribe',
    status: subscribed.state.status,
    outcome: subscribed.outcome,
    duplicate: subscribed.duplicate,
    previewAccess: subscribed.previewAccess,
  });

  // 2. Issue the sandbox invoice; sequence comes from the allocator.
  const issued = await coordinator.issueInvoice({
    subscriptionId,
    idempotencyKey: 'scenario-issue-0001',
    invoice: template,
  });
  check(!issued.duplicate && issued.invoice.status === 'issued', 'invoice-issued');
  check(issued.invoice.invoiceNumber.startsWith('SANDBOX-INV-'), 'invoice-issued: sandbox number');
  record({
    step: 'invoice-issued',
    duplicate: issued.duplicate,
    invoiceNumber: issued.invoice.invoiceNumber,
    invoiceStatus: issued.invoice.status,
  });

  // 3. Restart with an unpaid issued invoice outstanding.
  await restart('restart-1', T.save1);

  // 4. Webhook payment success applies once; the issued invoice is then
  //    marked paid (the coordinator never invents a second invoice here).
  const paymentEvent = event({
    id: 'evt_scenario_payment',
    type: 'payment.succeeded',
    createdAt: T.payment,
    amountPaise: issued.invoice.grandTotalPaise,
    currency: 'INR',
  });
  const paid = await coordinator.handleBillingEvent(paymentEvent);
  check(paid.outcome === 'applied' && paid.state.status === 'active', 'webhook-payment-applied');
  record({
    step: 'webhook-payment-applied',
    status: paid.state.status,
    outcome: paid.outcome,
    duplicate: paid.duplicate,
    previewAccess: paid.previewAccess,
  });
  const invoicePaid = await coordinator.transitionInvoice({
    subscriptionId,
    invoiceNumber: issued.invoice.invoiceNumber,
    action: 'pay',
    at: T.payment,
  });
  check(invoicePaid.status === 'paid' && invoicePaid.liveIssuance === false, 'invoice-paid');
  record({ step: 'invoice-paid', invoiceNumber: invoicePaid.invoiceNumber, invoiceStatus: invoicePaid.status });

  // 5. Replays: webhook redelivery and invoice-issue retry dedupe.
  const paymentReplay = await coordinator.handleBillingEvent(paymentEvent);
  check(paymentReplay.duplicate && paymentReplay.outcome === 'duplicate', 'webhook-payment-replay');
  record({
    step: 'webhook-payment-replay',
    status: paymentReplay.state.status,
    outcome: paymentReplay.outcome,
    duplicate: true,
    previewAccess: paymentReplay.previewAccess,
  });
  const issueReplay = await coordinator.issueInvoice({
    subscriptionId,
    idempotencyKey: 'scenario-issue-0001',
    invoice: template,
  });
  check(issueReplay.duplicate, 'invoice-issue-replay');
  check(issueReplay.invoice.invoiceNumber === issued.invoice.invoiceNumber, 'invoice-issue-replay: same invoice');
  record({
    step: 'invoice-issue-replay',
    duplicate: true,
    invoiceNumber: issueReplay.invoice.invoiceNumber,
    invoiceStatus: issueReplay.invoice.status,
  });

  // 6. Partial refund through its full sandbox lifecycle.
  const refundInput = {
    subscriptionId,
    idempotencyKey: 'scenario-refund-0001',
    reason: 'Sandbox scenario partial refund',
    createdAt: T.refundCreated,
    mode: 'partial' as const,
    amountPaise: refundAmountPaise,
  };
  const refund = await coordinator.requestRefund(refundInput);
  check(!refund.duplicate && refund.refund.status === 'requested', 'refund-requested');
  check(refund.provider === 'off' && refund.providerCallMade === false, 'refund-requested: provider off');
  record({
    step: 'refund-requested',
    duplicate: false,
    refundNumber: refund.refund.refundNumber,
    refundStatus: refund.refund.status,
    creditNoteNumber: refund.refund.creditNote.creditNoteNumber,
  });
  for (const [step, action, at] of [
    ['refund-approved', 'approve', T.refundApproved],
    ['credit-note-issued', 'issue-credit-note', T.creditNoteIssued],
    ['refund-simulated-settled', 'simulate-settle', T.refundSettled],
  ] as const) {
    const next = await coordinator.transitionRefund({
      idempotencyKey: refundInput.idempotencyKey,
      action,
      at,
    });
    check(next.liveIssuance === false && next.providerCallMade === false, `${step}: markers`);
    record({
      step,
      refundNumber: next.refundNumber,
      refundStatus: next.status,
      creditNoteNumber: next.creditNote.creditNoteNumber,
    });
  }
  const refundReplay = await coordinator.requestRefund(refundInput);
  check(refundReplay.duplicate && refundReplay.refund.refundNumber === refund.refund.refundNumber, 'refund-replay');
  record({
    step: 'refund-replay',
    duplicate: true,
    refundNumber: refundReplay.refund.refundNumber,
    refundStatus: refundReplay.refund.status,
    creditNoteNumber: refundReplay.refund.creditNote.creditNoteNumber,
  });

  // 7. Restart after settlement; idempotency keys must still dedupe.
  await restart('restart-2', T.save2);
  const paymentReplay2 = await coordinator.handleBillingEvent(paymentEvent);
  check(paymentReplay2.duplicate, 'webhook-payment-replay-after-restart');
  record({
    step: 'webhook-payment-replay-after-restart',
    status: paymentReplay2.state.status,
    outcome: paymentReplay2.outcome,
    duplicate: true,
    previewAccess: paymentReplay2.previewAccess,
  });
  const refundReplay2 = await coordinator.requestRefund(refundInput);
  check(refundReplay2.duplicate, 'refund-replay-after-restart');
  record({
    step: 'refund-replay-after-restart',
    duplicate: true,
    refundNumber: refundReplay2.refund.refundNumber,
    refundStatus: refundReplay2.refund.status,
    creditNoteNumber: refundReplay2.refund.creditNote.creditNoteNumber,
  });

  // 8. End the subscription, then prove nothing resurrects it.
  if (end === 'cancel') {
    const scheduled = await coordinator.handleBillingEvent(
      event({ id: 'evt_scenario_cancel_scheduled', type: 'subscription.cancel_scheduled', createdAt: T.cancelScheduled }),
    );
    check(scheduled.outcome === 'applied' && scheduled.state.cancelAtPeriodEnd, 'cancel-scheduled');
    record({
      step: 'cancel-scheduled',
      status: scheduled.state.status,
      outcome: scheduled.outcome,
      duplicate: scheduled.duplicate,
      previewAccess: scheduled.previewAccess,
      cancelAtPeriodEnd: scheduled.state.cancelAtPeriodEnd,
    });
    const cancelled = await coordinator.handleBillingEvent(
      event({ id: 'evt_scenario_cancelled', type: 'subscription.cancelled', createdAt: T.ended }),
    );
    check(cancelled.outcome === 'applied' && cancelled.state.status === 'cancelled', 'cancelled');
    record({
      step: 'cancelled',
      status: cancelled.state.status,
      outcome: cancelled.outcome,
      duplicate: cancelled.duplicate,
      previewAccess: cancelled.previewAccess,
      cancelAtPeriodEnd: cancelled.state.cancelAtPeriodEnd,
    });
  } else {
    const expired = await coordinator.handleBillingEvent(
      event({ id: 'evt_scenario_expired', type: 'subscription.expired', createdAt: T.ended }),
    );
    check(expired.outcome === 'applied' && expired.state.status === 'expired', 'expired');
    record({
      step: 'expired',
      status: expired.state.status,
      outcome: expired.outcome,
      duplicate: expired.duplicate,
      previewAccess: expired.previewAccess,
      cancelAtPeriodEnd: expired.state.cancelAtPeriodEnd,
    });
  }

  const replayAfterEnd = await coordinator.handleBillingEvent(paymentEvent);
  check(replayAfterEnd.duplicate, 'webhook replay after end dedupes');
  check(
    replayAfterEnd.previewAccess === false,
    'webhook replay after end must not report preview access',
  );
  record({
    step: end === 'cancel' ? 'webhook-payment-replay-after-cancel' : 'webhook-payment-replay-after-expire',
    status: replayAfterEnd.state.status,
    outcome: replayAfterEnd.outcome,
    duplicate: true,
    previewAccess: replayAfterEnd.previewAccess,
  });

  const late = await coordinator.handleBillingEvent(
    event({ id: 'evt_scenario_late_payment', type: 'payment.succeeded', createdAt: T.latePayment }),
  );
  check(late.outcome === 'rejected', 'late-payment-rejected');
  record({
    step: 'late-payment-rejected',
    status: late.state.status,
    outcome: late.outcome,
    duplicate: late.duplicate,
    previewAccess: late.previewAccess,
  });

  // Final persist + sequence gap reports.
  const finalSave = await coordinator.saveState(stateStore, {
    key: stateKey,
    expectedVersion: stateVersion,
    savedAt: T.saveFinal,
  });
  stateVersion = finalSave.version;
  const snapshot = coordinator.snapshot(subscriptionId);
  if (snapshot === null) throw new BillingScenarioError('final snapshot missing');
  check(snapshot.invoices.length === 1, `expected 1 invoice, got ${snapshot.invoices.length}`);
  check(snapshot.refunds.length === 1, `expected 1 refund, got ${snapshot.refunds.length}`);
  check(snapshot.previewAccess === false, 'final preview access must be off');
  const financialYear = financialYearForTimestamp(T.invoiceCreated);
  const invoiceSequence = await allocator.gapReport({ series: 'invoice', financialYear });
  const creditNoteSequence = await allocator.gapReport({ series: 'credit-note', financialYear });
  check(!invoiceSequence.hasGaps && invoiceSequence.allocatedCount === 1, 'invoice sequence gaps');
  check(!creditNoteSequence.hasGaps && creditNoteSequence.allocatedCount === 1, 'credit-note sequence gaps');

  const finalInvoice = snapshot.invoices[0];
  const finalRefund = snapshot.refunds[0];
  return {
    sandboxOnly: true,
    liveIssuance: false,
    taxAdvice: false,
    paymentsEnabled: false,
    provider: 'off',
    providerCallMade: false,
    realEntitlementGranted: false,
    dryRun: snapshot.dryRun,
    subscriptionId,
    stateKey,
    stateVersion,
    restartCount,
    steps,
    finalStatus: snapshot.state.status,
    previewAccess: snapshot.previewAccess,
    invoiceCount: snapshot.invoices.length,
    refundCount: snapshot.refunds.length,
    invoiceNumber: finalInvoice.invoiceNumber,
    invoiceStatus: finalInvoice.status,
    grandTotalPaise: finalInvoice.grandTotalPaise,
    refundNumber: finalRefund.refundNumber,
    creditNoteNumber: finalRefund.creditNote.creditNoteNumber,
    creditNoteStatus: finalRefund.creditNote.status,
    remainingRefundablePaise: snapshot.remainingRefundablePaise,
    invoiceSequence,
    creditNoteSequence,
  };
}

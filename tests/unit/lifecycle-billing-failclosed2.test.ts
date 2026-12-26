import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PREVIEW_LIFECYCLE_POLICY,
  evaluateOrgSeats,
  pastDueGraceCapAt,
  planMigrationDecision,
  trialAccessEndsAt,
} from '../../lib/commercial/subscription-lifecycle';
import {
  applyBillingEvent,
  canTransition,
  IllegalBillingTransitionError,
} from '../../lib/commercial/billing-state-machine';
import {
  BillingEventStore,
  checkWebhookSignatureWithTimestamp,
  parseBillingWebhook,
  signWebhookPayload,
  signWebhookPayloadWithTimestamp,
  verifyWebhookSignature,
} from '../../lib/commercial/webhook';
import {
  createSandboxCreditNote,
  createSandboxInvoiceDraft,
  checkSandboxGstinFormat,
  transitionSandboxInvoice,
  verifySandboxInvoiceTotals,
  voidSandboxCreditNote,
  type SandboxInvoice,
} from '../../lib/commercial/invoice-sandbox';
import {
  SandboxRefundLedger,
  createSandboxRefund,
  remainingRefundablePaise,
  transitionSandboxRefund,
  verifySandboxRefundAmounts,
  type SandboxRefund,
  type SandboxRefundInput,
} from '../../lib/commercial/refund-sandbox';
import {
  commitCredits,
  createUsageAccount,
  releaseCredits,
  reserveCredits,
  summarizeUsage,
  UsageLedgerError,
} from '../../lib/commercial/usage-ledger';
import { getSeedPlan } from '../../lib/commercial/plans';
import { planSubscriptionRenewal, planSubscriptionRenewals } from '../../lib/commercial/subscription-renewal-plan';
import {
  applyRenewalPlanDecision,
  createSandboxRenewalState,
} from '../../lib/commercial/subscription-renewal-executor';
import { runRenewalSchedulerDryRun } from '../../lib/commercial/subscription-renewal-scheduler';

/** Getter that returns `first` once, then `rest` forever (validate/apply flip). */
function flip<T>(first: T, rest: T): () => T {
  let used = false;
  return () => {
    if (!used) {
      used = true;
      return first;
    }
    return rest;
  };
}
const asNever = <T,>(v: unknown) => v as T;
const CREATED = '2026-12-25T10:00:00.000Z';
const ISSUED = '2026-12-25T11:00:00.000Z';
const PAID = '2026-12-26T09:00:00.000Z';
const AT = '2026-12-27T09:00:00.000Z';

function paidInvoice(): SandboxInvoice {
  const draft = createSandboxInvoiceDraft({
    sequence: 1,
    supplierStateCode: '03',
    placeOfSupplyStateCode: '03',
    buyerLabel: 'Sandbox Buyer',
    createdAt: CREATED,
    lines: [{ description: 'Plan', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 }],
  });
  return transitionSandboxInvoice(transitionSandboxInvoice(draft, 'issue', ISSUED), 'pay', PAID);
}
function refundInput(over: Partial<SandboxRefundInput> = {}): SandboxRefundInput {
  return {
    invoice: paidInvoice(),
    refundSequence: 1,
    creditNoteSequence: 1,
    idempotencyKey: 'refund-req-0001',
    reason: 'Sandbox partial refund',
    createdAt: AT,
    mode: 'partial',
    amountPaise: 58941,
    ...over,
  };
}
const renewalSub = (o: Record<string, unknown> = {}) => ({
  uid: 'user-1',
  planId: 'advocate',
  planVersion: 1,
  status: 'active' as const,
  currentPeriodStart: '2026-12-01T00:00:00.000Z',
  currentPeriodEnd: '2027-01-01T00:00:00.000Z',
  ...o,
});

describe('subscription-lifecycle fail-closed residuals', () => {
  it('malformed policy/start never extends trial or grace access', () => {
    const start = Date.parse('2026-12-01T00:00:00.000Z');
    for (const days of [Number.NaN, '9999', -5, 100000, 1.5]) {
      const policy = { ...PREVIEW_LIFECYCLE_POLICY, trialDays: days, pastDueGraceDays: days };
      assert.equal(trialAccessEndsAt(start, asNever(policy)), start);
      assert.equal(pastDueGraceCapAt(start, asNever(policy)), start);
    }
    assert.ok(!(trialAccessEndsAt(Number.NaN, PREVIEW_LIFECYCLE_POLICY) > 0));
    assert.ok(!(pastDueGraceCapAt(asNever('2026-12-01'), PREVIEW_LIFECYCLE_POLICY) > 0));
    // flipping policy getter judged once
    const policy = { ...PREVIEW_LIFECYCLE_POLICY };
    Object.defineProperty(policy, 'trialDays', { enumerable: true, get: flip(30, 100000) });
    assert.equal(trialAccessEndsAt(start, policy), start + 30 * 86_400_000);
  });

  it('migration rejects bogus/draft target, unknown current, NaN price, bad now/period', () => {
    const advocate = getSeedPlan('advocate')!;
    const chamber = getSeedPlan('chamber')!;
    const now = new Date('2026-12-25T00:00:00.000Z');
    const sub = {
      uid: 'u1', planId: 'advocate' as const, planVersion: 1, status: 'active' as const,
      currentPeriodStart: '2026-12-01T00:00:00.000Z', currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    };
    assert.equal(planMigrationDecision(sub, asNever({ ...chamber, status: 'live' }), now).effective, 'rejected');
    assert.equal(planMigrationDecision(sub, { ...chamber, status: 'draft' }, now).effective, 'rejected');
    assert.equal(
      planMigrationDecision(asNever({ ...sub, planId: 'bogus-plan' }), chamber, now).effective,
      'rejected'
    );
    const nanPrice = { ...chamber, prices: chamber.prices.map((p) => ({ ...p, amountPaise: Number.NaN })) };
    assert.equal(planMigrationDecision(sub, nanPrice, now).effective, 'rejected');
    assert.equal(planMigrationDecision(sub, chamber, new Date(Number.NaN)).effective, 'rejected');
    assert.equal(planMigrationDecision(asNever(null), chamber, now).effective, 'rejected');
    assert.equal(planMigrationDecision(sub, asNever(null), now).effective, 'rejected');
    const student = getSeedPlan('student')!;
    assert.equal(
      planMigrationDecision(asNever({ ...sub, currentPeriodEnd: 'not-a-date' }), student, now).effective,
      'rejected'
    );
    // flipping target id: snapshot judges same-plan version bump once
    const target = { ...advocate, version: 2 };
    Object.defineProperty(target, 'id', { enumerable: true, get: flip('advocate', 'chamber') });
    assert.equal(planMigrationDecision(sub, asNever(target), now).effective, 'period-end');
  });

  it('org seats: bogus plan seats never yield NaN/unbounded limit', () => {
    const chamber = getSeedPlan('chamber')!;
    const sub = {
      uid: 'u1', planId: 'chamber' as const, planVersion: 1, status: 'active' as const,
      currentPeriodStart: CREATED, currentPeriodEnd: '2027-01-01T00:00:00.000Z', seats: 9999,
    };
    for (const seatsIncluded of [Number.NaN, '999', -1, 0, 1.5]) {
      const r = evaluateOrgSeats(asNever({ ...chamber, seatsIncluded }), sub, 1);
      assert.equal(r.allowed, false);
      assert.equal(r.seatLimit, 0);
    }
    assert.equal(evaluateOrgSeats(asNever(null), sub, 1).allowed, false);
  });
});

describe('billing-state-machine fail-closed residuals', () => {
  it('bogus status/event incl. prototype keys never transition', () => {
    for (const ev of ['constructor', '__proto__', 'toString', 'payment.bogus', '', 42, null]) {
      assert.equal(canTransition('active', asNever(ev)), false);
      assert.throws(() => applyBillingEvent({ status: 'active', cancelAtPeriodEnd: false }, asNever(ev)),
        IllegalBillingTransitionError);
    }
    for (const from of ['constructor', 'bogus', '', null, 42]) {
      assert.equal(canTransition(asNever(from), 'payment.succeeded'), false);
      assert.throws(
        () => applyBillingEvent(asNever({ status: from, cancelAtPeriodEnd: false }), 'payment.succeeded'),
        IllegalBillingTransitionError
      );
    }
    assert.throws(() => applyBillingEvent(asNever(null), 'payment.succeeded'), IllegalBillingTransitionError);
  });

  it('truthy-string cancel flag and flipping getters fail closed / snapshot once', () => {
    assert.throws(
      () => applyBillingEvent(asNever({ status: 'active', cancelAtPeriodEnd: 'false' }), 'payment.succeeded'),
      IllegalBillingTransitionError
    );
    const state = { status: 'active' as const, cancelAtPeriodEnd: false };
    Object.defineProperty(state, 'cancelAtPeriodEnd', { enumerable: true, get: flip<boolean>(false, 'yes' as never) });
    const next = applyBillingEvent(state, 'payment.succeeded');
    assert.equal(next.cancelAtPeriodEnd, false);
    const flipping = { cancelAtPeriodEnd: false };
    Object.defineProperty(flipping, 'status', { enumerable: true, get: flip('active', 'cancelled') });
    assert.equal(applyBillingEvent(asNever(flipping), 'subscription.cancel_scheduled').status, 'active');
  });
});

describe('webhook fail-closed residuals', () => {
  it('sign/verify refuse malformed secret, body, timestamp, duplicate header parts', () => {
    assert.throws(() => signWebhookPayload('{}', ''));
    assert.throws(() => signWebhookPayload(asNever(42), 'secret'));
    assert.throws(() => signWebhookPayloadWithTimestamp('{}', 'secret', Number.NaN));
    assert.equal(verifyWebhookSignature('{}', 'sha256=' + 'a'.repeat(64), asNever(123)), false);
    assert.equal(verifyWebhookSignature(asNever(null), 'sha256=' + 'a'.repeat(64), 'secret'), false);
    const header = signWebhookPayloadWithTimestamp('{}', 'secret', 1_700_000_000);
    assert.equal(
      checkWebhookSignatureWithTimestamp('{}', `${header},t=1700000000`, 'secret', { nowSeconds: 1_700_000_000 }).ok,
      false
    );
    assert.equal(checkWebhookSignatureWithTimestamp('{}', header, 'secret', asNever(null)).ok, false);
  });

  it('parse rejects whitespace ids and malformed optional fields instead of dropping them', () => {
    const base = { id: 'evt_1', type: 'payment.succeeded', subscriptionId: 'sub_1' };
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, id: '   ' })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, subscriptionId: '  ' })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, amountPaise: '100' })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, amountPaise: 1e20 })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, createdAt: 'not-a-date' })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({ ...base, uid: '' })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify(base)).ok, true);
  });

  it('store: bogus capacity, malformed event/state, malformed createdAt never grant', () => {
    for (const cap of [Number.NaN, 0, -1, 1.5, '10']) {
      assert.throws(() => new BillingEventStore(asNever(cap)));
    }
    const store = new BillingEventStore();
    const state = { status: 'incomplete' as const, cancelAtPeriodEnd: false };
    const bogusType = store.process(
      asNever({ id: 'e1', type: 'constructor', subscriptionId: 's1' }), state);
    assert.notEqual(bogusType.outcome, 'applied');
    assert.equal(bogusType.grantsEntitlement, false);
    const bogusAmount = store.process(
      asNever({ id: 'e2', type: 'checkout.completed', subscriptionId: 's1', amountPaise: 'x' }), state);
    assert.equal(bogusAmount.grantsEntitlement, false);
    assert.notEqual(bogusAmount.outcome, 'applied');
    const bogusDate = store.process(
      asNever({ id: 'e3', type: 'checkout.completed', subscriptionId: 's1', createdAt: 'junk' }), state);
    assert.equal(bogusDate.grantsEntitlement, false);
    const bogusState = store.process(
      { id: 'e4', type: 'checkout.completed', subscriptionId: 's1' },
      asNever({ status: 'bogus', cancelAtPeriodEnd: 'false' }));
    assert.equal(bogusState.grantsEntitlement, false);
    assert.notEqual(bogusState.outcome, 'applied');
    // flipping event id: recorded under the snapshotted id only
    const ev: Record<string, unknown> = { type: 'checkout.completed', subscriptionId: 's9' };
    Object.defineProperty(ev, 'id', { enumerable: true, get: flip('evt_flip', 'evt_other') });
    const applied = store.process(asNever(ev), state);
    assert.equal(applied.outcome, 'applied');
    assert.equal(store.has('evt_flip'), true);
    assert.equal(store.has('evt_other'), false);
    assert.throws(() => store.quarantine(asNever(''), 'x.y'));
    assert.throws(() => store.quarantine('evt_q', asNever(42)));
  });

  it('restoreState validates fully before swapping (no half-restore replay bypass)', () => {
    const store = new BillingEventStore();
    const state = { status: 'incomplete' as const, cancelAtPeriodEnd: false };
    store.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' }, state);
    assert.throws(() => store.restoreState(asNever({
      seen: [['evt_2', { fingerprint: 'x', outcome: 'applied', state: { status: 'bogus', cancelAtPeriodEnd: false } }]],
      lastAppliedAt: [], quarantineLog: [],
    })));
    assert.equal(store.has('evt_1'), true); // untouched
    assert.throws(() => store.restoreState(asNever({
      seen: [], lastAppliedAt: [['s1', 'yesterday']], quarantineLog: [],
    })));
    assert.equal(store.has('evt_1'), true);
    const replay = store.process({ id: 'evt_1', type: 'checkout.completed', subscriptionId: 's1' }, state);
    assert.equal(replay.outcome, 'duplicate');
    assert.equal(replay.grantsEntitlement, false);
  });
});

describe('invoice-sandbox fail-closed residuals', () => {
  it('flipping line/gstin getters snapshot once; non-ISO and rollover dates refuse', () => {
    const line: Record<string, unknown> = { description: 'Plan', unitPricePaise: 10000, gstRateBps: 1800 };
    Object.defineProperty(line, 'quantity', { enumerable: true, get: flip(1, 999) });
    const draft = createSandboxInvoiceDraft({
      sequence: 1, supplierStateCode: '03', placeOfSupplyStateCode: '03',
      buyerLabel: 'Buyer', createdAt: CREATED, lines: asNever([line]),
    });
    assert.equal(draft.lines[0].quantity, 1);
    assert.equal(verifySandboxInvoiceTotals(draft), true);
    for (const createdAt of ['Dec 25 2026', '2026-02-30T10:00:00.000Z', '2026-12-25']) {
      assert.throws(() => createSandboxInvoiceDraft({
        sequence: 1, supplierStateCode: '03', placeOfSupplyStateCode: '03',
        buyerLabel: 'Buyer', createdAt, lines: [{ description: 'P', quantity: 1, unitPricePaise: 1, gstRateBps: 0 }],
      }));
    }
    assert.equal(checkSandboxGstinFormat('99ABCDE1234F1Z5').formatValid, false);
  });

  it('transition verifies totals/status and snapshots markers (tampered paid claim refused)', () => {
    const invoice = paidInvoice();
    const issued = transitionSandboxInvoice(
      createSandboxInvoiceDraft({
        sequence: 2, supplierStateCode: '03', placeOfSupplyStateCode: '03', buyerLabel: 'B',
        createdAt: CREATED, lines: [{ description: 'P', quantity: 1, unitPricePaise: 100, gstRateBps: 0 }],
      }), 'issue', ISSUED);
    assert.throws(() => transitionSandboxInvoice({ ...issued, grandTotalPaise: 999999 }, 'pay', PAID));
    assert.throws(() => transitionSandboxInvoice(asNever({ ...issued, status: 'bogus' }), 'pay', PAID));
    const flipping = { ...issued };
    Object.defineProperty(flipping, 'liveIssuance', { enumerable: true, get: flip(false, true) });
    const paid = transitionSandboxInvoice(asNever(flipping), 'pay', PAID);
    assert.equal(paid.liveIssuance, false);
    assert.equal(paid.status, 'paid');
    assert.equal(verifySandboxInvoiceTotals(asNever({ ...invoice, status: 'bogus' })), false);
    assert.equal(verifySandboxInvoiceTotals(asNever({ ...invoice, supplyType: 'bogus', cgstTotalPaise: 0, sgstTotalPaise: 0, igstTotalPaise: 0, totalTaxPaise: 0, grandTotalPaise: invoice.subtotalPaise })), false);
  });

  it('credit note / void snapshot invoice and refuse tampered documents', () => {
    const invoice = paidInvoice();
    const flipping = { ...invoice };
    Object.defineProperty(flipping, 'grandTotalPaise', { enumerable: true, get: flip(invoice.grandTotalPaise, 999999999) });
    assert.throws(() => createSandboxCreditNote({
      invoice: asNever(flipping), sequence: 1, reason: 'r', createdAt: AT,
      lines: [{ description: 'P', quantity: 1, unitPricePaise: 99999999, gstRateBps: 0 }],
    }));
    const note = createSandboxCreditNote({
      invoice, sequence: 1, reason: 'r', createdAt: AT,
      lines: [{ description: 'P', quantity: 1, unitPricePaise: 100, gstRateBps: 0 }],
    });
    assert.throws(() => voidSandboxCreditNote({ ...note, grandTotalPaise: 999999 }, AT));
    const flipNote = { ...note };
    Object.defineProperty(flipNote, 'liveIssuance', { enumerable: true, get: flip(false, true) });
    assert.equal(voidSandboxCreditNote(asNever(flipNote), AT).liveIssuance, false);
  });
});

describe('refund-sandbox fail-closed residuals', () => {
  it('flipping invoice totals between verify and allocation cannot inflate refund', () => {
    const invoice = paidInvoice();
    const flipping = { ...invoice };
    // verify reads subtotal first (real), allocation would re-read inflated
    Object.defineProperty(flipping, 'subtotalPaise', { enumerable: true, get: flip(invoice.subtotalPaise, 99999999) });
    const refund = createSandboxRefund(refundInput({ invoice: asNever(flipping) }));
    assert.equal(refund.grossRefundPaise, 58941);
    assert.ok(refund.taxableReversalPaise <= invoice.subtotalPaise);
    assert.equal(verifySandboxRefundAmounts(refund), true);
  });

  it('bogus prior-refund status does not free balance; duplicate priors refuse', () => {
    const invoice = paidInvoice();
    const prior = createSandboxRefund(refundInput({ invoice }));
    const bogusPrior = { ...prior, status: 'bogus' } as unknown as SandboxRefund;
    assert.throws(() => remainingRefundablePaise(invoice, [bogusPrior]));
    assert.throws(() => remainingRefundablePaise(invoice, [prior, prior]));
    assert.equal(remainingRefundablePaise(invoice, [prior]), invoice.grandTotalPaise - prior.grossRefundPaise);
  });

  it('verify/transition reject bogus status/kind/supply and flipping amounts', () => {
    const refund = createSandboxRefund(refundInput());
    assert.equal(verifySandboxRefundAmounts(asNever({ ...refund, status: 'bogus' })), false);
    assert.equal(verifySandboxRefundAmounts(asNever({ ...refund, kind: 'bogus' })), false);
    assert.equal(verifySandboxRefundAmounts(asNever({ ...refund, supplyType: 'bogus' })), false);
    assert.equal(verifySandboxRefundAmounts(asNever({ ...refund, remainingAfterPaise: 'x' })), false);
    const flipping = { ...refund };
    Object.defineProperty(flipping, 'grossRefundPaise', { enumerable: true, get: flip(refund.grossRefundPaise, 1) });
    const approved = transitionSandboxRefund(asNever(flipping), 'approve', AT);
    assert.equal(approved.grossRefundPaise, refund.grossRefundPaise);
    assert.equal(approved.status, 'approved');
  });

  it('ledger: flipping key cannot overwrite prior; malformed priorRefunds refuse typed', () => {
    const ledger = new SandboxRefundLedger();
    ledger.submit(refundInput());
    const evil = refundInput({ amountPaise: 100 });
    Object.defineProperty(evil, 'idempotencyKey', { enumerable: true, get: flip('refund-req-9999', 'refund-req-0001') });
    ledger.submit(evil); // snapshotted as the new key; prior never overwritten
    assert.equal(ledger.size, 2);
    assert.equal(ledger.getByIdempotencyKey('refund-req-9999')?.grossRefundPaise, 100);
    assert.equal(ledger.getByIdempotencyKey('refund-req-0001')?.grossRefundPaise, 58941);
    assert.throws(() => createSandboxRefund(refundInput({ priorRefunds: asNever({}) })));
    assert.throws(() => createSandboxRefund(refundInput({ createdAt: 'Dec 27 2026' })));
    // restore validates before swapping
    assert.throws(() => ledger.restoreState(asNever({ refunds: [{ bogus: true }] })));
    assert.equal(ledger.size, 2);
    assert.equal(ledger.getByIdempotencyKey('refund-req-0001')?.grossRefundPaise, 58941);
  });
});

describe('usage-ledger fail-closed residuals', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  it('malformed account/reservations never inflate available credits', () => {
    assert.throws(() => createUsageAccount('', '2026-12', 10), UsageLedgerError);
    assert.throws(() => createUsageAccount('u1', 'bogus', 10), UsageLedgerError);
    const account = createUsageAccount('u1', '2026-12', 10);
    const tampered = {
      ...account,
      reservations: {
        k1: {
          idempotencyKey: 'k1', feature: 'ai.tutor', cost: -100, status: 'committed',
          reservedAt: now.toISOString(), expiresAt: now.toISOString(), settledAt: now.toISOString(),
        },
      },
    };
    assert.throws(() => summarizeUsage(asNever(tampered), now), UsageLedgerError);
    assert.throws(() => reserveCredits(asNever(tampered),
      { idempotencyKey: 'k2', feature: 'ai.tutor', cost: 50, now }), UsageLedgerError);
    const bogusStatus = structuredClone(tampered);
    (bogusStatus.reservations.k1 as Record<string, unknown>).cost = 5;
    (bogusStatus.reservations.k1 as Record<string, unknown>).status = 'bogus';
    assert.throws(() => summarizeUsage(asNever(bogusStatus), now), UsageLedgerError);
  });

  it('reserve snapshots input, validates feature/key/now; settle validates key/date/expiry', () => {
    const account = createUsageAccount('u1', '2026-12', 10);
    assert.throws(() => reserveCredits(account,
      { idempotencyKey: 'k1', feature: asNever('bogus.feature'), cost: 1, now }), UsageLedgerError);
    assert.throws(() => reserveCredits(account,
      { idempotencyKey: asNever(123), feature: 'ai.tutor', cost: 1, now }), UsageLedgerError);
    assert.throws(() => reserveCredits(account,
      { idempotencyKey: '   ', feature: 'ai.tutor', cost: 1, now }), UsageLedgerError);
    assert.throws(() => reserveCredits(account,
      { idempotencyKey: 'k1', feature: 'ai.tutor', cost: 1, now: new Date(Number.NaN) }), UsageLedgerError);
    const input: Record<string, unknown> = { idempotencyKey: 'k-flip', feature: 'ai.tutor', now };
    Object.defineProperty(input, 'cost', { enumerable: true, get: flip(3, 0) });
    const r = reserveCredits(account, asNever(input));
    assert.equal(r.reservation.cost, 3);
    assert.throws(() => commitCredits(r.account, asNever({}), now), UsageLedgerError);
    assert.throws(() => commitCredits(r.account, 'k-flip', asNever('tomorrow')), UsageLedgerError);
    // malformed expiresAt on a reserved entry must not commit
    const badExpiry = structuredClone(r.account);
    badExpiry.reservations['k-flip'].expiresAt = 'junk';
    assert.throws(() => commitCredits(badExpiry, 'k-flip', now), UsageLedgerError);
    assert.equal(releaseCredits(r.account, 'k-flip', now).reservations['k-flip'].status, 'released');
  });
});

describe('renewal plan/scheduler/executor fail-closed residuals', () => {
  it('planner: truthy-string cancel flag, bogus schedule/uid snapshot refuse', () => {
    const now = '2026-12-22T00:00:00.000Z';
    assert.equal(planSubscriptionRenewal({
      subscription: asNever(renewalSub({ cancelAtPeriodEnd: 'false' })), now,
    }).action, 'refused');
    assert.equal(planSubscriptionRenewal({
      subscription: asNever(renewalSub()), now, dunningScheduleDays: asNever({}),
    }).action, 'refused');
    assert.equal(planSubscriptionRenewal({
      subscription: asNever(renewalSub({ uid: '__proto__' })), now,
    }).action, 'refused');
    assert.equal(planSubscriptionRenewal(asNever(null)).action, 'refused');
    // flipping uid: decision uid/planKey come from the validated snapshot
    const sub = renewalSub();
    Object.defineProperty(sub, 'uid', { enumerable: true, get: flip('user-1', 'victim-2') });
    const d = planSubscriptionRenewal({ subscription: asNever(sub), now });
    assert.equal(d.uid, 'user-1');
    assert.ok(d.planKey.includes('user-1'));
    assert.equal(planSubscriptionRenewals(asNever(null)).length, 0);
  });

  it('executor: live-mode decision, plan-key/action mismatch, string applied keys refuse', () => {
    const sub = renewalSub();
    const state = createSandboxRenewalState([asNever(sub)]);
    const decision = planSubscriptionRenewal({ subscription: asNever(sub), now: '2027-01-01T00:00:00.000Z' });
    assert.equal(decision.action, 'renewal-due');
    assert.equal(applyRenewalPlanDecision(state, asNever({ ...decision, mode: 'live' })).outcome, 'refused');
    assert.equal(applyRenewalPlanDecision(state, asNever({ ...decision, action: 'expire' })).outcome, 'refused');
    assert.equal(applyRenewalPlanDecision(state, asNever({ ...decision, dunningStep: 'x' })).outcome, 'refused');
    const stringKeys = { subscriptions: state.subscriptions, appliedPlanKeys: decision.planKey };
    assert.equal(applyRenewalPlanDecision(asNever(stringKeys), decision).outcome, 'refused');
    const bogusSubState = createSandboxRenewalState([asNever(renewalSub({ status: 'bogus' }))]);
    assert.equal(applyRenewalPlanDecision(bogusSubState, decision).outcome, 'refused');
    assert.throws(() => createSandboxRenewalState([asNever(renewalSub({ uid: '__proto__' }))]));
    assert.throws(() => createSandboxRenewalState(asNever(null)));
    // flipping decision action after validation snapshot
    const flipping = { ...decision };
    Object.defineProperty(flipping, 'action', { enumerable: true, get: flip('renewal-due', 'expire') });
    const applied = applyRenewalPlanDecision(state, asNever(flipping));
    assert.equal(applied.outcome, 'applied');
    assert.equal(applied.state.subscriptions['user-1'].status, 'active');
  });

  it('scheduler: malformed batch/options/state refuse whole run; audit cannot mutate summary', () => {
    const sub = renewalSub();
    const state = createSandboxRenewalState([asNever(sub)]);
    const opts = { now: '2026-12-22T00:00:00.000Z' };
    assert.equal(runRenewalSchedulerDryRun(state, asNever(null), opts).outcome, 'refused');
    assert.equal(runRenewalSchedulerDryRun(state, [asNever(sub)], asNever(null)).outcome, 'refused');
    assert.equal(runRenewalSchedulerDryRun(asNever({ subscriptions: null, appliedPlanKeys: [] }),
      [asNever(sub)], opts).outcome, 'refused');
    assert.equal(runRenewalSchedulerDryRun(state, [asNever(sub)],
      { now: new Date(Number.NaN) }).outcome, 'refused');
    const r = runRenewalSchedulerDryRun(state, [asNever(sub)], {
      ...opts,
      onAuditSummary: (s) => { (s as unknown as Record<string, unknown>).refused = 999; (s as unknown as Record<string, unknown>).dryRun = false; },
    });
    assert.equal(r.summary.refused, 0);
    assert.equal(r.summary.dryRun, true);
    // flipping batch uid cannot bypass duplicate detection into applying twice
    const a = renewalSub();
    const b = renewalSub();
    Object.defineProperty(b, 'uid', { enumerable: true, get: flip('user-2', 'user-1') });
    const dup = runRenewalSchedulerDryRun(state, [asNever(a), asNever(b)],
      { now: '2027-01-01T00:00:00.000Z' });
    assert.ok(dup.summary.applied <= 1);
  });
});

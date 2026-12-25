import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSandboxInvoiceDraft,
  transitionSandboxInvoice,
  type SandboxInvoice,
} from '../../lib/commercial/invoice-sandbox';
import {
  SandboxRefundError,
  SandboxRefundLedger,
  createSandboxRefund,
  formatSandboxRefundNumber,
  remainingRefundablePaise,
  transitionSandboxRefund,
  verifySandboxRefundAmounts,
  type SandboxRefund,
  type SandboxRefundInput,
} from '../../lib/commercial/refund-sandbox';

const CREATED = '2026-12-25T10:00:00.000Z';
const ISSUED = '2026-12-25T11:00:00.000Z';
const PAID = '2026-12-26T09:00:00.000Z';
const AT = '2026-12-27T09:00:00.000Z';
const AT2 = '2026-12-27T10:00:00.000Z';
const AT3 = '2026-12-27T11:00:00.000Z';
const AT4 = '2026-12-27T12:00:00.000Z';

// Intra-state: taxable 99900, CGST 8991, SGST 8991, grand 117882.
function paidInvoice(placeOfSupplyStateCode = '03'): SandboxInvoice {
  const draft = createSandboxInvoiceDraft({
    sequence: 1,
    supplierStateCode: '03',
    placeOfSupplyStateCode,
    buyerLabel: 'Sandbox Buyer',
    createdAt: CREATED,
    lines: [
      { description: 'Advocate plan (sandbox)', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 },
    ],
  });
  return transitionSandboxInvoice(transitionSandboxInvoice(draft, 'issue', ISSUED), 'pay', PAID);
}

function input(over: Partial<SandboxRefundInput> = {}): SandboxRefundInput {
  return {
    invoice: paidInvoice(),
    refundSequence: 1,
    creditNoteSequence: 1,
    idempotencyKey: 'refund-req-0001',
    reason: 'Sandbox partial refund',
    createdAt: AT,
    mode: 'partial',
    amountPaise: 58941, // exactly half of 117882
    ...over,
  };
}

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof SandboxRefundError, `expected SandboxRefundError, got ${String(err)}`);
    assert.equal((err as SandboxRefundError).code, code);
    return true;
  });
}

describe('sandbox refund numbering and markers', () => {
  it('formats refund numbers with SANDBOX prefix and reuses credit-note numbering', () => {
    assert.equal(formatSandboxRefundNumber(1), 'SANDBOX-RF-000001');
    assert.equal(formatSandboxRefundNumber(42), 'SANDBOX-RF-000042');
    expectCode(() => formatSandboxRefundNumber(0), 'INVALID_SEQUENCE');
    expectCode(() => formatSandboxRefundNumber(1.5), 'INVALID_SEQUENCE');
    const refund = createSandboxRefund(input());
    assert.equal(refund.refundNumber, 'SANDBOX-RF-000001');
    assert.equal(refund.creditNote.creditNoteNumber, 'SANDBOX-CN-000001');
    assert.equal(refund.creditNote.invoiceNumber, refund.invoiceNumber);
  });

  it('is always sandbox-only with provider OFF and no live issuance', () => {
    const refund = createSandboxRefund(input());
    assert.equal(refund.sandboxOnly, true);
    assert.equal(refund.liveIssuance, false);
    assert.equal(refund.taxAdvice, false);
    assert.equal(refund.provider, 'off');
    assert.equal(refund.providerRefundId, null);
    assert.equal(refund.providerCallMade, false);
    assert.equal(refund.creditNote.liveIssuance, false);
    assert.equal(refund.creditNote.sandboxOnly, true);
    assert.match(refund.watermark, /SANDBOX/);
    assert.equal(refund.currency, 'INR');
    assert.ok(Object.isFrozen(refund));
    assert.ok(Object.isFrozen(refund.creditNote));
  });
});

describe('GST reversal computation (deterministic paise)', () => {
  it('partial refund of exactly half reverses half of each component', () => {
    const refund = createSandboxRefund(input());
    assert.equal(refund.kind, 'partial');
    assert.equal(refund.grossRefundPaise, 58941);
    assert.equal(refund.taxableReversalPaise, 49950);
    assert.equal(refund.cgstReversalPaise, 4496); // 8991/2 = 4495.5; CGST takes odd paise, as on invoice
    assert.equal(refund.sgstReversalPaise, 4495);
    assert.equal(refund.igstReversalPaise, 0);
    assert.equal(refund.totalTaxReversalPaise, 8991);
    assert.equal(
      refund.taxableReversalPaise + refund.totalTaxReversalPaise,
      refund.grossRefundPaise,
    );
    assert.equal(verifySandboxRefundAmounts(refund), true);
  });

  it('allocation is deterministic across repeated computation', () => {
    const a = createSandboxRefund(input({ amountPaise: 10001 }));
    const b = createSandboxRefund(input({ amountPaise: 10001 }));
    assert.deepEqual(
      [a.taxableReversalPaise, a.cgstReversalPaise, a.sgstReversalPaise, a.igstReversalPaise],
      [b.taxableReversalPaise, b.cgstReversalPaise, b.sgstReversalPaise, b.igstReversalPaise],
    );
    assert.equal(
      a.taxableReversalPaise + a.cgstReversalPaise + a.sgstReversalPaise + a.igstReversalPaise,
      10001,
    );
  });

  it('inter-state refund reverses IGST only', () => {
    const refund = createSandboxRefund(
      input({ invoice: paidInvoice('07'), mode: 'full', amountPaise: undefined }),
    );
    assert.equal(refund.igstReversalPaise, 17982);
    assert.equal(refund.cgstReversalPaise, 0);
    assert.equal(refund.sgstReversalPaise, 0);
  });

  it('full refund reverses the entire invoice exactly', () => {
    const invoice = paidInvoice();
    const refund = createSandboxRefund(input({ invoice, mode: 'full', amountPaise: undefined }));
    assert.equal(refund.kind, 'full');
    assert.equal(refund.grossRefundPaise, invoice.grandTotalPaise);
    assert.equal(refund.taxableReversalPaise, invoice.subtotalPaise);
    assert.equal(refund.cgstReversalPaise, invoice.cgstTotalPaise);
    assert.equal(refund.sgstReversalPaise, invoice.sgstTotalPaise);
    assert.equal(refund.totalTaxReversalPaise, invoice.totalTaxPaise);
    assert.equal(refund.remainingAfterPaise, 0);
  });

  it('partial then refunding the remainder reconciles to the invoice to the paise', () => {
    const invoice = paidInvoice();
    const first = createSandboxRefund(input({ invoice, amountPaise: 10001 }));
    assert.equal(remainingRefundablePaise(invoice, [first]), invoice.grandTotalPaise - 10001);
    const rest = createSandboxRefund(
      input({
        invoice,
        refundSequence: 2,
        creditNoteSequence: 2,
        idempotencyKey: 'refund-req-0002',
        mode: 'full',
        amountPaise: undefined,
        priorRefunds: [first],
      }),
    );
    assert.equal(rest.kind, 'full');
    assert.equal(first.taxableReversalPaise + rest.taxableReversalPaise, invoice.subtotalPaise);
    assert.equal(first.cgstReversalPaise + rest.cgstReversalPaise, invoice.cgstTotalPaise);
    assert.equal(first.sgstReversalPaise + rest.sgstReversalPaise, invoice.sgstTotalPaise);
    assert.equal(first.grossRefundPaise + rest.grossRefundPaise, invoice.grandTotalPaise);
    assert.equal(remainingRefundablePaise(invoice, [first, rest]), 0);
  });

  it('verifySandboxRefundAmounts detects tampering', () => {
    const refund = createSandboxRefund(input());
    const tampered = { ...refund, cgstReversalPaise: refund.cgstReversalPaise + 1 } as SandboxRefund;
    assert.equal(verifySandboxRefundAmounts(tampered), false);
  });
});

describe('refund validation (fail closed)', () => {
  it('requires a paid sandbox invoice', () => {
    const draft = createSandboxInvoiceDraft({
      sequence: 1,
      supplierStateCode: '03',
      placeOfSupplyStateCode: '03',
      buyerLabel: 'Sandbox Buyer',
      createdAt: CREATED,
      lines: [{ description: 'x', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 }],
    });
    const issued = transitionSandboxInvoice(draft, 'issue', ISSUED);
    expectCode(() => createSandboxRefund(input({ invoice: draft })), 'INVOICE_NOT_PAID');
    expectCode(() => createSandboxRefund(input({ invoice: issued })), 'INVOICE_NOT_PAID');
    const fake = { ...paidInvoice(), liveIssuance: true } as unknown as SandboxInvoice;
    expectCode(() => createSandboxRefund(input({ invoice: fake })), 'NOT_SANDBOX');
  });

  it('rejects invalid amounts and mode/amount mismatches', () => {
    for (const amountPaise of [0, -1, 1.5, Number.NaN]) {
      expectCode(() => createSandboxRefund(input({ amountPaise })), 'INVALID_AMOUNT');
    }
    expectCode(() => createSandboxRefund(input({ amountPaise: undefined })), 'INVALID_AMOUNT');
    expectCode(
      () => createSandboxRefund(input({ mode: 'full', amountPaise: 100 })),
      'INVALID_AMOUNT',
    );
    expectCode(() => createSandboxRefund(input({ amountPaise: 117883 })), 'REFUND_EXCEEDS_INVOICE');
  });

  it('rejects refunds beyond the remaining balance after priors', () => {
    const invoice = paidInvoice();
    const first = createSandboxRefund(input({ invoice, amountPaise: 100000 }));
    expectCode(
      () =>
        createSandboxRefund(
          input({ invoice, idempotencyKey: 'refund-req-0009', amountPaise: 17883, priorRefunds: [first] }),
        ),
      'REFUND_EXCEEDS_INVOICE',
    );
    // Prior refund against a different invoice is refused.
    const other = createSandboxRefund(input({ amountPaise: 100 }));
    const otherInvoice = { ...invoice, invoiceNumber: 'SANDBOX-INV-000777' } as SandboxInvoice;
    expectCode(
      () => remainingRefundablePaise(otherInvoice, [other]),
      'PRIOR_REFUND_MISMATCH',
    );
  });

  it('void/rejected priors do not consume the refundable balance', () => {
    const invoice = paidInvoice();
    const first = createSandboxRefund(input({ invoice, amountPaise: 100000 }));
    const rejected = transitionSandboxRefund(first, 'reject', AT2);
    assert.equal(remainingRefundablePaise(invoice, [rejected]), invoice.grandTotalPaise);
  });

  it('requires reason, valid idempotency key and non-backdated timestamp', () => {
    expectCode(() => createSandboxRefund(input({ reason: ' ' })), 'INVALID_INPUT');
    for (const idempotencyKey of ['', 'x', 'has space', 'a'.repeat(129)]) {
      expectCode(() => createSandboxRefund(input({ idempotencyKey })), 'INVALID_IDEMPOTENCY_KEY');
    }
    expectCode(() => createSandboxRefund(input({ createdAt: PAID.replace('26', '24') })), 'INVALID_TIMESTAMP');
    expectCode(() => createSandboxRefund(input({ createdAt: 'junk' })), 'INVALID_TIMESTAMP');
  });
});

describe('refund state model', () => {
  it('requested -> approved -> credit-note-issued -> simulated-settled', () => {
    const requested = createSandboxRefund(input());
    assert.equal(requested.status, 'requested');
    assert.equal(requested.creditNote.status, 'draft');
    const approved = transitionSandboxRefund(requested, 'approve', AT2);
    assert.equal(approved.status, 'approved');
    const issued = transitionSandboxRefund(approved, 'issue-credit-note', AT3);
    assert.equal(issued.status, 'credit-note-issued');
    assert.equal(issued.creditNote.status, 'issued');
    assert.equal(issued.creditNote.issuedAt, AT3);
    const settled = transitionSandboxRefund(issued, 'simulate-settle', AT4);
    assert.equal(settled.status, 'simulated-settled');
    assert.equal(settled.provider, 'off');
    assert.equal(settled.providerCallMade, false);
    assert.equal(requested.status, 'requested'); // original untouched
  });

  it('reject and cancel paths; void only before settlement', () => {
    const requested = createSandboxRefund(input());
    assert.equal(transitionSandboxRefund(requested, 'reject', AT2).status, 'rejected');
    const approved = transitionSandboxRefund(requested, 'approve', AT2);
    assert.equal(transitionSandboxRefund(approved, 'cancel', AT3).status, 'cancelled');
    const issued = transitionSandboxRefund(approved, 'issue-credit-note', AT3);
    const voided = transitionSandboxRefund(issued, 'void', AT4);
    assert.equal(voided.status, 'void');
    assert.equal(voided.creditNote.status, 'void');
  });

  it('illegal transitions and backdated timestamps fail closed', () => {
    const requested = createSandboxRefund(input());
    expectCode(() => transitionSandboxRefund(requested, 'issue-credit-note', AT2), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxRefund(requested, 'simulate-settle', AT2), 'ILLEGAL_TRANSITION');
    const settled = transitionSandboxRefund(
      transitionSandboxRefund(
        transitionSandboxRefund(requested, 'approve', AT2),
        'issue-credit-note',
        AT3,
      ),
      'simulate-settle',
      AT4,
    );
    expectCode(() => transitionSandboxRefund(settled, 'void', AT4), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxRefund(requested, 'approve', CREATED), 'INVALID_TIMESTAMP');
    const fake = { ...requested, provider: 'razorpay' } as unknown as SandboxRefund;
    expectCode(() => transitionSandboxRefund(fake, 'approve', AT2), 'NOT_SANDBOX');
  });
});

describe('idempotency ledger (in-memory sandbox)', () => {
  it('same key + same request returns the prior refund as duplicate', () => {
    const ledger = new SandboxRefundLedger();
    assert.equal(ledger.durable, false);
    const first = ledger.submit(input());
    assert.equal(first.duplicate, false);
    const again = ledger.submit(input());
    assert.equal(again.duplicate, true);
    assert.equal(again.refund.refundNumber, first.refund.refundNumber);
    assert.equal(ledger.size, 1);
  });

  it('same key + different request is a conflict', () => {
    const ledger = new SandboxRefundLedger();
    ledger.submit(input());
    expectCode(() => ledger.submit(input({ amountPaise: 100 })), 'IDEMPOTENCY_CONFLICT');
    expectCode(() => ledger.submit(input({ reason: 'different' })), 'IDEMPOTENCY_CONFLICT');
  });

  it('ledger transitions update the stored record; unknown key fails', () => {
    const ledger = new SandboxRefundLedger();
    ledger.submit(input());
    const approved = ledger.applyTransition('refund-req-0001', 'approve', AT2);
    assert.equal(approved.status, 'approved');
    assert.equal(ledger.getByIdempotencyKey('refund-req-0001')?.status, 'approved');
    assert.equal(ledger.getByIdempotencyKey('nope'), null);
    expectCode(() => ledger.applyTransition('nope', 'approve', AT2), 'UNKNOWN_IDEMPOTENCY_KEY');
  });
});

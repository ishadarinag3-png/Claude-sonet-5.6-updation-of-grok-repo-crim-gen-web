import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SandboxInvoiceError,
  checkSandboxGstinFormat,
  createSandboxCreditNote,
  createSandboxInvoiceDraft,
  createSandboxInvoiceSeries,
  formatSandboxCreditNoteNumber,
  formatSandboxInvoiceNumber,
  transitionSandboxInvoice,
  verifySandboxInvoiceTotals,
  voidSandboxCreditNote,
  type SandboxInvoice,
  type SandboxInvoiceInput,
} from '../../lib/commercial/invoice-sandbox';

const CREATED = '2026-12-25T10:00:00.000Z';
const ISSUED = '2026-12-25T11:00:00.000Z';
const PAID = '2026-12-26T09:00:00.000Z';

function input(over: Partial<SandboxInvoiceInput> = {}): SandboxInvoiceInput {
  return {
    sequence: 1,
    supplierStateCode: '03', // Punjab (format/range check only)
    placeOfSupplyStateCode: '03',
    buyerLabel: 'Sandbox Buyer',
    createdAt: CREATED,
    lines: [
      { description: 'Advocate plan (sandbox)', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 },
    ],
    ...over,
  };
}

function issuedInvoice(over: Partial<SandboxInvoiceInput> = {}): SandboxInvoice {
  return transitionSandboxInvoice(createSandboxInvoiceDraft(input(over)), 'issue', ISSUED);
}

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof SandboxInvoiceError, `expected SandboxInvoiceError, got ${String(err)}`);
    assert.equal((err as SandboxInvoiceError).code, code);
    return true;
  });
}

describe('sandbox numbering', () => {
  it('formats sequential numbers with explicit SANDBOX prefix', () => {
    assert.equal(formatSandboxInvoiceNumber(1), 'SANDBOX-INV-000001');
    assert.equal(formatSandboxInvoiceNumber(42), 'SANDBOX-INV-000042');
    assert.equal(formatSandboxCreditNoteNumber(7), 'SANDBOX-CN-000007');
  });

  it('rejects non-positive / float sequences', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expectCode(() => formatSandboxInvoiceNumber(bad), 'INVALID_SEQUENCE');
    }
  });

  it('series allocates monotonically and deterministically', () => {
    const series = createSandboxInvoiceSeries();
    assert.equal(series.peek(), 'SANDBOX-INV-000001');
    assert.equal(series.allocate(), 'SANDBOX-INV-000001');
    assert.equal(series.allocate(), 'SANDBOX-INV-000002');
    assert.equal(series.peek(), 'SANDBOX-INV-000003');
    const resumed = createSandboxInvoiceSeries(100);
    assert.equal(resumed.allocate(), 'SANDBOX-INV-000100');
    expectCode(() => createSandboxInvoiceSeries(0), 'INVALID_SEQUENCE');
  });
});

describe('sandbox invoice draft computation', () => {
  it('intra-state: GST splits into CGST+SGST, no IGST', () => {
    const inv = createSandboxInvoiceDraft(input());
    assert.equal(inv.status, 'draft');
    assert.equal(inv.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(inv.supplyType, 'intra-state');
    // 99900 paise @ 18% = 17982 paise tax, split evenly.
    assert.equal(inv.lines[0].taxablePaise, 99900);
    assert.equal(inv.lines[0].taxPaise, 17982);
    assert.equal(inv.lines[0].cgstPaise, 8991);
    assert.equal(inv.lines[0].sgstPaise, 8991);
    assert.equal(inv.lines[0].igstPaise, 0);
    assert.equal(inv.subtotalPaise, 99900);
    assert.equal(inv.totalTaxPaise, 17982);
    assert.equal(inv.grandTotalPaise, 117882);
    assert.equal(verifySandboxInvoiceTotals(inv), true);
  });

  it('inter-state: GST is IGST only', () => {
    const inv = createSandboxInvoiceDraft(input({ placeOfSupplyStateCode: '07' }));
    assert.equal(inv.supplyType, 'inter-state');
    assert.equal(inv.lines[0].igstPaise, 17982);
    assert.equal(inv.lines[0].cgstPaise, 0);
    assert.equal(inv.lines[0].sgstPaise, 0);
    assert.equal(inv.igstTotalPaise, 17982);
    assert.equal(inv.grandTotalPaise, 117882);
    assert.equal(verifySandboxInvoiceTotals(inv), true);
  });

  it('odd-paise intra-state tax: CGST takes the odd paise, split reconciles', () => {
    // 101 paise @ 18% = 18.18 -> 18 paise (even); use 103 @ 18% = 18.54 -> 19 (odd).
    const inv = createSandboxInvoiceDraft(
      input({ lines: [{ description: 'x', quantity: 1, unitPricePaise: 103, gstRateBps: 1800 }] }),
    );
    assert.equal(inv.lines[0].taxPaise, 19);
    assert.equal(inv.lines[0].cgstPaise, 10);
    assert.equal(inv.lines[0].sgstPaise, 9);
    assert.equal(inv.lines[0].cgstPaise + inv.lines[0].sgstPaise, inv.lines[0].taxPaise);
  });

  it('rounds half-up at line level (exact .5 paise rounds up, below rounds down)', () => {
    // 25 paise @ 18% = 4.5 -> 5. 24 paise @ 18% = 4.32 -> 4.
    const up = createSandboxInvoiceDraft(
      input({ lines: [{ description: 'x', quantity: 1, unitPricePaise: 25, gstRateBps: 1800 }] }),
    );
    assert.equal(up.lines[0].taxPaise, 5);
    const down = createSandboxInvoiceDraft(
      input({ lines: [{ description: 'x', quantity: 1, unitPricePaise: 24, gstRateBps: 1800 }] }),
    );
    assert.equal(down.lines[0].taxPaise, 4);
  });

  it('multi-line totals reconcile exactly (sum of rounded lines, no drift)', () => {
    const inv = createSandboxInvoiceDraft(
      input({
        lines: [
          { description: 'a', quantity: 3, unitPricePaise: 3333, gstRateBps: 1800 },
          { description: 'b', quantity: 2, unitPricePaise: 101, gstRateBps: 500 },
          { description: 'free', quantity: 1, unitPricePaise: 0, gstRateBps: 0 },
        ],
      }),
    );
    const lineTax = inv.lines.reduce((s, l) => s + l.taxPaise, 0);
    const lineTaxable = inv.lines.reduce((s, l) => s + l.taxablePaise, 0);
    assert.equal(inv.totalTaxPaise, lineTax);
    assert.equal(inv.subtotalPaise, lineTaxable);
    assert.equal(inv.grandTotalPaise, inv.subtotalPaise + inv.totalTaxPaise);
    assert.equal(inv.totalTaxPaise, inv.cgstTotalPaise + inv.sgstTotalPaise + inv.igstTotalPaise);
    assert.equal(verifySandboxInvoiceTotals(inv), true);
  });

  it('every output is explicitly sandbox-only, not tax advice, not live issuance', () => {
    const inv = createSandboxInvoiceDraft(input());
    assert.equal(inv.sandboxOnly, true);
    assert.equal(inv.taxAdvice, false);
    assert.equal(inv.liveIssuance, false);
    assert.match(inv.watermark, /SANDBOX/);
    assert.match(inv.watermark, /NOT A TAX INVOICE/);
    assert.equal(inv.currency, 'INR');
  });

  it('invoice and lines are frozen (immutable value object)', () => {
    const inv = createSandboxInvoiceDraft(input());
    assert.ok(Object.isFrozen(inv));
    assert.ok(Object.isFrozen(inv.lines));
    assert.ok(Object.isFrozen(inv.lines[0]));
  });
});

describe('sandbox invoice input validation (fail closed)', () => {
  it('rejects float / negative / zero-quantity line values', () => {
    const badLines = [
      [{ description: 'x', quantity: 1, unitPricePaise: 99.5, gstRateBps: 1800 }],
      [{ description: 'x', quantity: 1, unitPricePaise: -100, gstRateBps: 1800 }],
      [{ description: 'x', quantity: 0, unitPricePaise: 100, gstRateBps: 1800 }],
      [{ description: 'x', quantity: 1.5, unitPricePaise: 100, gstRateBps: 1800 }],
      [{ description: 'x', quantity: -2, unitPricePaise: 100, gstRateBps: 1800 }],
      [{ description: 'x', quantity: 1, unitPricePaise: 100, gstRateBps: -1 }],
      [{ description: 'x', quantity: 1, unitPricePaise: 100, gstRateBps: 10001 }],
      [{ description: 'x', quantity: 1, unitPricePaise: 100, gstRateBps: 17.5 }],
      [{ description: '  ', quantity: 1, unitPricePaise: 100, gstRateBps: 1800 }],
      [],
    ];
    for (const lines of badLines) {
      expectCode(() => createSandboxInvoiceDraft(input({ lines })), 'INVALID_LINE');
    }
  });

  it('rejects malformed state codes', () => {
    for (const code of ['3', '003', 'AB', '00', '39', '']) {
      expectCode(() => createSandboxInvoiceDraft(input({ supplierStateCode: code })), 'INVALID_STATE_CODE');
      expectCode(
        () => createSandboxInvoiceDraft(input({ placeOfSupplyStateCode: code })),
        'INVALID_STATE_CODE',
      );
    }
  });

  it('rejects bad timestamps and empty buyer label', () => {
    expectCode(() => createSandboxInvoiceDraft(input({ createdAt: 'not-a-date' })), 'INVALID_TIMESTAMP');
    expectCode(() => createSandboxInvoiceDraft(input({ buyerLabel: ' ' })), 'INVALID_INPUT');
  });

  it('rejects amounts that would overflow safe integers', () => {
    expectCode(
      () =>
        createSandboxInvoiceDraft(
          input({
            lines: [
              { description: 'x', quantity: Number.MAX_SAFE_INTEGER, unitPricePaise: 100, gstRateBps: 0 },
            ],
          }),
        ),
      'AMOUNT_OVERFLOW',
    );
  });
});

describe('GSTIN format check (format only, no registry claim)', () => {
  it('accepts a well-formed GSTIN and labels it format-only', () => {
    const res = checkSandboxGstinFormat('03ABCDE1234F1Z5');
    assert.equal(res.formatValid, true);
    assert.equal(res.formatOnly, true);
    assert.equal(res.registryVerified, false);
    assert.equal(res.sandboxOnly, true);
    assert.equal(res.stateCodePrefix, '03');
  });

  it('rejects malformed GSTINs without claiming registry verification', () => {
    for (const bad of ['', '03ABCDE1234F1Z', '03ABCDE1234F1Z55', '3ABCDE1234F1Z5', '03abcde1234f1z5', '03ABCD12345F1Z5']) {
      const res = checkSandboxGstinFormat(bad);
      assert.equal(res.formatValid, false, bad);
      assert.equal(res.registryVerified, false);
    }
  });

  it('supplier GSTIN prefix must match supplier state code when supplied', () => {
    const ok = createSandboxInvoiceDraft(input({ supplierGstin: '03ABCDE1234F1Z5' }));
    assert.equal(ok.supplierGstinFormatValid, true);
    expectCode(
      () => createSandboxInvoiceDraft(input({ supplierGstin: '07ABCDE1234F1Z5' })),
      'GSTIN_STATE_MISMATCH',
    );
    expectCode(() => createSandboxInvoiceDraft(input({ supplierGstin: 'junk' })), 'INVALID_GSTIN_FORMAT');
    expectCode(() => createSandboxInvoiceDraft(input({ buyerGstin: 'junk' })), 'INVALID_GSTIN_FORMAT');
  });
});

describe('invoice state machine', () => {
  it('draft -> issued -> paid happy path, timestamps recorded, original untouched', () => {
    const draft = createSandboxInvoiceDraft(input());
    const issued = transitionSandboxInvoice(draft, 'issue', ISSUED);
    assert.equal(issued.status, 'issued');
    assert.equal(issued.issuedAt, ISSUED);
    assert.equal(draft.status, 'draft');
    const paid = transitionSandboxInvoice(issued, 'pay', PAID);
    assert.equal(paid.status, 'paid');
    assert.equal(paid.paidAt, PAID);
    assert.equal(paid.invoiceNumber, draft.invoiceNumber);
    assert.equal(paid.grandTotalPaise, draft.grandTotalPaise);
  });

  it('draft -> void and issued -> void are allowed', () => {
    const draft = createSandboxInvoiceDraft(input());
    assert.equal(transitionSandboxInvoice(draft, 'void', ISSUED).status, 'void');
    assert.equal(transitionSandboxInvoice(issuedInvoice(), 'void', PAID).status, 'void');
  });

  it('illegal transitions fail closed', () => {
    const draft = createSandboxInvoiceDraft(input());
    const issued = issuedInvoice();
    const paid = transitionSandboxInvoice(issued, 'pay', PAID);
    const voided = transitionSandboxInvoice(draft, 'void', ISSUED);
    expectCode(() => transitionSandboxInvoice(draft, 'pay', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(issued, 'issue', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(paid, 'pay', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(paid, 'void', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(paid, 'issue', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(voided, 'issue', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(voided, 'pay', PAID), 'ILLEGAL_TRANSITION');
    expectCode(() => transitionSandboxInvoice(voided, 'void', PAID), 'ILLEGAL_TRANSITION');
  });

  it('rejects non-monotonic transition timestamps', () => {
    const draft = createSandboxInvoiceDraft(input());
    expectCode(() => transitionSandboxInvoice(draft, 'issue', CREATED.replace('10:', '09:')), 'INVALID_TIMESTAMP');
    expectCode(() => transitionSandboxInvoice(issuedInvoice(), 'pay', CREATED), 'INVALID_TIMESTAMP');
  });

  it('refuses to transition a non-sandbox lookalike object', () => {
    const draft = createSandboxInvoiceDraft(input());
    const fake = { ...draft, sandboxOnly: false } as unknown as SandboxInvoice;
    expectCode(() => transitionSandboxInvoice(fake, 'issue', ISSUED), 'NOT_SANDBOX');
    const live = { ...draft, liveIssuance: true } as unknown as SandboxInvoice;
    expectCode(() => transitionSandboxInvoice(live, 'issue', ISSUED), 'NOT_SANDBOX');
  });

  it('verifySandboxInvoiceTotals detects tampered totals', () => {
    const inv = createSandboxInvoiceDraft(input());
    const tampered = { ...inv, grandTotalPaise: inv.grandTotalPaise + 1 } as SandboxInvoice;
    assert.equal(verifySandboxInvoiceTotals(tampered), false);
  });
});

describe('sandbox credit notes', () => {
  const cnLines = [{ description: 'Partial reversal (sandbox)', quantity: 1, unitPricePaise: 10000, gstRateBps: 1800 }];

  it('creates a credit note referencing an issued invoice with GST split', () => {
    const inv = issuedInvoice();
    const cn = createSandboxCreditNote({
      invoice: inv,
      sequence: 1,
      reason: 'Sandbox correction',
      createdAt: PAID,
      lines: cnLines,
    });
    assert.equal(cn.creditNoteNumber, 'SANDBOX-CN-000001');
    assert.equal(cn.invoiceNumber, inv.invoiceNumber);
    assert.equal(cn.status, 'issued');
    assert.equal(cn.subtotalPaise, 10000);
    assert.equal(cn.totalTaxPaise, 1800);
    assert.equal(cn.cgstTotalPaise, 900);
    assert.equal(cn.sgstTotalPaise, 900);
    assert.equal(cn.grandTotalPaise, 11800);
    assert.equal(cn.sandboxOnly, true);
    assert.equal(cn.taxAdvice, false);
    assert.equal(cn.liveIssuance, false);
    assert.match(cn.watermark, /NOT A TAX INVOICE/);
  });

  it('allows credit note against a paid invoice, inter-state split follows invoice', () => {
    const inv = transitionSandboxInvoice(issuedInvoice({ placeOfSupplyStateCode: '07' }), 'pay', PAID);
    const cn = createSandboxCreditNote({
      invoice: inv,
      sequence: 2,
      reason: 'Sandbox refund',
      createdAt: PAID,
      lines: cnLines,
    });
    assert.equal(cn.igstTotalPaise, 1800);
    assert.equal(cn.cgstTotalPaise, 0);
  });

  it('rejects credit notes against draft or void invoices', () => {
    const draft = createSandboxInvoiceDraft(input());
    const voided = transitionSandboxInvoice(issuedInvoice(), 'void', PAID);
    for (const invoice of [draft, voided]) {
      expectCode(
        () => createSandboxCreditNote({ invoice, sequence: 1, reason: 'x', createdAt: PAID, lines: cnLines }),
        'ILLEGAL_TRANSITION',
      );
    }
  });

  it('caps credit note at invoice grand total, including prior credits', () => {
    const inv = issuedInvoice(); // grand total 117882
    const tooBig = [{ description: 'x', quantity: 1, unitPricePaise: 99901, gstRateBps: 1800 }];
    expectCode(
      () => createSandboxCreditNote({ invoice: inv, sequence: 1, reason: 'x', createdAt: PAID, lines: tooBig }),
      'CREDIT_EXCEEDS_INVOICE',
    );
    // Exact full reversal is allowed.
    const full = createSandboxCreditNote({
      invoice: inv,
      sequence: 1,
      reason: 'full reversal',
      createdAt: PAID,
      lines: [{ description: 'x', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 }],
    });
    assert.equal(full.grandTotalPaise, inv.grandTotalPaise);
    // Prior credits reduce remaining headroom.
    expectCode(
      () =>
        createSandboxCreditNote({
          invoice: inv,
          sequence: 2,
          reason: 'x',
          createdAt: PAID,
          lines: cnLines,
          priorCreditNotesPaise: inv.grandTotalPaise - 100,
        }),
      'CREDIT_EXCEEDS_INVOICE',
    );
    expectCode(
      () =>
        createSandboxCreditNote({
          invoice: inv,
          sequence: 2,
          reason: 'x',
          createdAt: PAID,
          lines: cnLines,
          priorCreditNotesPaise: -1,
        }),
      'INVALID_INPUT',
    );
  });

  it('requires a reason and a timestamp not before invoice issue', () => {
    const inv = issuedInvoice();
    expectCode(
      () => createSandboxCreditNote({ invoice: inv, sequence: 1, reason: ' ', createdAt: PAID, lines: cnLines }),
      'INVALID_INPUT',
    );
    expectCode(
      () => createSandboxCreditNote({ invoice: inv, sequence: 1, reason: 'x', createdAt: CREATED, lines: cnLines }),
      'INVALID_TIMESTAMP',
    );
  });

  it('voiding a credit note is one-way', () => {
    const cn = createSandboxCreditNote({
      invoice: issuedInvoice(),
      sequence: 1,
      reason: 'x',
      createdAt: PAID,
      lines: cnLines,
    });
    const voided = voidSandboxCreditNote(cn, PAID);
    assert.equal(voided.status, 'void');
    assert.equal(cn.status, 'issued');
    expectCode(() => voidSandboxCreditNote(voided, PAID), 'ILLEGAL_TRANSITION');
  });
});

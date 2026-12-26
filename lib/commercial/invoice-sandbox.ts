/**
 * Sandbox invoice / GST document model (PREVIEW ONLY).
 *
 * Pure, deterministic value objects for designing future subscription
 * billing documents. This module:
 *  - performs NO provider calls, NO persistence, NO network or clock access
 *    (callers supply sequence numbers and ISO timestamps);
 *  - can never produce a live tax invoice: every document number carries an
 *    explicit `SANDBOX-` prefix and every output is stamped
 *    `sandboxOnly: true`, `taxAdvice: false`, `liveIssuance: false`;
 *  - does NOT validate GSTINs against any registry — format check only,
 *    labelled as such (`registryVerified: false`);
 *  - is not tax advice. GST rates, place-of-supply determination and
 *    invoicing obligations require owner + professional (CA) decisions
 *    before any live use. Payments remain OFF.
 *
 * Money is integer paise throughout; floats and negatives fail closed.
 * Line tax rounds half-up at line level; document totals are exact sums of
 * the rounded lines, so totals always reconcile to the paise.
 */

export type SandboxInvoiceStatus = 'draft' | 'issued' | 'paid' | 'void';
export type SandboxCreditNoteStatus = 'issued' | 'void';
export type SandboxSupplyType = 'intra-state' | 'inter-state';
export type SandboxInvoiceAction = 'issue' | 'pay' | 'void';

export type SandboxInvoiceErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SEQUENCE'
  | 'INVALID_LINE'
  | 'INVALID_STATE_CODE'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_GSTIN_FORMAT'
  | 'GSTIN_STATE_MISMATCH'
  | 'AMOUNT_OVERFLOW'
  | 'ILLEGAL_TRANSITION'
  | 'CREDIT_EXCEEDS_INVOICE'
  | 'NOT_SANDBOX';

export class SandboxInvoiceError extends Error {
  readonly code: SandboxInvoiceErrorCode;
  constructor(code: SandboxInvoiceErrorCode, message: string) {
    super(message);
    this.name = 'SandboxInvoiceError';
    this.code = code;
  }
}

const WATERMARK = 'SANDBOX — NOT A TAX INVOICE — NO LIVE ISSUANCE';
const MAX_SEQUENCE = 999_999_999;
/** GST rate cap: 10_000 bps = 100%. Rates themselves are caller-supplied. */
const MAX_GST_RATE_BPS = 10_000;

export interface SandboxLineItemInput {
  description: string;
  /** Positive integer. */
  quantity: number;
  /** Non-negative integer paise (0 allowed for a free line). */
  unitPricePaise: number;
  /** GST rate in basis points, integer 0..10000 (1800 = 18%). */
  gstRateBps: number;
}

export interface SandboxLineItem extends SandboxLineItemInput {
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
}

interface SandboxDocumentMarkers {
  sandboxOnly: true;
  taxAdvice: false;
  liveIssuance: false;
  watermark: string;
  currency: 'INR';
}

export interface SandboxInvoice extends SandboxDocumentMarkers {
  documentKind: 'sandbox-invoice';
  invoiceNumber: string;
  status: SandboxInvoiceStatus;
  supplyType: SandboxSupplyType;
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
  buyerLabel: string;
  supplierGstin: string | null;
  buyerGstin: string | null;
  /** Format check only; never a registry verification. */
  supplierGstinFormatValid: boolean | null;
  buyerGstinFormatValid: boolean | null;
  lines: readonly SandboxLineItem[];
  subtotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  createdAt: string;
  issuedAt: string | null;
  paidAt: string | null;
  voidedAt: string | null;
}

export interface SandboxInvoiceInput {
  /** Positive integer sequence; formatted as SANDBOX-INV-000001 etc. */
  sequence: number;
  /** Two-digit GST state code, format/range check only. */
  supplierStateCode: string;
  /** Two-digit GST state code, format/range check only. */
  placeOfSupplyStateCode: string;
  buyerLabel: string;
  supplierGstin?: string;
  buyerGstin?: string;
  /** Caller-supplied ISO timestamp (no clock access in this module). */
  createdAt: string;
  lines: SandboxLineItemInput[];
}

export interface SandboxCreditNote extends SandboxDocumentMarkers {
  documentKind: 'sandbox-credit-note';
  creditNoteNumber: string;
  /** Sandbox invoice number this note references. */
  invoiceNumber: string;
  status: SandboxCreditNoteStatus;
  supplyType: SandboxSupplyType;
  reason: string;
  lines: readonly SandboxLineItem[];
  subtotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  createdAt: string;
  voidedAt: string | null;
}

export interface SandboxCreditNoteInput {
  /** Must be an issued or paid sandbox invoice (never draft/void). */
  invoice: SandboxInvoice;
  sequence: number;
  reason: string;
  createdAt: string;
  lines: SandboxLineItemInput[];
  /**
   * Grand total (paise) of earlier non-void credit notes against the same
   * invoice, so the cumulative cap can be enforced without persistence.
   */
  priorCreditNotesPaise?: number;
}

export interface SandboxGstinFormatCheck {
  formatValid: boolean;
  /** Always true: this is a shape check, not a registry lookup. */
  formatOnly: true;
  /** Always false: no GST portal / registry verification is performed. */
  registryVerified: false;
  sandboxOnly: true;
  taxAdvice: false;
  liveIssuance: false;
  stateCodePrefix: string | null;
}

function fail(code: SandboxInvoiceErrorCode, message: string): never {
  throw new SandboxInvoiceError(code, message);
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validateSequence(sequence: number): number {
  if (!isSafeNonNegativeInt(sequence) || sequence < 1 || sequence > MAX_SEQUENCE) {
    fail('INVALID_SEQUENCE', `sequence must be an integer in 1..${MAX_SEQUENCE}`);
  }
  return sequence;
}

export function formatSandboxInvoiceNumber(sequence: number): string {
  return `SANDBOX-INV-${String(validateSequence(sequence)).padStart(6, '0')}`;
}

export function formatSandboxCreditNoteNumber(sequence: number): string {
  return `SANDBOX-CN-${String(validateSequence(sequence)).padStart(6, '0')}`;
}

/**
 * Deterministic in-memory sequence allocator for sandbox numbering.
 * Holds no durable state; a live series would need transactional storage.
 */
export function createSandboxInvoiceSeries(startAt = 1): {
  peek: () => string;
  allocate: () => string;
} {
  let next = validateSequence(startAt);
  return {
    peek: () => formatSandboxInvoiceNumber(next),
    allocate: () => {
      const allocated = formatSandboxInvoiceNumber(next);
      next += 1;
      return allocated;
    },
  };
}

/**
 * Two-digit GST state codes: 01..38 plus 97 (other territory).
 * Format/range check only — not a registry verification.
 */
function validateStateCode(code: string, field: string): string {
  if (typeof code !== 'string' || !/^[0-9]{2}$/.test(code)) {
    fail('INVALID_STATE_CODE', `${field} must be a two-digit GST state code`);
  }
  const numeric = Number(code);
  if (!((numeric >= 1 && numeric <= 38) || numeric === 97)) {
    fail('INVALID_STATE_CODE', `${field} is outside the known GST state-code range`);
  }
  return code;
}

const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Format-only GSTIN shape check. Never claims registry verification. */
export function checkSandboxGstinFormat(gstin: string): SandboxGstinFormatCheck {
  const prefix = typeof gstin === 'string' ? gstin.slice(0, 2) : '';
  const prefixNumeric = /^[0-9]{2}$/.test(prefix) ? Number(prefix) : -1;
  const formatValid =
    typeof gstin === 'string' &&
    GSTIN_FORMAT.test(gstin) &&
    ((prefixNumeric >= 1 && prefixNumeric <= 38) || prefixNumeric === 97);
  return {
    formatValid,
    formatOnly: true,
    registryVerified: false,
    sandboxOnly: true,
    taxAdvice: false,
    liveIssuance: false,
    stateCodePrefix: formatValid ? gstin.slice(0, 2) : null,
  };
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
function parseIsoMs(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 64 || !ISO_WITH_ZONE.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return ms;
}
function validateTimestamp(value: string, field: string): number {
  const ms = parseIsoMs(value);
  if (ms === null) {
    fail('INVALID_TIMESTAMP', `${field} must be an ISO timestamp with zone`);
  }
  return ms;
}

function checkedPaise(value: bigint, field: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    fail('AMOUNT_OVERFLOW', `${field} exceeds the safe integer paise range`);
  }
  return Number(value);
}

/**
 * Computes rounded line items. Tax = half-up(taxable * rateBps / 10000)
 * in exact integer (BigInt) arithmetic. Intra-state split: CGST takes the
 * odd paise so CGST + SGST always equals the line tax exactly.
 */
function computeLines(
  inputs: SandboxLineItemInput[],
  supplyType: SandboxSupplyType,
): SandboxLineItem[] {
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 1000) {
    fail('INVALID_LINE', 'between 1 and 1000 line items are required');
  }
  // Snapshot array + each line once: flipping getters cannot split the
  // validated values from the computed/stored ones.
  const snapshotInputs = [...inputs].map((line) =>
    line && typeof line === 'object' ? { ...line } : line
  );
  return snapshotInputs.map((line, index) => {
    const where = `lines[${index}]`;
    if (!line || typeof line.description !== 'string' || line.description.trim() === '' ||
        line.description.length > 500) {
      fail('INVALID_LINE', `${where}.description must be non-empty`);
    }
    if (!isSafeNonNegativeInt(line.quantity) || line.quantity < 1) {
      fail('INVALID_LINE', `${where}.quantity must be a positive integer`);
    }
    if (!isSafeNonNegativeInt(line.unitPricePaise)) {
      fail('INVALID_LINE', `${where}.unitPricePaise must be a non-negative integer (paise)`);
    }
    if (!isSafeNonNegativeInt(line.gstRateBps) || line.gstRateBps > MAX_GST_RATE_BPS) {
      fail('INVALID_LINE', `${where}.gstRateBps must be an integer in 0..${MAX_GST_RATE_BPS}`);
    }
    const taxable = BigInt(line.quantity) * BigInt(line.unitPricePaise);
    // Half-up for non-negative values: add half the divisor before dividing.
    const tax = (taxable * BigInt(line.gstRateBps) + BigInt(5_000)) / BigInt(10_000);
    const taxablePaise = checkedPaise(taxable, `${where}.taxablePaise`);
    const taxPaise = checkedPaise(tax, `${where}.taxPaise`);
    const cgstPaise = supplyType === 'intra-state' ? Math.floor((taxPaise + 1) / 2) : 0;
    const sgstPaise = supplyType === 'intra-state' ? taxPaise - cgstPaise : 0;
    const igstPaise = supplyType === 'inter-state' ? taxPaise : 0;
    return Object.freeze({
      description: line.description,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      gstRateBps: line.gstRateBps,
      taxablePaise,
      taxPaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      lineTotalPaise: checkedPaise(taxable + tax, `${where}.lineTotalPaise`),
    });
  });
}

interface SandboxTotals {
  subtotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
}

function sumTotals(lines: readonly SandboxLineItem[]): SandboxTotals {
  const sum = (pick: (l: SandboxLineItem) => number, field: string): number =>
    checkedPaise(
      lines.reduce((acc, l) => acc + BigInt(pick(l)), BigInt(0)),
      field,
    );
  const subtotalPaise = sum((l) => l.taxablePaise, 'subtotalPaise');
  const cgstTotalPaise = sum((l) => l.cgstPaise, 'cgstTotalPaise');
  const sgstTotalPaise = sum((l) => l.sgstPaise, 'sgstTotalPaise');
  const igstTotalPaise = sum((l) => l.igstPaise, 'igstTotalPaise');
  const totalTaxPaise = sum((l) => l.taxPaise, 'totalTaxPaise');
  const grandTotalPaise = checkedPaise(
    BigInt(subtotalPaise) + BigInt(totalTaxPaise),
    'grandTotalPaise',
  );
  return { subtotalPaise, cgstTotalPaise, sgstTotalPaise, igstTotalPaise, totalTaxPaise, grandTotalPaise };
}

const MARKERS: SandboxDocumentMarkers = {
  sandboxOnly: true,
  taxAdvice: false,
  liveIssuance: false,
  watermark: WATERMARK,
  currency: 'INR',
};

const INVOICE_NUMBER = /^SANDBOX-INV-[0-9]{6,9}$/;
const CREDIT_NOTE_NUMBER = /^SANDBOX-CN-[0-9]{6,9}$/;

/** Plain deep snapshot (lines copied) judged/applied as one value set. */
function snapshotInvoice(invoice: SandboxInvoice): SandboxInvoice | null {
  if (!invoice || typeof invoice !== 'object') return null;
  const snap = { ...invoice } as SandboxInvoice;
  if (Array.isArray(snap.lines)) {
    snap.lines = [...snap.lines].map((line) =>
      line && typeof line === 'object' ? { ...line } : line
    ) as SandboxLineItem[];
  }
  return snap;
}

function assertSandboxInvoice(invoice: SandboxInvoice): SandboxInvoice {
  const snap = snapshotInvoice(invoice);
  if (
    !snap ||
    snap.documentKind !== 'sandbox-invoice' ||
    snap.sandboxOnly !== true ||
    snap.taxAdvice !== false ||
    snap.liveIssuance !== false ||
    snap.currency !== 'INR' ||
    snap.watermark !== WATERMARK ||
    typeof snap.invoiceNumber !== 'string' ||
    !INVOICE_NUMBER.test(snap.invoiceNumber)
  ) {
    fail('NOT_SANDBOX', 'refusing to operate on a non-sandbox invoice object');
  }
  return snap;
}

export function createSandboxInvoiceDraft(rawInput: SandboxInvoiceInput): SandboxInvoice {
  const input =
    rawInput && typeof rawInput === 'object' ? { ...rawInput } : rawInput;
  if (!input || typeof input.buyerLabel !== 'string' || input.buyerLabel.trim() === '' ||
      input.buyerLabel.length > 500) {
    fail('INVALID_INPUT', 'buyerLabel must be non-empty');
  }
  const supplierStateCode = validateStateCode(input.supplierStateCode, 'supplierStateCode');
  const placeOfSupplyStateCode = validateStateCode(
    input.placeOfSupplyStateCode,
    'placeOfSupplyStateCode',
  );
  validateTimestamp(input.createdAt, 'createdAt');

  let supplierGstin: string | null = null;
  let supplierGstinFormatValid: boolean | null = null;
  if (input.supplierGstin !== undefined) {
    const check = checkSandboxGstinFormat(input.supplierGstin);
    if (!check.formatValid) {
      fail('INVALID_GSTIN_FORMAT', 'supplierGstin fails the format-only GSTIN shape check');
    }
    if (check.stateCodePrefix !== supplierStateCode) {
      fail('GSTIN_STATE_MISMATCH', 'supplierGstin state prefix must match supplierStateCode');
    }
    supplierGstin = input.supplierGstin;
    supplierGstinFormatValid = true;
  }
  let buyerGstin: string | null = null;
  let buyerGstinFormatValid: boolean | null = null;
  if (input.buyerGstin !== undefined) {
    const check = checkSandboxGstinFormat(input.buyerGstin);
    if (!check.formatValid) {
      fail('INVALID_GSTIN_FORMAT', 'buyerGstin fails the format-only GSTIN shape check');
    }
    buyerGstin = input.buyerGstin;
    buyerGstinFormatValid = true;
  }

  const supplyType: SandboxSupplyType =
    supplierStateCode === placeOfSupplyStateCode ? 'intra-state' : 'inter-state';
  const lines = Object.freeze(computeLines(input.lines, supplyType));

  return Object.freeze({
    ...MARKERS,
    documentKind: 'sandbox-invoice',
    invoiceNumber: formatSandboxInvoiceNumber(input.sequence),
    status: 'draft',
    supplyType,
    supplierStateCode,
    placeOfSupplyStateCode,
    buyerLabel: input.buyerLabel,
    supplierGstin,
    buyerGstin,
    supplierGstinFormatValid,
    buyerGstinFormatValid,
    lines,
    ...sumTotals(lines),
    createdAt: input.createdAt,
    issuedAt: null,
    paidAt: null,
    voidedAt: null,
  });
}

const TRANSITIONS: Record<SandboxInvoiceStatus, Partial<Record<SandboxInvoiceAction, SandboxInvoiceStatus>>> = {
  draft: { issue: 'issued', void: 'void' },
  issued: { pay: 'paid', void: 'void' },
  paid: {},
  void: {},
};

/**
 * Applies one state transition, returning a new frozen invoice.
 * draft -> issued -> paid; draft/issued -> void; paid and void are
 * terminal. Anything else fails closed with ILLEGAL_TRANSITION.
 */
export function transitionSandboxInvoice(
  invoice: SandboxInvoice,
  action: SandboxInvoiceAction,
  at: string,
): SandboxInvoice {
  const snap = assertSandboxInvoice(invoice);
  const atMs = validateTimestamp(at, 'at');
  if (!verifySandboxInvoiceTotals(snap)) {
    fail('INVALID_INPUT', 'refusing to transition a sandbox invoice whose totals do not reconcile');
  }
  const next = TRANSITIONS[snap.status]?.[action];
  if (!next) {
    fail('ILLEGAL_TRANSITION', `cannot ${action} a sandbox invoice in status '${snap.status}'`);
  }
  const lastMs = Math.max(
    validateTimestamp(snap.createdAt, 'createdAt'),
    snap.issuedAt ? validateTimestamp(snap.issuedAt, 'issuedAt') : 0,
  );
  if (atMs < lastMs) {
    fail('INVALID_TIMESTAMP', 'transition timestamp must not precede earlier document timestamps');
  }
  return Object.freeze({
    ...snap,
    lines: Object.freeze(snap.lines.map((line) => Object.freeze({ ...line }))),
    status: next,
    issuedAt: action === 'issue' ? at : snap.issuedAt,
    paidAt: action === 'pay' ? at : snap.paidAt,
    voidedAt: action === 'void' ? at : snap.voidedAt,
  });
}

/**
 * Recomputes totals from the lines and checks the reconciliation
 * invariant: grand = subtotal + tax and tax = CGST + SGST + IGST,
 * per line and in total. Returns false (never throws) on any mismatch.
 */
export function verifySandboxInvoiceTotals(invoice: SandboxInvoice): boolean {
  try {
    const snap = assertSandboxInvoice(invoice);
    if (
      !['draft', 'issued', 'paid', 'void'].includes(snap.status) ||
      !['intra-state', 'inter-state'].includes(snap.supplyType) ||
      typeof snap.buyerLabel !== 'string' || snap.buyerLabel.trim() === '' ||
      parseIsoMs(snap.createdAt) === null ||
      (snap.issuedAt !== null && parseIsoMs(snap.issuedAt) === null) ||
      (snap.paidAt !== null && parseIsoMs(snap.paidAt) === null) ||
      (snap.voidedAt !== null && parseIsoMs(snap.voidedAt) === null) ||
      (snap.status === 'paid' && snap.paidAt === null) ||
      (snap.status === 'issued' && snap.issuedAt === null) ||
      (snap.supplierGstin !== null &&
        (typeof snap.supplierGstin !== 'string' ||
          !checkSandboxGstinFormat(snap.supplierGstin).formatValid ||
          snap.supplierGstinFormatValid !== true)) ||
      (snap.buyerGstin !== null &&
        (typeof snap.buyerGstin !== 'string' ||
          !checkSandboxGstinFormat(snap.buyerGstin).formatValid ||
          snap.buyerGstinFormatValid !== true)) ||
      (snap.supplierGstin === null && snap.supplierGstinFormatValid !== null) ||
      (snap.buyerGstin === null && snap.buyerGstinFormatValid !== null) ||
      validateStateCode(snap.supplierStateCode, 'supplierStateCode') !== snap.supplierStateCode ||
      validateStateCode(snap.placeOfSupplyStateCode, 'placeOfSupplyStateCode') !==
        snap.placeOfSupplyStateCode ||
      (snap.supplierStateCode === snap.placeOfSupplyStateCode) !==
        (snap.supplyType === 'intra-state')
    ) {
      return false;
    }
    const recomputed = computeLines(
      snap.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise,
        gstRateBps: l.gstRateBps,
      })),
      snap.supplyType,
    );
    const totals = sumTotals(recomputed);
    return (
      recomputed.every((line, i) => {
        const original = snap.lines[i];
        return (
          original !== undefined &&
          line.taxablePaise === original.taxablePaise &&
          line.taxPaise === original.taxPaise &&
          line.cgstPaise === original.cgstPaise &&
          line.sgstPaise === original.sgstPaise &&
          line.igstPaise === original.igstPaise &&
          line.lineTotalPaise === original.lineTotalPaise
        );
      }) &&
      totals.subtotalPaise === snap.subtotalPaise &&
      totals.cgstTotalPaise === snap.cgstTotalPaise &&
      totals.sgstTotalPaise === snap.sgstTotalPaise &&
      totals.igstTotalPaise === snap.igstTotalPaise &&
      totals.totalTaxPaise === snap.totalTaxPaise &&
      totals.grandTotalPaise === snap.grandTotalPaise &&
      snap.grandTotalPaise === snap.subtotalPaise + snap.totalTaxPaise &&
      snap.totalTaxPaise ===
        snap.cgstTotalPaise + snap.sgstTotalPaise + snap.igstTotalPaise
    );
  } catch {
    return false;
  }
}

/**
 * Creates a sandbox credit note against an issued (or paid) sandbox
 * invoice. The note's grand total plus any prior credit notes must not
 * exceed the invoice grand total. GST split follows the invoice's
 * supply type. Draft/void invoices fail closed.
 */
export function createSandboxCreditNote(rawInput: SandboxCreditNoteInput): SandboxCreditNote {
  const input =
    rawInput && typeof rawInput === 'object' ? { ...rawInput } : rawInput;
  if (!input || typeof input.reason !== 'string' || input.reason.trim() === '' ||
      input.reason.length > 500) {
    fail('INVALID_INPUT', 'reason must be non-empty');
  }
  const invoice = assertSandboxInvoice(input.invoice);
  input.invoice = invoice;
  if (invoice.status !== 'issued' && invoice.status !== 'paid') {
    fail(
      'ILLEGAL_TRANSITION',
      `credit note requires an issued invoice, got status '${invoice.status}'`,
    );
  }
  if (!verifySandboxInvoiceTotals(invoice)) {
    fail('INVALID_INPUT', 'referenced sandbox invoice totals do not reconcile');
  }
  const createdMs = validateTimestamp(input.createdAt, 'createdAt');
  const issuedMs = input.invoice.issuedAt
    ? validateTimestamp(input.invoice.issuedAt, 'issuedAt')
    : validateTimestamp(input.invoice.createdAt, 'createdAt');
  if (createdMs < issuedMs) {
    fail('INVALID_TIMESTAMP', 'credit note must not predate invoice issuance');
  }
  const prior = input.priorCreditNotesPaise ?? 0;
  if (!isSafeNonNegativeInt(prior)) {
    fail('INVALID_INPUT', 'priorCreditNotesPaise must be a non-negative integer (paise)');
  }
  const lines = Object.freeze(computeLines(input.lines, input.invoice.supplyType));
  const totals = sumTotals(lines);
  if (BigInt(prior) + BigInt(totals.grandTotalPaise) > BigInt(input.invoice.grandTotalPaise)) {
    fail('CREDIT_EXCEEDS_INVOICE', 'credit note total exceeds the referenced invoice total');
  }
  return Object.freeze({
    ...MARKERS,
    documentKind: 'sandbox-credit-note',
    creditNoteNumber: formatSandboxCreditNoteNumber(input.sequence),
    invoiceNumber: input.invoice.invoiceNumber,
    status: 'issued',
    supplyType: input.invoice.supplyType,
    reason: input.reason,
    lines,
    ...totals,
    createdAt: input.createdAt,
    voidedAt: null,
  });
}

/** One-way void for a sandbox credit note. */
export function voidSandboxCreditNote(note: SandboxCreditNote, at: string): SandboxCreditNote {
  const snap =
    note && typeof note === 'object'
      ? {
          ...note,
          lines: Array.isArray(note.lines)
            ? [...note.lines].map((line) =>
                line && typeof line === 'object' ? { ...line } : line
              )
            : note.lines,
        }
      : null;
  if (
    !snap ||
    snap.documentKind !== 'sandbox-credit-note' ||
    snap.sandboxOnly !== true ||
    snap.taxAdvice !== false ||
    snap.liveIssuance !== false ||
    snap.currency !== 'INR' ||
    snap.watermark !== WATERMARK ||
    typeof snap.creditNoteNumber !== 'string' ||
    !CREDIT_NOTE_NUMBER.test(snap.creditNoteNumber) ||
    typeof snap.invoiceNumber !== 'string' ||
    !INVOICE_NUMBER.test(snap.invoiceNumber) ||
    !['intra-state', 'inter-state'].includes(snap.supplyType)
  ) {
    fail('NOT_SANDBOX', 'refusing to operate on a non-sandbox credit note object');
  }
  const atMs = validateTimestamp(at, 'at');
  if (snap.status !== 'issued') {
    fail('ILLEGAL_TRANSITION', `cannot void a sandbox credit note in status '${snap.status}'`);
  }
  // Totals must reconcile from the snapshotted lines before voiding.
  const recomputed = computeLines(
    (snap.lines as SandboxLineItem[]).map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPricePaise: l.unitPricePaise,
      gstRateBps: l.gstRateBps,
    })),
    snap.supplyType
  );
  const totals = sumTotals(recomputed);
  if (
    totals.subtotalPaise !== snap.subtotalPaise ||
    totals.cgstTotalPaise !== snap.cgstTotalPaise ||
    totals.sgstTotalPaise !== snap.sgstTotalPaise ||
    totals.igstTotalPaise !== snap.igstTotalPaise ||
    totals.totalTaxPaise !== snap.totalTaxPaise ||
    totals.grandTotalPaise !== snap.grandTotalPaise
  ) {
    fail('INVALID_INPUT', 'refusing to void a sandbox credit note whose totals do not reconcile');
  }
  if (atMs < validateTimestamp(snap.createdAt, 'createdAt')) {
    fail('INVALID_TIMESTAMP', 'void timestamp must not precede credit note creation');
  }
  return Object.freeze({
    ...snap,
    lines: Object.freeze(
      (snap.lines as SandboxLineItem[]).map((line) => Object.freeze({ ...line }))
    ),
    status: 'void' as const,
    voidedAt: at,
  });
}

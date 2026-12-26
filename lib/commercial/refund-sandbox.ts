import {
  formatSandboxCreditNoteNumber,
  verifySandboxInvoiceTotals,
  type SandboxInvoice,
  type SandboxSupplyType,
} from './invoice-sandbox';

/**
 * Sandbox refund + credit-note document/state model (PREVIEW ONLY).
 *
 * Tied to the sandbox invoice model in ./invoice-sandbox: a refund may only
 * be modelled against a PAID sandbox invoice, reverses GST in exact integer
 * paise, and carries a sandbox credit-note document (SANDBOX-CN- numbering
 * reused from the invoice module). This module:
 *  - performs NO provider calls, NO persistence, NO network or clock access
 *    (callers supply sequences and ISO timestamps). The payment provider is
 *    OFF on every output: `provider: 'off'`, `providerRefundId: null`,
 *    `providerCallMade: false`, `liveIssuance: false`. "Settlement" is an
 *    explicitly simulated state; no money moves;
 *  - is not tax advice. Whether/when a credit note may be issued, GST
 *    reversal/reporting treatment and refund policy are owner +
 *    professional (CA) decisions before any live use. Payments remain OFF.
 *
 * GST reversal: a gross (tax-inclusive) refund amount is allocated across
 * the invoice's remaining components (taxable / CGST / SGST / IGST) by the
 * largest-remainder method in exact BigInt arithmetic, so components always
 * sum to the gross refund to the paise. Allocation is against REMAINING
 * components (invoice minus prior non-void refunds), so refunding the
 * remainder after partial refunds reconciles exactly to the invoice.
 * Remainder ties break in component order taxable, CGST, SGST, IGST — CGST
 * takes an odd paise before SGST, mirroring the invoice split rule.
 */

export type SandboxRefundKind = 'partial' | 'full';
export type SandboxRefundMode = 'partial' | 'full';
export type SandboxRefundStatus =
  | 'requested'
  | 'approved'
  | 'credit-note-issued'
  | 'simulated-settled'
  | 'rejected'
  | 'cancelled'
  | 'void';
export type SandboxRefundAction =
  | 'approve'
  | 'reject'
  | 'cancel'
  | 'issue-credit-note'
  | 'simulate-settle'
  | 'void';
export type SandboxRefundCreditNoteStatus = 'draft' | 'issued' | 'void';

export type SandboxRefundErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_SEQUENCE'
  | 'INVALID_AMOUNT'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNKNOWN_IDEMPOTENCY_KEY'
  | 'INVOICE_NOT_PAID'
  | 'REFUND_EXCEEDS_INVOICE'
  | 'PRIOR_REFUND_MISMATCH'
  | 'ILLEGAL_TRANSITION'
  | 'NOT_SANDBOX';

export class SandboxRefundError extends Error {
  readonly code: SandboxRefundErrorCode;
  constructor(code: SandboxRefundErrorCode, message: string) {
    super(message);
    this.name = 'SandboxRefundError';
    this.code = code;
  }
}

const WATERMARK = 'SANDBOX — NOT A TAX INVOICE — NO LIVE ISSUANCE — PROVIDER OFF';
const MAX_SEQUENCE = 999_999_999;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export interface SandboxRefundCreditNote {
  documentKind: 'sandbox-refund-credit-note';
  creditNoteNumber: string;
  invoiceNumber: string;
  refundNumber: string;
  status: SandboxRefundCreditNoteStatus;
  supplyType: SandboxSupplyType;
  reason: string;
  taxableReversalPaise: number;
  cgstReversalPaise: number;
  sgstReversalPaise: number;
  igstReversalPaise: number;
  totalTaxReversalPaise: number;
  grandTotalPaise: number;
  createdAt: string;
  issuedAt: string | null;
  voidedAt: string | null;
  sandboxOnly: true;
  taxAdvice: false;
  liveIssuance: false;
  watermark: string;
  currency: 'INR';
}

export interface SandboxRefund {
  documentKind: 'sandbox-refund';
  refundNumber: string;
  invoiceNumber: string;
  /** 'full' once cumulative refunds equal the invoice grand total. */
  kind: SandboxRefundKind;
  requestedMode: SandboxRefundMode;
  status: SandboxRefundStatus;
  supplyType: SandboxSupplyType;
  reason: string;
  idempotencyKey: string;
  /** Deterministic fingerprint of the canonical request (not a secret). */
  requestFingerprint: string;
  grossRefundPaise: number;
  taxableReversalPaise: number;
  cgstReversalPaise: number;
  sgstReversalPaise: number;
  igstReversalPaise: number;
  totalTaxReversalPaise: number;
  /** Refundable balance left on the invoice after this refund. */
  remainingAfterPaise: number;
  creditNote: SandboxRefundCreditNote;
  createdAt: string;
  approvedAt: string | null;
  creditNoteIssuedAt: string | null;
  simulatedSettledAt: string | null;
  closedAt: string | null;
  sandboxOnly: true;
  taxAdvice: false;
  liveIssuance: false;
  provider: 'off';
  providerRefundId: null;
  providerCallMade: false;
  watermark: string;
  currency: 'INR';
}

export interface SandboxRefundInput {
  /** Must be a paid sandbox invoice (refund implies payment was taken). */
  invoice: SandboxInvoice;
  refundSequence: number;
  creditNoteSequence: number;
  /** Caller-supplied dedupe key: 8..128 chars of [A-Za-z0-9._:-]. */
  idempotencyKey: string;
  reason: string;
  createdAt: string;
  mode: SandboxRefundMode;
  /** Gross (tax-inclusive) paise; required for 'partial', forbidden for 'full'. */
  amountPaise?: number;
  /** Earlier refunds against the same invoice, for cap/allocation maths. */
  priorRefunds?: readonly SandboxRefund[];
}

function fail(code: SandboxRefundErrorCode, message: string): never {
  throw new SandboxRefundError(code, message);
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function formatSandboxRefundNumber(sequence: number): string {
  if (!isSafeNonNegativeInt(sequence) || sequence < 1 || sequence > MAX_SEQUENCE) {
    fail('INVALID_SEQUENCE', `sequence must be an integer in 1..${MAX_SEQUENCE}`);
  }
  return `SANDBOX-RF-${String(sequence).padStart(6, '0')}`;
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

/** Plain snapshots judged/applied as one value set (no flipping getters). */
function snapshotInvoice(invoice: SandboxInvoice): SandboxInvoice | null {
  if (!invoice || typeof invoice !== 'object') return null;
  const snap = { ...invoice } as SandboxInvoice;
  if (Array.isArray(snap.lines)) {
    snap.lines = [...snap.lines].map((line) =>
      line && typeof line === 'object' ? { ...line } : line
    ) as SandboxInvoice['lines'];
  }
  return snap;
}
function snapshotRefund(refund: SandboxRefund): SandboxRefund | null {
  if (!refund || typeof refund !== 'object') return null;
  const snap = { ...refund } as SandboxRefund;
  if (snap.creditNote && typeof snap.creditNote === 'object') {
    snap.creditNote = { ...snap.creditNote };
  }
  return snap;
}
function snapshotInput(input: SandboxRefundInput): SandboxRefundInput | null {
  if (!input || typeof input !== 'object') return null;
  const snap = { ...input } as SandboxRefundInput;
  const invoice = snapshotInvoice(snap.invoice);
  if (invoice) snap.invoice = invoice;
  if (Array.isArray(snap.priorRefunds)) {
    snap.priorRefunds = [...snap.priorRefunds].map(
      (prior) => snapshotRefund(prior) as SandboxRefund
    );
  }
  return snap;
}

function assertPaidSandboxInvoice(invoice: SandboxInvoice): SandboxInvoice {
  const snap = snapshotInvoice(invoice);
  if (
    !snap ||
    snap.documentKind !== 'sandbox-invoice' ||
    snap.sandboxOnly !== true ||
    snap.taxAdvice !== false ||
    snap.liveIssuance !== false ||
    typeof snap.invoiceNumber !== 'string' ||
    !/^SANDBOX-INV-[0-9]{6,9}$/.test(snap.invoiceNumber)
  ) {
    fail('NOT_SANDBOX', 'refusing to refund a non-sandbox invoice object');
  }
  if (snap.status !== 'paid') {
    fail('INVOICE_NOT_PAID', `refund requires a paid sandbox invoice, got '${snap.status}'`);
  }
  if (parseIsoMs(snap.paidAt) === null) {
    fail('INVOICE_NOT_PAID', 'paid sandbox invoice must carry a valid paidAt timestamp');
  }
  if (!verifySandboxInvoiceTotals(snap)) {
    fail('INVALID_INPUT', 'referenced sandbox invoice totals do not reconcile');
  }
  return snap;
}

/** Statuses that reserve refundable balance; rejected/cancelled/void free it. */
const REFUND_STATUSES: ReadonlySet<string> = new Set([
  'requested', 'approved', 'credit-note-issued', 'simulated-settled',
  'rejected', 'cancelled', 'void',
]);
const RESERVING_STATUSES: ReadonlySet<SandboxRefundStatus> = new Set([
  'requested',
  'approved',
  'credit-note-issued',
  'simulated-settled',
]);

interface Components {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

function remainingComponents(
  invoice: SandboxInvoice,
  priorRefunds: readonly SandboxRefund[],
): Components {
  const remaining: Components = {
    taxablePaise: invoice.subtotalPaise,
    cgstPaise: invoice.cgstTotalPaise,
    sgstPaise: invoice.sgstTotalPaise,
    igstPaise: invoice.igstTotalPaise,
  };
  if (!Array.isArray(priorRefunds) || priorRefunds.length > 1000) {
    fail('PRIOR_REFUND_MISMATCH', 'priorRefunds must be a bounded array');
  }
  const seenPriorNumbers = new Set<string>();
  const seenPriorKeys = new Set<string>();
  for (const rawPrior of [...priorRefunds]) {
    const prior = snapshotRefund(rawPrior);
    if (
      !prior ||
      prior.documentKind !== 'sandbox-refund' ||
      prior.sandboxOnly !== true ||
      prior.liveIssuance !== false ||
      prior.provider !== 'off' ||
      prior.invoiceNumber !== invoice.invoiceNumber ||
      !REFUND_STATUSES.has(prior.status) ||
      seenPriorNumbers.has(prior.refundNumber) ||
      seenPriorKeys.has(prior.idempotencyKey) ||
      !verifySandboxRefundAmounts(prior)
    ) {
      // A bogus status must not silently free refundable balance, and the
      // same prior listed twice must not double-count in either direction.
      fail('PRIOR_REFUND_MISMATCH', 'prior refund does not belong to this sandbox invoice');
    }
    seenPriorNumbers.add(prior.refundNumber);
    seenPriorKeys.add(prior.idempotencyKey);
    if (!RESERVING_STATUSES.has(prior.status)) continue;
    remaining.taxablePaise -= prior.taxableReversalPaise;
    remaining.cgstPaise -= prior.cgstReversalPaise;
    remaining.sgstPaise -= prior.sgstReversalPaise;
    remaining.igstPaise -= prior.igstReversalPaise;
  }
  if (
    remaining.taxablePaise < 0 ||
    remaining.cgstPaise < 0 ||
    remaining.sgstPaise < 0 ||
    remaining.igstPaise < 0
  ) {
    fail('REFUND_EXCEEDS_INVOICE', 'prior refunds exceed the invoice components');
  }
  return remaining;
}

function componentsTotal(c: Components): number {
  return c.taxablePaise + c.cgstPaise + c.sgstPaise + c.igstPaise;
}

/** Refundable gross balance (paise) left on a paid sandbox invoice. */
export function remainingRefundablePaise(
  invoice: SandboxInvoice,
  priorRefunds: readonly SandboxRefund[] = [],
): number {
  const snap = assertPaidSandboxInvoice(invoice);
  return componentsTotal(remainingComponents(snap, priorRefunds));
}

/**
 * Largest-remainder allocation of a gross amount across remaining
 * components, exact BigInt arithmetic, deterministic tie-break by
 * component order (taxable, CGST, SGST, IGST).
 */
function allocateGross(grossPaise: number, remaining: Components): Components {
  const parts = [
    remaining.taxablePaise,
    remaining.cgstPaise,
    remaining.sgstPaise,
    remaining.igstPaise,
  ];
  const total = BigInt(componentsTotal(remaining));
  const gross = BigInt(grossPaise);
  const floors = parts.map((part) => Number((gross * BigInt(part)) / total));
  const remainders = parts.map((part, i) => ({
    i,
    remainder: gross * BigInt(part) - BigInt(floors[i]) * total,
  }));
  let leftover = grossPaise - floors.reduce((sum, v) => sum + v, 0);
  const order = [...remainders].sort((a, b) =>
    a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1,
  );
  for (const { i } of order) {
    if (leftover <= 0) break;
    if (floors[i] < parts[i]) {
      floors[i] += 1;
      leftover -= 1;
    }
  }
  return {
    taxablePaise: floors[0],
    cgstPaise: floors[1],
    sgstPaise: floors[2],
    igstPaise: floors[3],
  };
}

function requestFingerprint(input: SandboxRefundInput): string {
  // Canonical, non-secret fingerprint for idempotency conflict detection.
  // Callers pass a snapshot; malformed priorRefunds fingerprint as a marker
  // that can never match a recorded request.
  const priors = Array.isArray(input.priorRefunds)
    ? [...input.priorRefunds].map((prior) => prior?.refundNumber ?? null)
    : 'malformed-prior-refunds';
  return JSON.stringify([
    input.invoice?.invoiceNumber ?? null,
    input.refundSequence,
    input.creditNoteSequence,
    input.mode,
    input.amountPaise ?? null,
    input.reason,
    priors,
  ]);
}

/**
 * Creates a sandbox refund in 'requested' state with a draft credit note.
 * No provider is contacted; nothing is persisted.
 */
export function createSandboxRefund(rawInput: SandboxRefundInput): SandboxRefund {
  const input = snapshotInput(rawInput);
  if (!input || typeof input.reason !== 'string' || input.reason.trim() === '' ||
      input.reason.length > 500) {
    fail('INVALID_INPUT', 'reason must be non-empty');
  }
  if (
    typeof input.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey)
  ) {
    fail(
      'INVALID_IDEMPOTENCY_KEY',
      'idempotencyKey must be 8..128 chars of [A-Za-z0-9._:-], starting alphanumeric',
    );
  }
  input.invoice = assertPaidSandboxInvoice(input.invoice);
  const createdMs = validateTimestamp(input.createdAt, 'createdAt');
  const paidMs = input.invoice.paidAt
    ? validateTimestamp(input.invoice.paidAt, 'paidAt')
    : validateTimestamp(input.invoice.createdAt, 'createdAt');
  if (createdMs < paidMs) {
    fail('INVALID_TIMESTAMP', 'refund must not predate invoice payment');
  }

  const remaining = remainingComponents(input.invoice, input.priorRefunds ?? []);
  const remainingPaise = componentsTotal(remaining);
  if (remainingPaise <= 0) {
    fail('REFUND_EXCEEDS_INVOICE', 'invoice is already fully refunded');
  }

  let grossRefundPaise: number;
  if (input.mode === 'full') {
    if (input.amountPaise !== undefined) {
      fail('INVALID_AMOUNT', "amountPaise must be omitted for mode 'full'");
    }
    grossRefundPaise = remainingPaise;
  } else if (input.mode === 'partial') {
    if (!isSafeNonNegativeInt(input.amountPaise) || input.amountPaise < 1) {
      fail('INVALID_AMOUNT', "amountPaise must be a positive integer (paise) for mode 'partial'");
    }
    grossRefundPaise = input.amountPaise;
  } else {
    fail('INVALID_INPUT', "mode must be 'partial' or 'full'");
  }
  if (grossRefundPaise > remainingPaise) {
    fail('REFUND_EXCEEDS_INVOICE', 'refund exceeds the remaining refundable balance');
  }

  const reversal = allocateGross(grossRefundPaise, remaining);
  const totalTaxReversalPaise = reversal.cgstPaise + reversal.sgstPaise + reversal.igstPaise;
  const refundNumber = formatSandboxRefundNumber(input.refundSequence);
  let creditNoteNumber: string;
  try {
    creditNoteNumber = formatSandboxCreditNoteNumber(input.creditNoteSequence);
  } catch {
    fail('INVALID_SEQUENCE', 'creditNoteSequence must be a positive integer sequence');
  }

  const creditNote: SandboxRefundCreditNote = Object.freeze({
    documentKind: 'sandbox-refund-credit-note',
    creditNoteNumber,
    invoiceNumber: input.invoice.invoiceNumber,
    refundNumber,
    status: 'draft',
    supplyType: input.invoice.supplyType,
    reason: input.reason,
    taxableReversalPaise: reversal.taxablePaise,
    cgstReversalPaise: reversal.cgstPaise,
    sgstReversalPaise: reversal.sgstPaise,
    igstReversalPaise: reversal.igstPaise,
    totalTaxReversalPaise,
    grandTotalPaise: grossRefundPaise,
    createdAt: input.createdAt,
    issuedAt: null,
    voidedAt: null,
    sandboxOnly: true,
    taxAdvice: false,
    liveIssuance: false,
    watermark: WATERMARK,
    currency: 'INR',
  });

  return Object.freeze({
    documentKind: 'sandbox-refund',
    refundNumber,
    invoiceNumber: input.invoice.invoiceNumber,
    kind: grossRefundPaise === remainingPaise ? 'full' : 'partial',
    requestedMode: input.mode,
    status: 'requested',
    supplyType: input.invoice.supplyType,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    requestFingerprint: requestFingerprint(input),
    grossRefundPaise,
    taxableReversalPaise: reversal.taxablePaise,
    cgstReversalPaise: reversal.cgstPaise,
    sgstReversalPaise: reversal.sgstPaise,
    igstReversalPaise: reversal.igstPaise,
    totalTaxReversalPaise,
    remainingAfterPaise: remainingPaise - grossRefundPaise,
    creditNote,
    createdAt: input.createdAt,
    approvedAt: null,
    creditNoteIssuedAt: null,
    simulatedSettledAt: null,
    closedAt: null,
    sandboxOnly: true,
    taxAdvice: false,
    liveIssuance: false,
    provider: 'off',
    providerRefundId: null,
    providerCallMade: false,
    watermark: WATERMARK,
    currency: 'INR',
  });
}

/**
 * Checks the reconciliation invariant: taxable + CGST + SGST + IGST = gross,
 * tax = CGST + SGST + IGST, and the embedded credit note mirrors the refund.
 * Returns false (never throws) on any mismatch.
 */
export function verifySandboxRefundAmounts(rawRefund: SandboxRefund): boolean {
  try {
    const refund = snapshotRefund(rawRefund);
    if (
      !refund ||
      refund.documentKind !== 'sandbox-refund' ||
      refund.sandboxOnly !== true ||
      refund.taxAdvice !== false ||
      refund.liveIssuance !== false ||
      refund.provider !== 'off' ||
      refund.providerRefundId !== null ||
      refund.providerCallMade !== false ||
      refund.currency !== 'INR' ||
      refund.watermark !== WATERMARK ||
      !REFUND_STATUSES.has(refund.status) ||
      !['partial', 'full'].includes(refund.kind) ||
      !['partial', 'full'].includes(refund.requestedMode) ||
      !['intra-state', 'inter-state'].includes(refund.supplyType) ||
      !/^SANDBOX-RF-[0-9]{6,9}$/.test(refund.refundNumber ?? '') ||
      !/^SANDBOX-INV-[0-9]{6,9}$/.test(refund.invoiceNumber ?? '') ||
      typeof refund.reason !== 'string' || refund.reason.trim() === '' ||
      typeof refund.idempotencyKey !== 'string' ||
      !IDEMPOTENCY_KEY_PATTERN.test(refund.idempotencyKey) ||
      typeof refund.requestFingerprint !== 'string' ||
      refund.requestFingerprint.length === 0 ||
      !isSafeNonNegativeInt(refund.remainingAfterPaise) ||
      parseIsoMs(refund.createdAt) === null ||
      (refund.approvedAt !== null && parseIsoMs(refund.approvedAt) === null) ||
      (refund.creditNoteIssuedAt !== null && parseIsoMs(refund.creditNoteIssuedAt) === null) ||
      (refund.simulatedSettledAt !== null && parseIsoMs(refund.simulatedSettledAt) === null) ||
      (refund.closedAt !== null && parseIsoMs(refund.closedAt) === null)
    ) {
      return false;
    }
    const amounts = [
      refund.grossRefundPaise,
      refund.taxableReversalPaise,
      refund.cgstReversalPaise,
      refund.sgstReversalPaise,
      refund.igstReversalPaise,
      refund.totalTaxReversalPaise,
    ];
    if (!amounts.every(isSafeNonNegativeInt) || refund.grossRefundPaise < 1) return false;
    const cn = refund.creditNote;
    const expectedCnStatus =
      refund.status === 'credit-note-issued' || refund.status === 'simulated-settled'
        ? 'issued'
        : refund.status === 'void'
          ? 'void'
          : 'draft';
    return (
      refund.totalTaxReversalPaise ===
        refund.cgstReversalPaise + refund.sgstReversalPaise + refund.igstReversalPaise &&
      refund.grossRefundPaise === refund.taxableReversalPaise + refund.totalTaxReversalPaise &&
      (refund.supplyType !== 'intra-state' || refund.igstReversalPaise === 0) &&
      (refund.supplyType !== 'inter-state' ||
        (refund.cgstReversalPaise === 0 && refund.sgstReversalPaise === 0)) &&
      cn !== null &&
      typeof cn === 'object' &&
      cn.documentKind === 'sandbox-refund-credit-note' &&
      cn.sandboxOnly === true &&
      cn.taxAdvice === false &&
      cn.liveIssuance === false &&
      cn.currency === 'INR' &&
      cn.watermark === WATERMARK &&
      cn.status === expectedCnStatus &&
      cn.supplyType === refund.supplyType &&
      cn.reason === refund.reason &&
      /^SANDBOX-CN-[0-9]{6,9}$/.test(cn.creditNoteNumber ?? '') &&
      cn.invoiceNumber === refund.invoiceNumber &&
      cn.refundNumber === refund.refundNumber &&
      cn.taxableReversalPaise === refund.taxableReversalPaise &&
      cn.cgstReversalPaise === refund.cgstReversalPaise &&
      cn.sgstReversalPaise === refund.sgstReversalPaise &&
      cn.igstReversalPaise === refund.igstReversalPaise &&
      cn.totalTaxReversalPaise === refund.totalTaxReversalPaise &&
      cn.grandTotalPaise === refund.grossRefundPaise &&
      parseIsoMs(cn.createdAt) !== null &&
      (cn.issuedAt === null || parseIsoMs(cn.issuedAt) !== null) &&
      (cn.voidedAt === null || parseIsoMs(cn.voidedAt) !== null)
    );
  } catch {
    return false;
  }
}

const TRANSITIONS: Record<
  SandboxRefundStatus,
  Partial<Record<SandboxRefundAction, SandboxRefundStatus>>
> = {
  requested: { approve: 'approved', reject: 'rejected', cancel: 'cancelled' },
  approved: { 'issue-credit-note': 'credit-note-issued', cancel: 'cancelled' },
  'credit-note-issued': { 'simulate-settle': 'simulated-settled', void: 'void' },
  'simulated-settled': {},
  rejected: {},
  cancelled: {},
  void: {},
};

/**
 * Applies one state transition, returning a new frozen refund.
 * requested -> approved -> credit-note-issued -> simulated-settled, with
 * reject/cancel before issuance and void only after issuance but before
 * simulated settlement. Terminal states reject everything. The provider
 * stays OFF in every state; settlement is simulated, never executed.
 */
export function transitionSandboxRefund(
  rawRefund: SandboxRefund,
  action: SandboxRefundAction,
  at: string,
): SandboxRefund {
  const refund = snapshotRefund(rawRefund) as SandboxRefund;
  if (!refund || !verifySandboxRefundAmounts(refund)) {
    fail('NOT_SANDBOX', 'refusing to transition a non-sandbox or tampered refund object');
  }
  const atMs = validateTimestamp(at, 'at');
  const next = TRANSITIONS[refund.status]?.[action];
  if (!next) {
    fail('ILLEGAL_TRANSITION', `cannot ${action} a sandbox refund in status '${refund.status}'`);
  }
  const lastMs = Math.max(
    validateTimestamp(refund.createdAt, 'createdAt'),
    refund.approvedAt ? validateTimestamp(refund.approvedAt, 'approvedAt') : 0,
    refund.creditNoteIssuedAt ? validateTimestamp(refund.creditNoteIssuedAt, 'creditNoteIssuedAt') : 0,
  );
  if (atMs < lastMs) {
    fail('INVALID_TIMESTAMP', 'transition timestamp must not precede earlier refund timestamps');
  }
  const creditNote: SandboxRefundCreditNote =
    action === 'issue-credit-note'
      ? Object.freeze({ ...refund.creditNote, status: 'issued' as const, issuedAt: at })
      : action === 'void'
        ? Object.freeze({ ...refund.creditNote, status: 'void' as const, voidedAt: at })
        : Object.freeze({ ...refund.creditNote });
  const terminal = next === 'rejected' || next === 'cancelled' || next === 'void';
  return Object.freeze({
    ...refund,
    status: next,
    creditNote,
    approvedAt: action === 'approve' ? at : refund.approvedAt,
    creditNoteIssuedAt: action === 'issue-credit-note' ? at : refund.creditNoteIssuedAt,
    simulatedSettledAt: action === 'simulate-settle' ? at : refund.simulatedSettledAt,
    closedAt: terminal ? at : refund.closedAt,
  });
}

export interface SandboxRefundSubmitResult {
  refund: SandboxRefund;
  /** True when the idempotency key was already recorded with this request. */
  duplicate: boolean;
}

/**
 * In-memory idempotency ledger for sandbox refund requests. NOT durable:
 * a live implementation would need the transactional durable-store
 * boundary, exactly as the webhook ledger does. Same key + same canonical
 * request returns the recorded refund; same key + different request is a
 * conflict and records nothing.
 */
/** Serializable snapshot of SandboxRefundLedger (see billing-state-persistence). */
export interface SandboxRefundLedgerState {
  refunds: SandboxRefund[];
}

export class SandboxRefundLedger {
  readonly durable = false as const;
  private readonly byKey = new Map<string, SandboxRefund>();

  get size(): number {
    return this.byKey.size;
  }

  submit(rawInput: SandboxRefundInput): SandboxRefundSubmitResult {
    // Snapshot once: the checked key/fingerprint and the created refund
    // must be the same request (flipping key cannot overwrite a prior).
    const input = snapshotInput(rawInput) as SandboxRefundInput;
    const key = input?.idempotencyKey;
    if (typeof key === 'string') {
      const prior = this.byKey.get(key);
      if (prior) {
        if (prior.requestFingerprint !== requestFingerprint(input)) {
          fail(
            'IDEMPOTENCY_CONFLICT',
            'idempotency key was already used with a different refund request',
          );
        }
        return { refund: prior, duplicate: true };
      }
    }
    const refund = createSandboxRefund(input);
    this.byKey.set(refund.idempotencyKey, refund);
    return { refund, duplicate: false };
  }

  getByIdempotencyKey(key: string): SandboxRefund | null {
    return this.byKey.get(key) ?? null;
  }

  applyTransition(key: string, action: SandboxRefundAction, at: string): SandboxRefund {
    const prior = this.byKey.get(key);
    if (!prior) {
      fail('UNKNOWN_IDEMPOTENCY_KEY', 'no sandbox refund recorded for this idempotency key');
    }
    const next = transitionSandboxRefund(prior, action, at);
    this.byKey.set(key, next);
    return next;
  }

  /** Deep-copied snapshot for durable state persistence; no live references. */
  exportState(): SandboxRefundLedgerState {
    return { refunds: [...this.byKey.values()].map((r) => structuredClone(r)) };
  }

  /**
   * Replace contents from a snapshot, keyed by each refund's idempotency
   * key, validating every refund before the swap.
   */
  restoreState(state: SandboxRefundLedgerState): void {
    // Validate/build fully before swapping: a malformed entry must not
    // clear recorded idempotency keys (replay would re-create refunds).
    const snap = state && typeof state === 'object' ? { ...state } : null;
    if (!snap || !Array.isArray(snap.refunds) || snap.refunds.length > 100_000) {
      throw new SandboxRefundError('INVALID_INPUT', 'Malformed refund ledger snapshot.');
    }
    const next = new Map<string, SandboxRefund>();
    for (const raw of [...snap.refunds]) {
      const refund = snapshotRefund(raw);
      if (!refund || !verifySandboxRefundAmounts(refund) || next.has(refund.idempotencyKey)) {
        throw new SandboxRefundError('INVALID_INPUT', 'Malformed refund in ledger snapshot.');
      }
      next.set(refund.idempotencyKey, structuredClone(refund));
    }
    this.byKey.clear();
    for (const [key, refund] of next) this.byKey.set(key, refund);
  }
}

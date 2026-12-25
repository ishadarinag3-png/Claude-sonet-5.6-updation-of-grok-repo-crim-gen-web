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

function validateTimestamp(value: string, field: string): number {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(ms)) {
    fail('INVALID_TIMESTAMP', `${field} must be a parseable ISO timestamp`);
  }
  return ms;
}

function assertPaidSandboxInvoice(invoice: SandboxInvoice): void {
  if (
    !invoice ||
    invoice.documentKind !== 'sandbox-invoice' ||
    invoice.sandboxOnly !== true ||
    invoice.taxAdvice !== false ||
    invoice.liveIssuance !== false ||
    typeof invoice.invoiceNumber !== 'string' ||
    !invoice.invoiceNumber.startsWith('SANDBOX-INV-')
  ) {
    fail('NOT_SANDBOX', 'refusing to refund a non-sandbox invoice object');
  }
  if (invoice.status !== 'paid') {
    fail('INVOICE_NOT_PAID', `refund requires a paid sandbox invoice, got '${invoice.status}'`);
  }
  if (!verifySandboxInvoiceTotals(invoice)) {
    fail('INVALID_INPUT', 'referenced sandbox invoice totals do not reconcile');
  }
}

/** Statuses that reserve refundable balance; rejected/cancelled/void free it. */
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
  for (const prior of priorRefunds) {
    if (
      !prior ||
      prior.documentKind !== 'sandbox-refund' ||
      prior.sandboxOnly !== true ||
      prior.liveIssuance !== false ||
      prior.provider !== 'off' ||
      prior.invoiceNumber !== invoice.invoiceNumber ||
      !verifySandboxRefundAmounts(prior)
    ) {
      fail('PRIOR_REFUND_MISMATCH', 'prior refund does not belong to this sandbox invoice');
    }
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
  assertPaidSandboxInvoice(invoice);
  return componentsTotal(remainingComponents(invoice, priorRefunds));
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
  return JSON.stringify([
    input.invoice?.invoiceNumber ?? null,
    input.refundSequence,
    input.creditNoteSequence,
    input.mode,
    input.amountPaise ?? null,
    input.reason,
    (input.priorRefunds ?? []).map((p) => p?.refundNumber ?? null),
  ]);
}

/**
 * Creates a sandbox refund in 'requested' state with a draft credit note.
 * No provider is contacted; nothing is persisted.
 */
export function createSandboxRefund(input: SandboxRefundInput): SandboxRefund {
  if (!input || typeof input.reason !== 'string' || input.reason.trim() === '') {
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
  assertPaidSandboxInvoice(input.invoice);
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
export function verifySandboxRefundAmounts(refund: SandboxRefund): boolean {
  try {
    if (
      !refund ||
      refund.documentKind !== 'sandbox-refund' ||
      refund.sandboxOnly !== true ||
      refund.liveIssuance !== false ||
      refund.provider !== 'off' ||
      refund.providerRefundId !== null ||
      refund.providerCallMade !== false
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
      cn.liveIssuance === false &&
      cn.invoiceNumber === refund.invoiceNumber &&
      cn.refundNumber === refund.refundNumber &&
      cn.taxableReversalPaise === refund.taxableReversalPaise &&
      cn.cgstReversalPaise === refund.cgstReversalPaise &&
      cn.sgstReversalPaise === refund.sgstReversalPaise &&
      cn.igstReversalPaise === refund.igstReversalPaise &&
      cn.totalTaxReversalPaise === refund.totalTaxReversalPaise &&
      cn.grandTotalPaise === refund.grossRefundPaise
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
  refund: SandboxRefund,
  action: SandboxRefundAction,
  at: string,
): SandboxRefund {
  if (!verifySandboxRefundAmounts(refund)) {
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
      ? Object.freeze({ ...refund.creditNote, status: 'issued', issuedAt: at })
      : action === 'void'
        ? Object.freeze({ ...refund.creditNote, status: 'void', voidedAt: at })
        : refund.creditNote;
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

  submit(input: SandboxRefundInput): SandboxRefundSubmitResult {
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
   * key. Caller must validate first (billing-state-persistence does).
   */
  restoreState(state: SandboxRefundLedgerState): void {
    this.byKey.clear();
    for (const refund of state.refunds) {
      this.byKey.set(refund.idempotencyKey, structuredClone(refund));
    }
  }
}

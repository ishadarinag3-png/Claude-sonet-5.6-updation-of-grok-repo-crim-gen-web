import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnInvoiceSandboxFailure,
  alertOnInvoiceSequenceFailure,
  alertOnRefundSandboxFailure,
  buildInvoiceSandboxFailureAlert,
  buildInvoiceSequenceFailureAlert,
  buildRagGateRejectionAlert,
  buildRefundSandboxFailureAlert,
  classifyInvoiceSandboxFailureCode,
  classifyInvoiceSequenceFailureCode,
  classifyRefundSandboxFailureCode,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { formatSandboxInvoiceNumber } from '../../lib/commercial/invoice-sandbox';
import { formatSandboxRefundNumber } from '../../lib/commercial/refund-sandbox';
import { createInvoiceSequenceAllocator } from '../../lib/commercial/invoice-sequence.server';

// Synthetic fixtures only. Payments OFF, sandbox only, Gate 0 open,
// Level A 0, no official-verified badge ever granted. Gaps fixed here:
// SandboxInvoiceErrorCode (lib/commercial/invoice-sandbox.ts, 11 codes),
// InvoiceSequenceErrorCode (lib/commercial/invoice-sequence.server.ts,
// 9 codes) and SandboxRefundErrorCode (lib/commercial/refund-sandbox.ts,
// 12 codes) were absent from ops alerting; and 8 codes the composed
// RAG answer gate emits (provenance-stage codes plus the gate-level
// PROVENANCE_IDENTITY_MISMATCH) bucketed as UNCLASSIFIED in
// rag_gate_rejection. Only allowlisted codes and counts may reach an
// alert — never an invoice/refund number, GSTIN, idempotency key,
// amount, buyer label, case/chunk id or hash. Unknown/hostile strings
// and normal statuses bucket as UNCLASSIFIED, never echoed.
//
// Severity mirrors the billing-coordinator / index-apply-ledger /
// RAG-provenance precedents: non-sandbox (live-object) boundary,
// money-exceeds-invoice, idempotency conflict, prior-refund mismatch,
// store corrupt/unavailable, sequence exhaustion and provenance
// identity/manifest/hash/level breaches are critical; malformed-input
// rejection and fail-closed backpressure are warning.

const SECRET = 'secret person@example.com SANDBOX-INV-2026-000001 27ABCDE1234F1Z5';

type Sev = 'critical' | 'warning';

const INVOICE_CODES: Array<[string, Sev]> = [
  ['INVALID_INPUT', 'warning'],
  ['INVALID_SEQUENCE', 'warning'],
  ['INVALID_LINE', 'warning'],
  ['INVALID_STATE_CODE', 'warning'],
  ['INVALID_TIMESTAMP', 'warning'],
  ['INVALID_GSTIN_FORMAT', 'warning'],
  ['GSTIN_STATE_MISMATCH', 'warning'],
  ['AMOUNT_OVERFLOW', 'warning'],
  ['ILLEGAL_TRANSITION', 'warning'],
  ['CREDIT_EXCEEDS_INVOICE', 'critical'],
  ['NOT_SANDBOX', 'critical'],
];

const SEQUENCE_CODES: Array<[string, Sev]> = [
  ['INVALID_INPUT', 'warning'],
  ['INVALID_FINANCIAL_YEAR', 'warning'],
  ['INVALID_TIMESTAMP', 'warning'],
  ['NOT_ALLOCATED', 'warning'],
  ['ILLEGAL_TRANSITION', 'warning'],
  ['SEQUENCE_EXHAUSTED', 'critical'],
  ['SEQUENCE_CONTENTION', 'warning'],
  ['STORE_UNAVAILABLE', 'critical'],
  ['STORE_CORRUPT', 'critical'],
];

const REFUND_CODES: Array<[string, Sev]> = [
  ['INVALID_INPUT', 'warning'],
  ['INVALID_SEQUENCE', 'warning'],
  ['INVALID_AMOUNT', 'warning'],
  ['INVALID_TIMESTAMP', 'warning'],
  ['INVALID_IDEMPOTENCY_KEY', 'warning'],
  ['IDEMPOTENCY_CONFLICT', 'critical'],
  ['UNKNOWN_IDEMPOTENCY_KEY', 'warning'],
  ['INVOICE_NOT_PAID', 'warning'],
  ['REFUND_EXCEEDS_INVOICE', 'critical'],
  ['PRIOR_REFUND_MISMATCH', 'critical'],
  ['ILLEGAL_TRANSITION', 'warning'],
  ['NOT_SANDBOX', 'critical'],
];

// Codes lib/rag-answer-gate.server.ts emits (provenance stage +
// gate-level identity check) that previously bucketed UNCLASSIFIED.
const GATE_CODES: Array<[string, Sev]> = [
  ['MANIFEST_INVALID', 'critical'],
  ['DUPLICATE_MANIFEST_CASE_ID', 'critical'],
  ['EMPTY_RETRIEVAL', 'warning'],
  ['MALFORMED_CHUNK', 'warning'],
  ['LEVEL_MISMATCH', 'critical'],
  ['CANONICAL_HASH_MISMATCH', 'critical'],
  ['CHUNK_COUNT_EXCEEDED', 'warning'],
  ['PROVENANCE_IDENTITY_MISMATCH', 'critical'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

function checkFamily(
  build: (input: { reasonCodes: string[] }) => {
    signal: string;
    severity?: string;
    message: string;
    dedupeKey?: string;
    context?: unknown;
  },
  classify: (raw: unknown) => string,
  signal: string,
  dedupePrefix: string,
  codes: Array<[string, Sev]>,
) {
  const dedupeKeys = new Set<string>();
  for (const [code, severity] of codes) {
    const alert = build({ reasonCodes: [code] });
    assert.equal(alert.signal, signal, code);
    assert.equal(alert.severity, severity, code);
    assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
    assert.ok(alert.message.includes(`(${code})`), code);
    assert.equal(
      alert.dedupeKey,
      `${dedupePrefix}:${dedupePrefix}:${code.toLowerCase()}`,
      code,
    );
    dedupeKeys.add(alert.dedupeKey ?? '');
    assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    assert.equal(classify(code), code, code);
  }
  assert.equal(dedupeKeys.size, codes.length);
  // Hostile / status strings bucket UNCLASSIFIED, never echoed.
  for (const raw of [SECRET, 'paid-status', 'credit-note-issued', 'simulated-settled', '']) {
    const alert = build({ reasonCodes: [raw] });
    assert.equal(alert.severity, 'warning', raw);
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
    const json = JSON.stringify(alert);
    assert.ok(!json.includes('example.com'), raw);
    assert.ok(!json.includes('SANDBOX-INV'), raw);
    if (raw) assert.ok(!json.includes(raw), raw);
  }
  const empty = build({ reasonCodes: [] });
  assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  assert.equal(classify(null), 'UNCLASSIFIED');
  assert.equal(classify(SECRET), 'UNCLASSIFIED');
}

describe('invoice sandbox codes in ops alerting', () => {
  it('each code classifies distinctly; hostile input unclassified', () => {
    checkFamily(
      buildInvoiceSandboxFailureAlert,
      classifyInvoiceSandboxFailureCode,
      'invoice_sandbox_failure',
      'invoice-sandbox',
      INVOICE_CODES,
    );
  });

  it('real thrown invoice error classifies; forged error unclassified', () => {
    let thrown: unknown;
    try {
      formatSandboxInvoiceNumber(0);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof Error);
    const alert = buildInvoiceSandboxFailureAlert({
      reasonCodes: [],
      error: thrown,
    });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { INVALID_SEQUENCE: 1 });
    const forged = buildInvoiceSandboxFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });
});

describe('invoice sequence codes in ops alerting', () => {
  it('each code classifies distinctly; hostile input unclassified', () => {
    checkFamily(
      buildInvoiceSequenceFailureAlert,
      classifyInvoiceSequenceFailureCode,
      'invoice_sequence_failure',
      'invoice-sequence',
      SEQUENCE_CODES,
    );
  });

  it('counted failures keep counts; critical outranks warning', () => {
    const alert = buildInvoiceSequenceFailureAlert({
      operation: 'allocate',
      reasonCodes: ['nonsense'],
      failures: [
        { code: 'SEQUENCE_CONTENTION', count: 3 },
        { code: 'STORE_CORRUPT', count: 2 },
        { code: SECRET, count: 4 },
        null as never,
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 6,
      SEQUENCE_CONTENTION: 3,
      STORE_CORRUPT: 2,
    });
    assert.ok(alert.dedupeKey?.includes('store_corrupt'));
    assert.ok(alert.message.includes('11 reason(s)'));
    assert.ok(!JSON.stringify(alert).includes('example.com'));
  });

  it('real missing-store error classifies critical', () => {
    let thrown: unknown;
    try {
      createInvoiceSequenceAllocator(undefined as never);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof Error);
    const alert = buildInvoiceSequenceFailureAlert({
      reasonCodes: [],
      error: thrown,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { STORE_UNAVAILABLE: 1 });
  });
});

describe('refund sandbox codes in ops alerting', () => {
  it('each code classifies distinctly; hostile input unclassified', () => {
    checkFamily(
      buildRefundSandboxFailureAlert,
      classifyRefundSandboxFailureCode,
      'refund_sandbox_failure',
      'refund-sandbox',
      REFUND_CODES,
    );
  });

  it('hostile counts sanitised; real thrown refund error classifies', () => {
    const alert = buildRefundSandboxFailureAlert({
      reasonCodes: [],
      failures: [
        { code: 'REFUND_EXCEEDS_INVOICE', count: SECRET },
        { code: 'INVALID_AMOUNT', count: -5 },
        { code: 'INVALID_INPUT', count: Number.NaN },
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      REFUND_EXCEEDS_INVOICE: 1,
      INVALID_AMOUNT: 1,
      INVALID_INPUT: 1,
    });
    assert.ok(!JSON.stringify(alert).includes('example.com'));

    let thrown: unknown;
    try {
      formatSandboxRefundNumber(0);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof Error);
    const real = buildRefundSandboxFailureAlert({
      reasonCodes: [],
      error: thrown,
    });
    assert.deepEqual(reasonCounts(real), { INVALID_SEQUENCE: 1 });
  });
});

describe('rag answer gate residual codes in ops alerting', () => {
  it('provenance-stage and gate-level codes classify distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of GATE_CODES) {
      const alert = buildRagGateRejectionAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'rag_gate_rejection', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
      dedupeKeys.add(alert.dedupeKey ?? '');
    }
    assert.equal(dedupeKeys.size, GATE_CODES.length);
    // Critical gate code outranks a warning code in the dedupe key.
    const mixed = buildRagGateRejectionAlert({
      reasonCodes: ['EMPTY_RETRIEVAL', 'PROVENANCE_IDENTITY_MISMATCH'],
    });
    assert.equal(mixed.severity, 'critical');
    assert.ok(mixed.dedupeKey?.includes('provenance_identity_mismatch'));
  });
});

describe('invoice/refund alert dispatch', () => {
  it('records provider-OFF, dedupes repeats, never throws', async () => {
    for (const [alertOn, code, signal] of [
      [alertOnInvoiceSandboxFailure, 'NOT_SANDBOX', 'invoice_sandbox_failure'],
      [alertOnInvoiceSequenceFailure, 'STORE_CORRUPT', 'invoice_sequence_failure'],
      [alertOnRefundSandboxFailure, 'REFUND_EXCEEDS_INVOICE', 'refund_sandbox_failure'],
    ] as const) {
      const sink = createInMemoryAlertSink();
      const dispatcher = createAlertDispatcher({ sink });
      const input = { reasonCodes: [code] };
      const first = await alertOn(input, dispatcher);
      assert.equal(first?.status, 'recorded', signal);
      assert.equal(first?.record.provider, 'off', signal);
      assert.equal(first?.record.externalSendingEnabled, false, signal);
      assert.equal(first?.record.signal, signal, signal);
      const second = await alertOn(input, dispatcher);
      assert.equal(second?.status, 'suppressed_cooldown', signal);
      assert.equal(sink.records.length, 1, signal);
      assert.ok(sink.records[0].message.includes('payments stay OFF'), signal);
      assert.ok(sink.records[0].message.includes('Gate 0 stays open'), signal);
      assert.ok(sink.records[0].message.includes('Level A stays 0'), signal);
    }
  });
});

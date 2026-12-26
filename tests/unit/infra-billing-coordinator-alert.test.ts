import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnBillingCoordinatorFailure,
  buildBillingCoordinatorFailureAlert,
  classifyBillingCoordinatorError,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  BillingCoordinatorError,
  SandboxBillingCoordinator,
} from '../../lib/commercial/billing-coordinator.server';

// Synthetic fixtures only. Alert provider OFF, payments OFF, sandbox
// only, Gate 0 open, Level A 0, no real entitlement ever granted.
// Gap fixed here: sandbox billing-coordinator
// (lib/commercial/billing-coordinator.server.ts) error codes were
// absent from ops alerting. Only allowlisted codes and counts may
// reach an alert — never a subscription/invoice/refund id, idempotency
// key, amount, email or error message (messages embed ids/keys).
// Unknown/hostile strings bucket as UNCLASSIFIED.

const SECRET = 'secret person@example.com sub_123 inv_456 key_789';

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['LIVE_MODE_REFUSED', 'critical'],
  ['INVALID_INPUT', 'warning'],
  ['IDEMPOTENCY_CONFLICT', 'critical'],
  ['UNKNOWN_SUBSCRIPTION', 'warning'],
  ['UNKNOWN_INVOICE', 'warning'],
  ['UNKNOWN_REFUND', 'warning'],
  ['ILLEGAL_TRANSITION', 'warning'],
  ['INVOICE_EXISTS', 'warning'],
  ['INVOICE_NOT_PAID', 'warning'],
  ['REFUND_EXCEEDS_INVOICE', 'critical'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected function to throw');
}

describe('billing coordinator codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildBillingCoordinatorFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'billing_coordinator_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `billing-coordinator:billing-coordinator:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildBillingCoordinatorFailureAlert({
      operation: 'issue-invoice',
      reasonCodes: ['nonsense', 'nonsense', 'IDEMPOTENCY_CONFLICT'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 2,
      IDEMPOTENCY_CONFLICT: 1,
    });
    assert.ok(alert.dedupeKey?.includes('idempotency_conflict'));
  });

  it('unknown and hostile codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, 'STATE_NOT_FOUND', 'active', 'paid', '']) {
      const alert = buildBillingCoordinatorFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes('sub_123'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildBillingCoordinatorFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('real live-mode refusal classifies critical; message never echoed', () => {
    const real = thrown(() => new SandboxBillingCoordinator({ mode: 'live' }));
    assert.equal(classifyBillingCoordinatorError(real), 'LIVE_MODE_REFUSED');
    const alert = buildBillingCoordinatorFailureAlert({
      reasonCodes: [],
      error: real,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { LIVE_MODE_REFUSED: 1 });

    const labelled = buildBillingCoordinatorFailureAlert({
      reasonCodes: [],
      error: new BillingCoordinatorError('REFUND_EXCEEDS_INVOICE', SECRET),
    });
    assert.equal(labelled.severity, 'critical');
    assert.deepEqual(reasonCounts(labelled), { REFUND_EXCEEDS_INVOICE: 1 });
    const json = JSON.stringify(labelled);
    assert.ok(!json.includes('example.com'));
    assert.ok(!json.includes('inv_456'));

    const forged = buildBillingCoordinatorFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
    assert.equal(classifyBillingCoordinatorError(null), 'UNCLASSIFIED');
    assert.equal(classifyBillingCoordinatorError(SECRET), 'UNCLASSIFIED');
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['LIVE_MODE_REFUSED'] };
    const first = await alertOnBillingCoordinatorFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'billing_coordinator_failure');
    const second = await alertOnBillingCoordinatorFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('payments stay OFF'));
    assert.ok(sink.records[0].message.includes('sandbox only'));
    assert.ok(sink.records[0].message.includes('no real entitlement'));
  });
});

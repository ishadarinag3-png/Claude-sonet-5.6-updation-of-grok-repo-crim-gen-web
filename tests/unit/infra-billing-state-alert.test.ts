import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnBillingStateFailure,
  buildBillingStateFailureAlert,
  classifyBillingStateError,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  BillingStateError,
  parseBillingStateEnvelope,
} from '../../lib/commercial/billing-state-persistence.server';

// Synthetic fixtures only. Alert provider OFF, payments OFF, sandbox
// only, Gate 0 open, Level A 0, no real entitlement ever granted.
// Gap fixed here: billing-state persistence
// (lib/commercial/billing-state-persistence.server.ts) error codes
// were absent from ops alerting. Only allowlisted codes and counts
// may reach an alert — never a subscription/invoice/refund id,
// idempotency key, checksum, amount, email or error message
// (messages embed ids/keys). Unknown/hostile strings bucket as
// UNCLASSIFIED.

const SECRET = 'secret person@example.com sub_123 inv_456 key_789 99900';

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['LIVE_MODE_REFUSED', 'critical'],
  ['STATE_CORRUPT', 'critical'],
  ['STATE_VERSION_MISMATCH', 'warning'],
  ['STATE_VERSION_CONFLICT', 'warning'],
  ['STATE_NOT_FOUND', 'warning'],
  ['STATE_STORE_UNAVAILABLE', 'critical'],
  ['INVALID_INPUT', 'warning'],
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

describe('billing state codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildBillingStateFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'billing_state_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `billing-state:billing-state:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildBillingStateFailureAlert({
      operation: 'restore-state',
      reasonCodes: ['nonsense', 'nonsense', 'STATE_CORRUPT'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 2,
      STATE_CORRUPT: 1,
    });
    assert.ok(alert.dedupeKey?.includes('state_corrupt'));
  });

  it('unknown and hostile codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, 'IDEMPOTENCY_CONFLICT', 'active', 'paid', '']) {
      const alert = buildBillingStateFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes('sub_123'), raw);
      assert.ok(!json.includes('99900'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildBillingStateFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('real corrupt/live refusals classify critical; message never echoed', () => {
    const corrupt = thrown(() => parseBillingStateEnvelope({ schemaVersion: 1 }));
    assert.equal(classifyBillingStateError(corrupt), 'LIVE_MODE_REFUSED');
    const alert = buildBillingStateFailureAlert({
      reasonCodes: [],
      error: corrupt,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { LIVE_MODE_REFUSED: 1 });

    const labelled = buildBillingStateFailureAlert({
      reasonCodes: [],
      error: new BillingStateError('STATE_CORRUPT', SECRET),
    });
    assert.equal(labelled.severity, 'critical');
    assert.deepEqual(reasonCounts(labelled), { STATE_CORRUPT: 1 });
    const json = JSON.stringify(labelled);
    assert.ok(!json.includes('example.com'));
    assert.ok(!json.includes('inv_456'));
    assert.ok(!json.includes('99900'));

    const forged = buildBillingStateFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
    assert.equal(classifyBillingStateError(null), 'UNCLASSIFIED');
    assert.equal(classifyBillingStateError(SECRET), 'UNCLASSIFIED');
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['STATE_CORRUPT'] };
    const first = await alertOnBillingStateFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'billing_state_failure');
    const second = await alertOnBillingStateFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('payments stay OFF'));
    assert.ok(sink.records[0].message.includes('sandbox only'));
    assert.ok(sink.records[0].message.includes('no real entitlement'));
  });
});

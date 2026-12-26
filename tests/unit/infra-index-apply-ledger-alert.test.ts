import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnIndexApplyLedgerFailure,
  buildIndexApplyLedgerFailureAlert,
  classifyIndexApplyLedgerFailureCode,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  createDurableIndexApplyLedger,
  InMemoryIndexApplyLedgerStore,
} from '../../lib/search/index-apply-ledger.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// nothing applied/recorded/published, no official-verified badge ever
// granted. Gap fixed here: index apply ledger
// (lib/search/index-apply-ledger.server.ts) IndexApplyLedgerErrorCode
// values were absent from ops alerting (6 of 7 codes unclassified;
// INVALID_INPUT appeared only for other subsystems). Only allowlisted
// codes and counts may reach an alert — never a plan fingerprint,
// idempotency key/hash, checkpoint detail or judgment/chunk content.
// Unknown/hostile strings bucket as UNCLASSIFIED.
//
// Severity: STORE_CORRUPT (stored record fails structural validation
// and is never repaired/reset — resetting would forget applied keys
// and re-apply operations), CHECKPOINT_REGRESSION (resume point moves
// backwards) and CHECKPOINT_MISMATCH (batch shape conflicts with the
// recorded checkpoint for the plan) are integrity conflicts that can
// break idempotent skip / resume consistency, and STORE_UNAVAILABLE
// means the durable home itself is missing or failing (fail-closed,
// no in-memory fallback in production) — all critical. INVALID_INPUT
// is malformed-input rejection, and LEDGER_CAPACITY_EXCEEDED /
// LEDGER_CONTENTION are fail-closed backpressure (nothing recorded,
// keys never evicted; retry or an owner archival decision resolves
// them) — warning, cooldown-deduped.

const SECRET = 'secret person@example.com syn-plan-1 ' + 'a'.repeat(64);
const FP = 'b'.repeat(64);
const key = (n: number) => n.toString(16).padStart(64, '0');

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['INVALID_INPUT', 'warning'],
  ['CHECKPOINT_MISMATCH', 'critical'],
  ['CHECKPOINT_REGRESSION', 'critical'],
  ['LEDGER_CAPACITY_EXCEEDED', 'warning'],
  ['LEDGER_CONTENTION', 'warning'],
  ['STORE_UNAVAILABLE', 'critical'],
  ['STORE_CORRUPT', 'critical'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('index apply ledger codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildIndexApplyLedgerFailureAlert({
        reasonCodes: [code],
      });
      assert.equal(alert.signal, 'index_apply_ledger_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `index-apply-ledger:index-apply-ledger:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
      assert.equal(classifyIndexApplyLedgerFailureCode(code), code, code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('counted failures keep counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildIndexApplyLedgerFailureAlert({
      operation: 'record-batch',
      reasonCodes: ['nonsense'],
      failures: [
        { code: 'LEDGER_CONTENTION', count: 3 },
        { code: 'STORE_CORRUPT', count: 2 },
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 1,
      LEDGER_CONTENTION: 3,
      STORE_CORRUPT: 2,
    });
    assert.ok(alert.dedupeKey?.includes('store_corrupt'));
    assert.ok(alert.message.includes('6 reason(s)'));
  });

  it('unknown and hostile codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, 'recorded-status', 'applied-status', '']) {
      const alert = buildIndexApplyLedgerFailureAlert({
        reasonCodes: [raw],
      });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes('syn-plan-1'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildIndexApplyLedgerFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(classifyIndexApplyLedgerFailureCode(null), 'UNCLASSIFIED');
    assert.equal(
      classifyIndexApplyLedgerFailureCode(SECRET),
      'UNCLASSIFIED',
    );
  });

  it('hostile failure counts are sanitised, never echoed or looped', () => {
    const alert = buildIndexApplyLedgerFailureAlert({
      reasonCodes: [],
      failures: [
        { code: 'CHECKPOINT_REGRESSION', count: SECRET },
        { code: 'INVALID_INPUT', count: -5 },
        { code: 'LEDGER_CAPACITY_EXCEEDED', count: Number.NaN },
        { code: SECRET, count: 4 },
        null as never,
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      CHECKPOINT_REGRESSION: 1,
      INVALID_INPUT: 1,
      LEDGER_CAPACITY_EXCEEDED: 1,
      UNCLASSIFIED: 5,
    });
    assert.ok(!JSON.stringify(alert).includes('example.com'));
  });

  it('real ledger checkpoint regression classifies critical, no hash echoed', async () => {
    const api = createDurableIndexApplyLedger(
      new InMemoryIndexApplyLedgerStore(),
    );
    await api.recordBatch({
      planFingerprint: FP,
      idempotencyKeys: [key(1)],
      checkpoint: { batchSize: 50, nextBatchIndex: 2, totalBatches: 3 },
    });
    let thrown: unknown;
    try {
      await api.recordBatch({
        planFingerprint: FP,
        idempotencyKeys: [key(2)],
        checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 3 },
      });
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof Error);
    const alert = buildIndexApplyLedgerFailureAlert({
      reasonCodes: [],
      error: thrown,
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { CHECKPOINT_REGRESSION: 1 });
    const json = JSON.stringify(alert);
    assert.ok(!json.includes(FP));
    assert.ok(!json.includes(key(1)));
    assert.ok(!json.includes(key(2)));

    const forged = buildIndexApplyLedgerFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['STORE_CORRUPT'] };
    const first = await alertOnIndexApplyLedgerFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'index_apply_ledger_failure');
    const second = await alertOnIndexApplyLedgerFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('nothing applied'));
    assert.ok(sink.records[0].message.includes('Gate 0 stays open'));
    assert.ok(sink.records[0].message.includes('Level A stays 0'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnOwnerDecisionsFailure,
  buildOwnerDecisionsFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { OwnerDecisionPersistenceError } from '../../lib/owner-decisions-persistence.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// launchGateClosed always false, deletion never performed. Gap fixed
// here: owner-decisions service (lib/owner-decisions-service.server.ts)
// reason/error codes were absent from ops alerting entirely, so a
// corrupt decision register, an attempted overwrite of a recorded
// owner decision and a routine validation rejection were
// indistinguishable (or invisible) to ops. Each code the register /
// service / persistence layer can surface must classify distinctly,
// counts only; unknown/hostile runtime strings bucket as UNCLASSIFIED
// and are never echoed. No decision/option id, owner reference or
// date may reach an alert.

const SECRET = 'secret-ref person@example.com https://example.com/x?y=1';
const HASH_LIKE = 'a'.repeat(64);

// Critical: register integrity/availability (corrupt, unavailable,
// invalid-input persistence; invalid register / catalogue entry
// missing) and governance-breach attempts the register refused
// (recording over an already-recorded decision without a superseding
// reference, or with a mismatched one). Warning: ordinary validation
// rejections and CAS version conflicts (bounded contention, already
// retried by the service).
const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['CORRUPT_RECORD', 'critical'],
  ['UNAVAILABLE', 'critical'],
  ['INVALID_INPUT', 'critical'],
  ['invalid-register', 'critical'],
  ['decision-not-in-register', 'critical'],
  ['duplicate-decision', 'critical'],
  ['supersede-reference-mismatch', 'critical'],
  ['invalid-input', 'warning'],
  ['unexpected-field', 'warning'],
  ['unknown-decision', 'warning'],
  ['unknown-option', 'warning'],
  ['invalid-owner-reference', 'warning'],
  ['invalid-decision-date', 'warning'],
  ['nothing-to-supersede', 'warning'],
  ['version-conflict', 'warning'],
  ['VERSION_CONFLICT', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('owner decisions service codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildOwnerDecisionsFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'owner_decisions_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `owner-decisions:owner-decisions:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks warning', () => {
    const alert = buildOwnerDecisionsFailureAlert({
      operation: 'owner-record-decision',
      reasonCodes: [
        'unknown-decision',
        'unknown-decision',
        'invalid-decision-date',
        'supersede-reference-mismatch',
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      'unknown-decision': 2,
      'invalid-decision-date': 1,
      'supersede-reference-mismatch': 1,
    });
    assert.equal(
      (alert.context as { totalRejections: number }).totalRejections, 4);
    assert.equal(
      alert.dedupeKey,
      'owner-decisions:owner-record-decision:supersede-reference-mismatch');
  });

  it('unknown/hostile strings bucket as UNCLASSIFIED, never leak', () => {
    const hostile = [
      SECRET,
      HASH_LIKE,
      'syn-owner-reference-secret',
      'syn-decision-secret-id',
      'duplicate-decision:syn-decision-secret-id',
      'corrupt_record',
      ' CORRUPT_RECORD ',
      '2026-12-26',
      '',
    ];
    const alert = buildOwnerDecisionsFailureAlert({ reasonCodes: hostile });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: hostile.length });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-ref', 'person@example.com',
      'example.com', HASH_LIKE, 'syn-owner-reference-secret',
      'syn-decision-secret-id', '2026-12-26']) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
  });

  it('non-string runtime values and empty input fail closed', () => {
    const alert = buildOwnerDecisionsFailureAlert({
      reasonCodes: [null, undefined, 42, {}, ['CORRUPT_RECORD']] as never,
    });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 5 });
    assert.ok(!JSON.stringify(alert).includes('CORRUPT_RECORD'));
    const empty = buildOwnerDecisionsFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(empty.severity, 'warning');
  });

  it('thrown persistence error contributes only its allowlisted code', () => {
    const err = new OwnerDecisionPersistenceError(
      'CORRUPT_RECORD', `backend detail ${SECRET} ${HASH_LIKE}`);
    const alert = buildOwnerDecisionsFailureAlert({ reasonCodes: [], error: err });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { CORRUPT_RECORD: 1 });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-ref', 'person@example.com', HASH_LIKE]) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
    const forged = Object.assign(new Error(SECRET), { code: 'syn-owner-reference-secret' });
    const forgedAlert = buildOwnerDecisionsFailureAlert(
      { reasonCodes: [], error: forged });
    assert.deepEqual(reasonCounts(forgedAlert), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forgedAlert).includes('syn-owner-reference-secret'));
    assert.ok(!JSON.stringify(forgedAlert).includes('person@example.com'));
  });

  it('dispatches through local sink only, deduped, counts survive redaction', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['duplicate-decision'] };
    const first = await alertOnOwnerDecisionsFailure(input, dispatcher);
    const second = await alertOnOwnerDecisionsFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'owner_decisions_failure');
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
    assert.deepEqual(
      (sink.records[0].context as { reasonCounts: unknown }).reasonCounts,
      { 'duplicate-decision': 1 });
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnGate0RegisterFailure,
  buildGate0RegisterFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { Gate0RegisterPersistenceError } from '../../lib/gate0-register-persistence.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// no source cleared. Gap fixed here: Gate 0 register service
// (lib/gate0-register-service.server.ts) reason/persistence codes were
// absent from ops alerting entirely, so a corrupt register, an
// attempted clearance without counsel sign-off and a routine
// validation rejection were indistinguishable (or invisible) to ops.
// Each code must classify distinctly, counts only; unknown/hostile
// runtime strings bucket as UNCLASSIFIED and are never echoed.

const SECRET = 'secret-source person@example.com https://example.com/terms?x=1';
const HASH_LIKE = 'a'.repeat(64);

// Critical: attempted clearance without evidence/sign-off,
// monotonic-preservation breach (regressed Cleared claim / dropped
// evidence), and persistence corrupt/unavailable/invalid-input
// (register cannot be trusted or reached). Warning: ordinary
// validation rejections and CAS version conflicts (bounded
// contention; the service already retried).
const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['cleared-without-evidence', 'critical'],
  ['cleared-without-counsel-sign-off', 'critical'],
  ['cleared-without-owner-sign-off', 'critical'],
  ['monotonic-preservation', 'critical'],
  ['CORRUPT_RECORD', 'critical'],
  ['UNAVAILABLE', 'critical'],
  ['INVALID_INPUT', 'critical'],
  ['unknown-field', 'warning'],
  ['record-not-object', 'warning'],
  ['sources-malformed', 'warning'],
  ['sources-empty', 'warning'],
  ['sources-too-many', 'warning'],
  ['source-malformed', 'warning'],
  ['source-id-malformed', 'warning'],
  ['source-duplicate', 'warning'],
  ['status-unknown', 'warning'],
  ['evidence-malformed', 'warning'],
  ['evidence-termsCaptureRef-missing', 'warning'],
  ['evidence-robotsTxtPosition-missing', 'warning'],
  ['evidence-capturedByRef-missing', 'warning'],
  ['evidence-simReviewRef-missing', 'warning'],
  ['evidence-rateLimit-missing', 'warning'],
  ['evidence-redistributionPosition-missing', 'warning'],
  ['evidence-privacyDuties-missing', 'warning'],
  ['evidence-termsSha256-malformed', 'warning'],
  ['evidence-capturedAt-malformed', 'warning'],
  ['evidence-permittedMethod-unknown', 'warning'],
  ['evidence-writtenPermission-malformed', 'warning'],
  ['evidence-writtenPermission-reference-missing', 'warning'],
  ['evidence-writtenPermission-reference-unexpected', 'warning'],
  ['counsel-sign-off-malformed', 'warning'],
  ['owner-sign-off-malformed', 'warning'],
  ['version-conflict', 'warning'],
  ['VERSION_CONFLICT', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('Gate 0 register service codes in ops alerting', () => {
  it('each service/validator/persistence code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildGate0RegisterFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'gate0_register_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey, `gate0-register:gate0-register:${code.toLowerCase()}`, code);
      dedupeKeys.add(alert.dedupeKey);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks warning', () => {
    const alert = buildGate0RegisterFailureAlert({
      operation: 'gate0-record-source',
      reasonCodes: [
        'status-unknown', 'status-unknown', 'version-conflict',
        'cleared-without-counsel-sign-off',
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      'status-unknown': 2,
      'version-conflict': 1,
      'cleared-without-counsel-sign-off': 1,
    });
    assert.equal(
      (alert.context as { totalRejections: number }).totalRejections, 4);
    assert.equal(
      alert.dedupeKey,
      'gate0-register:gate0-record-source:cleared-without-counsel-sign-off');
  });

  it('unknown/hostile strings bucket as UNCLASSIFIED and never leak', () => {
    const hostile = [
      SECRET,
      HASH_LIKE,
      'syn-source-secret-id',
      'cleared-without-evidence:syn-source-secret-id', // unstripped label
      'unknown-field:sources.evilField',
      'CORRUPT_RECORD_EXTRA',
      'corrupt_record',
      ' CORRUPT_RECORD ',
      '',
    ];
    const alert = buildGate0RegisterFailureAlert({ reasonCodes: hostile });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: hostile.length });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-source', 'person@example.com',
      'example.com', HASH_LIKE, 'syn-source-secret-id', 'evilField']) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
  });

  it('non-string runtime values and empty input fail closed', () => {
    const alert = buildGate0RegisterFailureAlert({
      reasonCodes: [null, undefined, 42, {}, ['CORRUPT_RECORD']] as never,
    });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 5 });
    assert.ok(!JSON.stringify(alert).includes('CORRUPT_RECORD'));
    const empty = buildGate0RegisterFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('thrown persistence error contributes only its allowlisted code', () => {
    const err = new Gate0RegisterPersistenceError(
      'CORRUPT_RECORD', `backend detail ${SECRET} ${HASH_LIKE}`);
    const alert = buildGate0RegisterFailureAlert({ reasonCodes: [], error: err });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { CORRUPT_RECORD: 1 });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-source', 'person@example.com', HASH_LIKE]) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
    // Hostile forged code/message never echoed.
    const forged = Object.assign(new Error(SECRET), { code: 'syn-source-secret-id' });
    const forgedAlert = buildGate0RegisterFailureAlert({ reasonCodes: [], error: forged });
    assert.deepEqual(reasonCounts(forgedAlert), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forgedAlert).includes('syn-source-secret-id'));
    assert.ok(!JSON.stringify(forgedAlert).includes('person@example.com'));
  });

  it('dispatches through local sink only, deduped, counts survive redaction', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['cleared-without-owner-sign-off'] };
    const first = await alertOnGate0RegisterFailure(input, dispatcher);
    const second = await alertOnGate0RegisterFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
    assert.deepEqual(
      (sink.records[0].context as { reasonCounts: unknown }).reasonCounts,
      { 'cleared-without-owner-sign-off': 1 });
  });
});

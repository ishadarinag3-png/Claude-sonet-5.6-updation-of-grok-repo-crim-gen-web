import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnPrivacyDispositionFailure,
  buildPrivacyDispositionFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { PrivacyDispositionServiceError } from '../../lib/privacy-disposition-service.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// deletion never performed. Gap fixed here: privacy-disposition service
// (lib/privacy-disposition-service.server.ts) error codes were absent
// from ops alerting entirely, so a corrupt quarantine register, a
// four-eyes/role clearance attempt and a routine validation rejection
// were indistinguishable (or invisible) to ops — only the generic
// bucket could ever carry them. Each of the service's 18 sanitised
// codes must classify distinctly, counts only; unknown/hostile runtime
// strings (including raw register/persistence codes the service never
// surfaces) bucket as UNCLASSIFIED and are never echoed. No item id,
// reviewer id or stored value may reach an alert.

const SECRET = 'secret-item person@example.com https://example.com/x?y=1';
const HASH_LIKE = 'a'.repeat(64);

// Critical: register integrity/availability (corrupt, unavailable,
// invalid-input persistence, CAS conflict exhausted after bounded
// retries) and governance-breach attempts (four-eyes, role/reason not
// permitted, duplicate approval, illegal/terminal transition — an
// attempted clearance path the state machine refused). Warning:
// ordinary validation/lookup rejections.
const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['CORRUPT_RECORD', 'critical'],
  ['UNAVAILABLE', 'critical'],
  ['INVALID_INPUT', 'critical'],
  ['CONFLICT_EXHAUSTED', 'critical'],
  ['FOUR_EYES_REQUIRED', 'critical'],
  ['ROLE_NOT_PERMITTED', 'critical'],
  ['REASON_NOT_PERMITTED', 'critical'],
  ['DUPLICATE_APPROVAL', 'critical'],
  ['ILLEGAL_TRANSITION', 'critical'],
  ['TERMINAL_STATE', 'critical'],
  ['DUPLICATE_ITEM', 'warning'],
  ['UNKNOWN_ITEM', 'warning'],
  ['INVALID_ITEM_ID', 'warning'],
  ['INVALID_REVIEWER_ID', 'warning'],
  ['UNKNOWN_FIELD', 'warning'],
  ['UNKNOWN_ACTION', 'warning'],
  ['INVALID_TIMESTAMP', 'warning'],
  ['MALFORMED_ENTRY', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('privacy disposition service codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildPrivacyDispositionFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'privacy_disposition_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `privacy-disposition:privacy-disposition:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks warning', () => {
    const alert = buildPrivacyDispositionFailureAlert({
      operation: 'privacy-transition',
      reasonCodes: ['UNKNOWN_ITEM', 'UNKNOWN_ITEM', 'DUPLICATE_ITEM', 'FOUR_EYES_REQUIRED'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNKNOWN_ITEM: 2,
      DUPLICATE_ITEM: 1,
      FOUR_EYES_REQUIRED: 1,
    });
    assert.equal(
      (alert.context as { totalRejections: number }).totalRejections, 4);
    assert.equal(
      alert.dedupeKey,
      'privacy-disposition:privacy-transition:four_eyes_required');
  });

  it('unknown/hostile/raw-inner strings bucket as UNCLASSIFIED, never leak', () => {
    const hostile = [
      SECRET,
      HASH_LIKE,
      'syn-item-secret-id',
      'syn-reviewer-secret-id',
      'FOUR_EYES_REQUIRED:syn-item-secret-id',
      'VERSION_CONFLICT', // retried inside the service; never surfaces
      'DUPLICATE_ITEM_ID', // raw register code; service maps it
      'corrupt_record',
      ' CORRUPT_RECORD ',
      '',
    ];
    const alert = buildPrivacyDispositionFailureAlert({ reasonCodes: hostile });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: hostile.length });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-item', 'person@example.com',
      'example.com', HASH_LIKE, 'syn-item-secret-id',
      'syn-reviewer-secret-id', 'VERSION_CONFLICT', 'DUPLICATE_ITEM_ID']) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
  });

  it('non-string runtime values and empty input fail closed', () => {
    const alert = buildPrivacyDispositionFailureAlert({
      reasonCodes: [null, undefined, 42, {}, ['CORRUPT_RECORD']] as never,
    });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 5 });
    assert.ok(!JSON.stringify(alert).includes('CORRUPT_RECORD'));
    const empty = buildPrivacyDispositionFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(empty.severity, 'warning');
  });

  it('thrown service error contributes only its allowlisted code', () => {
    const err = new PrivacyDispositionServiceError(
      'CORRUPT_RECORD', `backend detail ${SECRET} ${HASH_LIKE}`);
    const alert = buildPrivacyDispositionFailureAlert({ reasonCodes: [], error: err });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { CORRUPT_RECORD: 1 });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-item', 'person@example.com', HASH_LIKE]) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
    const forged = Object.assign(new Error(SECRET), { code: 'syn-item-secret-id' });
    const forgedAlert = buildPrivacyDispositionFailureAlert(
      { reasonCodes: [], error: forged });
    assert.deepEqual(reasonCounts(forgedAlert), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forgedAlert).includes('syn-item-secret-id'));
    assert.ok(!JSON.stringify(forgedAlert).includes('person@example.com'));
  });

  it('dispatches through local sink only, deduped, counts survive redaction', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['FOUR_EYES_REQUIRED'] };
    const first = await alertOnPrivacyDispositionFailure(input, dispatcher);
    const second = await alertOnPrivacyDispositionFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'privacy_disposition_failure');
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
    assert.deepEqual(
      (sink.records[0].context as { reasonCounts: unknown }).reasonCounts,
      { FOUR_EYES_REQUIRED: 1 });
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnSessionRevocationFailure,
  buildSessionRevocationFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  SessionRevocationUnavailableError,
  SessionRevokedError,
} from '../../lib/session-revocation.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// deletion never performed. Gap fixed here: session-revocation service
// (lib/session-revocation-service.server.ts /
// lib/session-revocation.server.ts) reason/error codes were absent
// from ops alerting entirely, so a revocation store that cannot be
// checked (503, fail-closed), a corrupt revocation record, a
// misconfigured freshness policy and an ordinary revoked/stale token
// were indistinguishable (or invisible) to ops. Each code the
// evaluator/service can surface must classify distinctly, counts
// only; unknown/hostile runtime strings bucket as UNCLASSIFIED and
// are never echoed. No uid, token, timestamp or watermark may reach
// an alert.

const SECRET = 'secret-token person@example.com https://example.com/x?y=1';
const HASH_LIKE = 'a'.repeat(64);

// Critical: the check could not run or cannot be trusted
// (store unavailable, corrupt revocation record, invalid freshness
// policy) — an operator must act before sessions can be evaluated.
// Warning: a presented session was refused fail-closed as designed
// (revoked, stale, malformed/future-dated token claims); repeats are
// cooldown-deduped and auth-failure spikes are tracked separately.
const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['SESSION_REVOCATION_UNAVAILABLE', 'critical'],
  ['revocation-record-invalid', 'critical'],
  ['invalid-clock-skew-policy', 'critical'],
  ['invalid-max-auth-age-policy', 'critical'],
  ['SESSION_REVOKED', 'warning'],
  ['session-revoked', 'warning'],
  ['auth-stale', 'warning'],
  ['uid-invalid', 'warning'],
  ['iat-missing-or-invalid', 'warning'],
  ['auth-time-missing-or-invalid', 'warning'],
  ['iat-in-future', 'warning'],
  ['auth-time-in-future', 'warning'],
  ['auth-time-after-issue', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('session revocation service codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildSessionRevocationFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'session_revocation_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `session-revocation:session-revocation:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks warning', () => {
    const alert = buildSessionRevocationFailureAlert({
      operation: 'session-check',
      reasonCodes: [
        'auth-stale',
        'auth-stale',
        'session-revoked',
        'revocation-record-invalid',
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      'auth-stale': 2,
      'session-revoked': 1,
      'revocation-record-invalid': 1,
    });
    assert.equal(
      (alert.context as { totalRejections: number }).totalRejections, 4);
    assert.equal(
      alert.dedupeKey,
      'session-revocation:session-check:revocation-record-invalid');
  });

  it('unknown/hostile strings bucket as UNCLASSIFIED, never leak', () => {
    const hostile = [
      SECRET,
      HASH_LIKE,
      'syn-uid-secret',
      'session-revoked:syn-uid-secret',
      'session_revoked',
      ' SESSION_REVOKED ',
      '1767225600',
      '',
    ];
    const alert = buildSessionRevocationFailureAlert({ reasonCodes: hostile });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: hostile.length });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-token', 'person@example.com',
      'example.com', HASH_LIKE, 'syn-uid-secret', '1767225600']) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
  });

  it('non-string runtime values and empty input fail closed', () => {
    const alert = buildSessionRevocationFailureAlert({
      reasonCodes: [null, undefined, 42, {}, ['session-revoked']] as never,
    });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 5 });
    assert.ok(!JSON.stringify(alert).includes('session-revoked'));
    const empty = buildSessionRevocationFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
    assert.equal(empty.severity, 'warning');
  });

  it('thrown unavailable error contributes only its allowlisted code', () => {
    const err = new SessionRevocationUnavailableError(
      `backend detail ${SECRET} ${HASH_LIKE}`);
    const alert = buildSessionRevocationFailureAlert({ reasonCodes: [], error: err });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), { SESSION_REVOCATION_UNAVAILABLE: 1 });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secret-token', 'person@example.com', HASH_LIKE]) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
    const forged = Object.assign(new Error(SECRET), { code: 'syn-uid-secret' });
    const forgedAlert = buildSessionRevocationFailureAlert(
      { reasonCodes: [], error: forged });
    assert.deepEqual(reasonCounts(forgedAlert), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forgedAlert).includes('syn-uid-secret'));
    assert.ok(!JSON.stringify(forgedAlert).includes('person@example.com'));
  });

  it('thrown revoked error contributes its allowlisted reasons, not the wrapper code', () => {
    const err = new SessionRevokedError(['session-revoked', 'auth-stale', SECRET]);
    const alert = buildSessionRevocationFailureAlert({ reasonCodes: [], error: err });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), {
      'session-revoked': 1,
      'auth-stale': 1,
      UNCLASSIFIED: 1,
    });
    assert.ok(!JSON.stringify(alert).includes('secret-token'));
    assert.ok(!JSON.stringify(alert).includes('person@example.com'));
  });

  it('dispatches through local sink only, deduped, counts survive redaction', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['revocation-record-invalid'] };
    const first = await alertOnSessionRevocationFailure(input, dispatcher);
    const second = await alertOnSessionRevocationFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'session_revocation_failure');
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
    assert.deepEqual(
      (sink.records[0].context as { reasonCounts: unknown }).reasonCounts,
      { 'revocation-record-invalid': 1 });
  });
});

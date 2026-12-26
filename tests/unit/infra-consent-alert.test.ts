import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnConsentServiceFailure,
  buildConsentServiceFailureAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import { ConsentRetentionUnavailableError } from '../../lib/consent-retention.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// deletion never performed. Gap fixed here: consent service
// (lib/consent-service.server.ts over consent-vocabulary /
// consent-retention) reason/error codes were absent from ops alerting,
// so a consent store that cannot be trusted (503, fail-closed) and an
// ordinary fail-closed mapping block were indistinguishable (or
// invisible) to ops. Each failure code the service can surface must
// classify distinctly, counts only; unknown/hostile runtime strings
// bucket as UNCLASSIFIED and are never echoed. No uid, purpose string,
// eventId or hash may reach an alert. Success/normal-outcome reasons
// (exact_mapping, eligible, legal_hold, ...) are not failures and must
// never be echoed as one.

const SECRET = 'secret person@example.com https://example.com/x?y=1';
const HASH_LIKE = 'a'.repeat(64);

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['CONSENT_RETENTION_STORE_UNAVAILABLE', 'critical'],
  ['broader_mapping_fails_closed', 'warning'],
  ['unmapped_purpose', 'warning'],
  ['unknown_source_purpose', 'warning'],
  ['pending_owner_decision', 'warning'],
  ['narrower_mapping_not_for_eligibility', 'warning'],
  ['mapping_not_usable_for_eligibility', 'warning'],
  ['unknown_category', 'warning'],
  ['invalid_input', 'warning'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('consent service codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildConsentServiceFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'consent_service_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `consent-service:consent-service:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks warning', () => {
    const alert = buildConsentServiceFailureAlert({
      operation: 'consent-record',
      reasonCodes: [
        'pending_owner_decision',
        'pending_owner_decision',
        'CONSENT_RETENTION_STORE_UNAVAILABLE',
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      pending_owner_decision: 2,
      CONSENT_RETENTION_STORE_UNAVAILABLE: 1,
    });
    assert.ok(alert.dedupeKey?.includes('consent_retention_store_unavailable'));
  });

  it('unknown, hostile and non-failure codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [SECRET, HASH_LIKE, 'exact_mapping', 'eligible', 'legal_hold', '']) {
      const alert = buildConsentServiceFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      assert.ok(!json.includes(HASH_LIKE), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildConsentServiceFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('thrown store error code is extracted; message never reaches alert', () => {
    const alert = buildConsentServiceFailureAlert({
      reasonCodes: [],
      error: new ConsentRetentionUnavailableError(`down ${SECRET}`),
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      CONSENT_RETENTION_STORE_UNAVAILABLE: 1,
    });
    assert.ok(!JSON.stringify(alert).includes('example.com'));

    const forged = buildConsentServiceFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['pending_owner_decision'] };
    const first = await alertOnConsentServiceFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    const second = await alertOnConsentServiceFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('no deletion performed'));
  });
});

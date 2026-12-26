import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnUserRightsFailure,
  buildUserRightsFailureAlert,
  classifyUserRightsError,
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import {
  buildUserDataExport,
  createDeletionRequest,
  evaluateConsent,
  resolveUserRightsStore,
  transitionDeletionRequest,
  UserRightsRequestError,
  UserRightsUnavailableError,
  validateConsentRecord,
  type ConsentRecord,
} from '../../lib/user-rights.server';

// Synthetic fixtures only. Alert provider OFF, Gate 0 open, Level A 0,
// USER_RIGHTS_POLICY stays preview/unapproved, live deletion and live
// export delivery stay disabled, deletion never performed by alerting.
// Gap fixed here: user-rights (lib/user-rights.server.ts) failures were
// absent from ops alerting. Its only coded error is
// USER_RIGHTS_STORE_UNAVAILABLE (503, fail-closed); every other failure
// is a UserRightsRequestError whose message may embed a purpose,
// category, action or status, plus consent-evaluation deny reasons.
// Only allowlisted category codes and counts may reach an alert —
// never a uid, purpose/category string, confirmation phrase, evidence
// ref or message. Normal outcomes (granted/missing/withdrawn/
// version_mismatch, deletion lifecycle statuses) are deliberately not
// allowlisted. Unknown/hostile strings bucket as UNCLASSIFIED.

const SECRET = 'secret person@example.com https://example.com/x?y=1';

const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['USER_RIGHTS_STORE_UNAVAILABLE', 'critical'],
  ['export_other_user_record', 'critical'],
  ['consent_record_invalid', 'warning'],
  ['consent_conflicting_records', 'warning'],
  ['consent_future_dated', 'warning'],
  ['consent_malformed', 'warning'],
  ['consent_record_cap_exceeded', 'warning'],
  ['export_record_invalid', 'warning'],
  ['export_cap_exceeded', 'warning'],
  ['unknown_data_category', 'warning'],
  ['deletion_identity_mismatch', 'warning'],
  ['deletion_confirmation_invalid', 'warning'],
  ['deletion_request_invalid', 'warning'],
  ['deletion_transition_invalid', 'warning'],
  ['deletion_request_cap_exceeded', 'warning'],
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

const CONSENT: ConsentRecord = {
  uid: 'synthetic-uid',
  purpose: 'account_service',
  granted: true,
  version: '2026-12-25',
  capturedAt: '2026-12-26T00:00:00.000Z',
  source: 'synthetic',
  locale: 'en',
};

describe('user rights codes in ops alerting', () => {
  it('each service code classifies distinctly', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildUserRightsFailureAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'user_rights_failure', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey,
        `user-rights:user-rights:${code.toLowerCase()}`,
        code,
      );
      dedupeKeys.add(alert.dedupeKey ?? '');
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks UNCLASSIFIED', () => {
    const alert = buildUserRightsFailureAlert({
      operation: 'export-manifest',
      reasonCodes: ['nonsense', 'nonsense', 'USER_RIGHTS_STORE_UNAVAILABLE'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      UNCLASSIFIED: 2,
      USER_RIGHTS_STORE_UNAVAILABLE: 1,
    });
    assert.ok(alert.dedupeKey?.includes('user_rights_store_unavailable'));
  });

  it('unknown, hostile and normal-outcome codes bucket as UNCLASSIFIED, never echoed', () => {
    for (const raw of [
      SECRET,
      'granted',
      'missing',
      'withdrawn',
      'version_mismatch',
      'pending_verification',
      'identity_verified',
      'approved_for_manual_processing',
      'completed_manual',
      'rejected',
      'cancelled_by_user',
      '',
    ]) {
      const alert = buildUserRightsFailureAlert({ reasonCodes: [raw] });
      assert.equal(alert.severity, 'warning', raw);
      assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 1 }, raw);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), raw);
      if (raw) assert.ok(!json.includes(raw), raw);
    }
    const empty = buildUserRightsFailureAlert({ reasonCodes: [] });
    assert.deepEqual(reasonCounts(empty), { UNCLASSIFIED: 1 });
  });

  it('thrown store-unavailable code extracted; message never reaches alert', () => {
    const real = buildUserRightsFailureAlert({
      reasonCodes: [],
      error: thrown(() => resolveUserRightsStore()),
    });
    assert.equal(real.severity, 'critical');
    assert.deepEqual(reasonCounts(real), {
      USER_RIGHTS_STORE_UNAVAILABLE: 1,
    });

    const labelled = buildUserRightsFailureAlert({
      reasonCodes: [],
      error: new UserRightsUnavailableError(`down ${SECRET}`),
    });
    assert.deepEqual(reasonCounts(labelled), {
      USER_RIGHTS_STORE_UNAVAILABLE: 1,
    });
    assert.ok(!JSON.stringify(labelled).includes('example.com'));

    const forged = buildUserRightsFailureAlert({
      reasonCodes: [],
      error: { code: SECRET, message: SECRET },
    });
    assert.deepEqual(reasonCounts(forged), { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(forged).includes('example.com'));
  });

  it('real request errors classify by category, embedded values never echoed', () => {
    const cases: Array<[unknown, string, 'critical' | 'warning']> = [
      [
        thrown(() =>
          validateConsentRecord({
            ...CONSENT,
            purpose: SECRET as ConsentRecord['purpose'],
          }),
        ),
        'consent_record_invalid',
        'warning',
      ],
      [
        thrown(() =>
          buildUserDataExport({
            uid: 'synthetic-uid',
            generatedAt: '2026-12-26T00:00:00.000Z',
            categories: { profile: [{ uid: SECRET }] },
          }),
        ),
        'export_other_user_record',
        'critical',
      ],
      [
        thrown(() =>
          buildUserDataExport({
            uid: 'synthetic-uid',
            generatedAt: '2026-12-26T00:00:00.000Z',
            categories: { security_audit: [] },
          }),
        ),
        'export_record_invalid',
        'warning',
      ],
      [
        thrown(() =>
          buildUserDataExport({
            uid: 'synthetic-uid',
            generatedAt: '2026-12-26T00:00:00.000Z',
            categories: { [SECRET]: [] } as never,
          }),
        ),
        'unknown_data_category',
        'warning',
      ],
      [
        thrown(() =>
          createDeletionRequest({
            uid: 'synthetic-uid',
            authenticatedUid: SECRET,
            confirmation: 'DELETE MY DATA',
            requestedCategories: ['profile'],
            now: '2026-12-26T00:00:00.000Z',
          }),
        ),
        'deletion_identity_mismatch',
        'warning',
      ],
      [
        thrown(() =>
          createDeletionRequest({
            uid: 'synthetic-uid',
            authenticatedUid: 'synthetic-uid',
            confirmation: SECRET,
            requestedCategories: ['profile'],
            now: '2026-12-26T00:00:00.000Z',
          }),
        ),
        'deletion_confirmation_invalid',
        'warning',
      ],
      [
        thrown(() =>
          createDeletionRequest({
            uid: 'synthetic-uid',
            authenticatedUid: 'synthetic-uid',
            confirmation: 'DELETE MY DATA',
            requestedCategories: [],
            now: '2026-12-26T00:00:00.000Z',
          }),
        ),
        'deletion_request_invalid',
        'warning',
      ],
    ];
    for (const [error, code, severity] of cases) {
      assert.equal(classifyUserRightsError(error), code, code);
      const alert = buildUserRightsFailureAlert({ reasonCodes: [], error });
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      const json = JSON.stringify(alert);
      assert.ok(!json.includes('example.com'), code);
      assert.ok(!json.includes('synthetic-uid'), code);
      assert.ok(!json.includes('DELETE MY DATA'), code);
    }
  });

  it('deletion transition and cap errors classify distinctly', () => {
    const request = createDeletionRequest({
      uid: 'synthetic-uid',
      authenticatedUid: 'synthetic-uid',
      confirmation: 'DELETE MY DATA',
      requestedCategories: ['profile'],
      now: '2026-12-26T00:00:00.000Z',
    });
    const invalid = thrown(() =>
      transitionDeletionRequest(request, {
        action: 'mark_completed_manual',
        actor: 'owner',
        now: '2026-12-26T01:00:00.000Z',
        evidenceRef: SECRET,
      }),
    );
    assert.equal(classifyUserRightsError(invalid), 'deletion_transition_invalid');
    const alert = buildUserRightsFailureAlert({ reasonCodes: [], error: invalid });
    assert.ok(!JSON.stringify(alert).includes('example.com'));
    assert.ok(!JSON.stringify(alert).includes(request.id));

    assert.equal(
      classifyUserRightsError(
        new UserRightsRequestError('consent record cap exceeded', 429),
      ),
      'consent_record_cap_exceeded',
    );
    assert.equal(
      classifyUserRightsError(
        new UserRightsRequestError('deletion request cap exceeded', 429),
      ),
      'deletion_request_cap_exceeded',
    );
    assert.equal(
      classifyUserRightsError(
        new UserRightsRequestError('export size cap exceeded'),
      ),
      'export_cap_exceeded',
    );
    assert.equal(
      classifyUserRightsError(new UserRightsRequestError(`mystery ${SECRET}`)),
      'UNCLASSIFIED',
    );
    assert.equal(classifyUserRightsError(null), 'UNCLASSIFIED');
    assert.equal(classifyUserRightsError(SECRET), 'UNCLASSIFIED');
  });

  it('consent integrity deny reasons classify; normal denies do not alert as codes', () => {
    const conflicting = evaluateConsent(
      [CONSENT, { ...CONSENT, granted: false }],
      {
        uid: 'synthetic-uid',
        purpose: 'account_service',
        requiredVersion: '2026-12-25',
        now: '2026-12-26T01:00:00.000Z',
      },
    );
    assert.equal(conflicting.reason, 'conflicting_records');
    const alert = buildUserRightsFailureAlert({
      reasonCodes: [],
      error: conflicting,
    });
    assert.equal(alert.severity, 'warning');
    assert.deepEqual(reasonCounts(alert), { consent_conflicting_records: 1 });
    assert.ok(!JSON.stringify(alert).includes('synthetic-uid'));

    for (const [reason, code] of [
      ['future_dated', 'consent_future_dated'],
      ['malformed', 'consent_malformed'],
    ] as const) {
      assert.deepEqual(
        reasonCounts(
          buildUserRightsFailureAlert({ reasonCodes: [], error: { reason } }),
        ),
        { [code]: 1 },
        reason,
      );
    }
    for (const reason of ['granted', 'missing', 'withdrawn', 'version_mismatch']) {
      const normal = buildUserRightsFailureAlert({
        reasonCodes: [],
        error: { reason },
      });
      assert.deepEqual(reasonCounts(normal), { UNCLASSIFIED: 1 }, reason);
      assert.ok(!JSON.stringify(normal).includes(reason), reason);
    }
  });

  it('dispatch records provider-OFF, dedupes repeats, never throws', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const input = { reasonCodes: ['USER_RIGHTS_STORE_UNAVAILABLE'] };
    const first = await alertOnUserRightsFailure(input, dispatcher);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.provider, 'off');
    assert.equal(first?.record.externalSendingEnabled, false);
    assert.equal(first?.record.signal, 'user_rights_failure');
    const second = await alertOnUserRightsFailure(input, dispatcher);
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.ok(sink.records[0].message.includes('no deletion performed'));
    assert.ok(sink.records[0].message.includes('USER_RIGHTS_POLICY stays preview'));
  });
});

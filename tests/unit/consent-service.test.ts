import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_SERVICE_POLICY,
  createConsentService,
} from '../../lib/consent-service.server';
import {
  InMemoryConsentCasBackend,
  consentLedgerKey,
  type ConsentCasBackend,
} from '../../lib/consent-retention-persistence.server';
import {
  ConsentRetentionRequestError,
  ConsentRetentionUnavailableError,
} from '../../lib/consent-retention.server';
import {
  CONSENT_VOCABULARY_MAPPING,
  type ConsentVocabularyMappingEntry,
} from '../../lib/consent-vocabulary.server';

const T = '2026-12-26T00:00:00.000Z';
const UID = 'user-42-secretish';
const ELIGIBLE = {
  category: 'analytics_events',
  createdAt: '2025-01-01T00:00:00.000Z',
  now: T,
};

function durable(inner = new InMemoryConsentCasBackend()): ConsentCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

/** Owner-approved exact table (test fixture only; default table has none). */
function exactTable(): ConsentVocabularyMappingEntry[] {
  return CONSENT_VOCABULARY_MAPPING.map((e) =>
    e.from === 'user_rights' && e.sourcePurpose === 'account_service'
      ? { ...e, status: 'exact' as const, pendingOwnerDecision: false }
      : e,
  );
}

function assertNoPii(summary: unknown): void {
  const json = JSON.stringify(summary);
  assert.ok(!json.includes(UID), `summary must not contain uid: ${json}`);
  assert.ok(!json.includes('evt-'), `summary must not contain eventId: ${json}`);
  assert.ok(!('uid' in (summary as object)), 'summary must not have uid key');
  assert.ok(!('eventId' in (summary as object)), 'summary must not have eventId key');
}

describe('consent service policy surface', () => {
  it('is preview, owner-unapproved, dry-run, unwired, zero exact mappings', () => {
    assert.equal(CONSENT_SERVICE_POLICY.mode, 'preview');
    assert.equal(CONSENT_SERVICE_POLICY.ownerApproved, false);
    assert.equal(CONSENT_SERVICE_POLICY.deletionEnabled, false);
    assert.equal(CONSENT_SERVICE_POLICY.dryRunOnly, true);
    assert.equal(CONSENT_SERVICE_POLICY.routeWired, false);
    assert.equal(CONSENT_SERVICE_POLICY.liveBackendWired, false);
    assert.equal(CONSENT_SERVICE_POLICY.exactMappingCount, 0);
  });

  it('production without durable backend fails closed; durable accepted', () => {
    assert.throws(
      () => createConsentService({ env: { NODE_ENV: 'production' } }),
      ConsentRetentionUnavailableError,
    );
    assert.throws(
      () =>
        createConsentService({
          backend: new InMemoryConsentCasBackend(),
          env: { NODE_ENV: 'production' },
        }),
      ConsentRetentionUnavailableError,
    );
    const svc = createConsentService({
      backend: durable(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal(svc.kind, 'durable');
    assert.equal(svc.durable, true);
    const dev = createConsentService({
      backend: new InMemoryConsentCasBackend(),
      env: { NODE_ENV: 'development' },
    });
    assert.equal(dev.kind, 'in-memory');
    assert.equal(dev.durable, false);
  });

  it('invalid injected mapping table fails closed at construction', () => {
    assert.throws(
      () =>
        createConsentService({
          backend: new InMemoryConsentCasBackend(),
          mappingTable: [],
        }),
      ConsentRetentionUnavailableError,
    );
  });
});

describe('record / withdraw / status (ledger-native purposes)', () => {
  it('grant then withdraw round-trips through CAS store, summaries carry no PII', async () => {
    const backend = new InMemoryConsentCasBackend();
    const svc = createConsentService({ backend });
    const granted = await svc.recordConsent({
      uid: UID,
      purpose: 'analytics',
      eventId: 'evt-1',
      occurredAt: T,
      noticeVersion: '2026-12-25',
    });
    assert.equal(granted.outcome, 'recorded');
    assert.equal(granted.action, 'grant');
    assert.equal(granted.purpose, 'analytics');
    assert.equal(granted.status, 'granted');
    assert.equal(granted.allowed, true);
    assert.equal(granted.seq, 0);
    assert.equal(granted.eventCount, 1);
    assert.equal(granted.deletionPerformed, false);
    assertNoPii(granted);

    const status = await svc.getConsentStatus({ uid: UID, purpose: 'analytics' });
    assert.equal(status.status, 'granted');
    assert.equal(status.allowed, true);
    assert.equal(status.purposeEventCount, 1);
    assert.equal(status.eventCount, 1);
    assertNoPii(status);

    const withdrawn = await svc.withdrawConsent({
      uid: UID,
      purpose: 'analytics',
      eventId: 'evt-2',
      occurredAt: T,
    });
    assert.equal(withdrawn.outcome, 'recorded');
    assert.equal(withdrawn.status, 'withdrawn');
    assert.equal(withdrawn.allowed, false);
    assert.equal(withdrawn.seq, 1);
    assert.equal(withdrawn.eventCount, 2);
    assertNoPii(withdrawn);

    // A fresh service over the same backend sees the persisted state.
    const restarted = createConsentService({ backend });
    const after = await restarted.getConsentStatus({ uid: UID, purpose: 'analytics' });
    assert.equal(after.status, 'withdrawn');
    assert.equal(after.allowed, false);
    assert.equal(after.purposeEventCount, 2);
  });

  it('missing consent denies; other uid does not leak into status counts', async () => {
    const svc = createConsentService({ backend: new InMemoryConsentCasBackend() });
    await svc.recordConsent({ uid: 'someone-else', purpose: 'account', occurredAt: T });
    const status = await svc.getConsentStatus({ uid: UID, purpose: 'account' });
    assert.equal(status.status, 'missing');
    assert.equal(status.allowed, false);
    assert.equal(status.purposeEventCount, 0);
    assert.equal(status.eventCount, 1);
    assertNoPii(status);
  });
});

describe('vocabulary gate (fail-closed, zero exact mappings by default)', () => {
  it('every user_rights purpose is blocked for recording, nothing written', async () => {
    const backend = new InMemoryConsentCasBackend();
    const svc = createConsentService({ backend });
    for (const purpose of [
      'account_service',
      'learning_progress',
      'external_ai_processing',
      'marketing_communications',
    ]) {
      const r = await svc.recordConsent({
        uid: UID,
        vocabulary: 'user_rights',
        purpose,
        occurredAt: T,
      });
      assert.equal(r.outcome, 'blocked', purpose);
      assert.equal(r.allowed, false, purpose);
      assert.equal(r.seq, null, purpose);
      assert.equal(r.eventCount, 0, purpose);
      assert.ok(r.reasons.length > 0, purpose);
      assertNoPii(r);
      const w = await svc.withdrawConsent({
        uid: UID,
        vocabulary: 'user_rights',
        purpose,
        occurredAt: T,
      });
      assert.equal(w.outcome, 'blocked', purpose);
      const s = await svc.getConsentStatus({ uid: UID, vocabulary: 'user_rights', purpose });
      assert.equal(s.status, 'blocked', purpose);
      assert.equal(s.allowed, false, purpose);
    }
    assert.equal(await backend.read(consentLedgerKey()), null);
  });

  it('unknown purpose is blocked and never echoed back', async () => {
    const svc = createConsentService({ backend: new InMemoryConsentCasBackend() });
    const r = await svc.recordConsent({
      uid: UID,
      purpose: 'person@example.com',
      occurredAt: T,
    });
    assert.equal(r.outcome, 'blocked');
    assert.equal(r.purpose, null);
    assert.ok(!JSON.stringify(r).includes('person@example.com'));
    const s = await svc.getConsentStatus({ uid: UID, purpose: 'person@example.com' });
    assert.equal(s.status, 'blocked');
    assert.equal(s.purpose, null);
    assert.ok(!JSON.stringify(s).includes('person@example.com'));
  });

  it('owner-approved exact mapping (injected) enables cross-vocabulary recording', async () => {
    const svc = createConsentService({
      backend: new InMemoryConsentCasBackend(),
      mappingTable: exactTable(),
    });
    const r = await svc.recordConsent({
      uid: UID,
      vocabulary: 'user_rights',
      purpose: 'account_service',
      occurredAt: T,
    });
    assert.equal(r.outcome, 'recorded');
    assert.equal(r.purpose, 'account');
    assert.equal(r.status, 'granted');
    const s = await svc.getConsentStatus({
      uid: UID,
      vocabulary: 'user_rights',
      purpose: 'account_service',
    });
    assert.equal(s.status, 'granted');
    assert.equal(s.allowed, true);
    assert.equal(s.purpose, 'account');
  });
});

describe('retention eligibility (async, dry-run only)', () => {
  it('default table: eligibility blocked in both vocabularies, never deletes', async () => {
    const svc = createConsentService({ backend: new InMemoryConsentCasBackend() });
    await svc.recordConsent({ uid: UID, purpose: 'analytics', occurredAt: T });
    for (const input of [
      { vocabulary: 'ledger' as const, purpose: 'analytics' },
      { vocabulary: 'user_rights' as const, purpose: 'account_service' },
      { vocabulary: 'user_rights' as const, purpose: 'learning_progress' },
    ]) {
      const r = await svc.evaluateRetentionEligibility({ ...input, ...ELIGIBLE });
      assert.equal(r.eligible, false, input.purpose);
      assert.equal(r.dryRun, true);
      assert.equal(r.deletionPerformed, false);
      assert.ok(r.reasons.includes('mapping_not_usable_for_eligibility'), input.purpose);
      assert.equal(r.eventCount, 1);
      assert.equal(r.chainOk, true);
      assertNoPii(r);
    }
  });

  it('unknown purpose eligibility is blocked and not echoed', async () => {
    const svc = createConsentService({ backend: new InMemoryConsentCasBackend() });
    const r = await svc.evaluateRetentionEligibility({
      purpose: 'person@example.com',
      ...ELIGIBLE,
    });
    assert.equal(r.eligible, false);
    assert.equal(r.deletionPerformed, false);
    assert.equal(r.purpose, null);
    assert.ok(!JSON.stringify(r).includes('person@example.com'));
  });

  it('exact injected mapping reaches retention policy; holds still block', async () => {
    const svc = createConsentService({
      backend: new InMemoryConsentCasBackend(),
      mappingTable: exactTable(),
    });
    const ok = await svc.evaluateRetentionEligibility({
      vocabulary: 'user_rights',
      purpose: 'account_service',
      ...ELIGIBLE,
    });
    assert.equal(ok.eligible, true);
    assert.deepEqual(ok.reasons, ['eligible']);
    assert.equal(ok.dryRun, true);
    assert.equal(ok.deletionPerformed, false);

    const held = await svc.evaluateRetentionEligibility({
      vocabulary: 'user_rights',
      purpose: 'account_service',
      category: 'consent_records',
      createdAt: '2010-01-01T00:00:00.000Z',
      now: T,
    });
    assert.equal(held.eligible, false);
    assert.ok(held.reasons.includes('legal_hold'));
    assert.equal(held.deletionPerformed, false);
  });
});

describe('CAS conflict and store failures surface, never swallowed', () => {
  it('persistent CAS conflict rejects unavailable and writes nothing', async () => {
    const inner = new InMemoryConsentCasBackend();
    const alwaysConflict: ConsentCasBackend = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => false,
    };
    const svc = createConsentService({ backend: alwaysConflict, maxAttempts: 2 });
    await assert.rejects(
      svc.recordConsent({ uid: UID, purpose: 'account', occurredAt: T }),
      (e: unknown) => {
        assert.ok(e instanceof ConsentRetentionUnavailableError);
        assert.ok(!e.message.includes(UID));
        return true;
      },
    );
    assert.equal(await inner.read(consentLedgerKey()), null);
  });

  it('concurrent records from two services both land, no fork', async () => {
    const backend = durable();
    const a = createConsentService({ backend });
    const b = createConsentService({ backend });
    const [r1, r2] = await Promise.all([
      a.recordConsent({ uid: UID, purpose: 'account', eventId: 'evt-a', occurredAt: T }),
      b.recordConsent({ uid: UID, purpose: 'marketing', eventId: 'evt-b', occurredAt: T }),
    ]);
    assert.equal(r1.outcome, 'recorded');
    assert.equal(r2.outcome, 'recorded');
    assert.notEqual(r1.seq, r2.seq);
    const s = await a.getConsentStatus({ uid: UID, purpose: 'account' });
    assert.equal(s.eventCount, 2);
  });

  it('corrupt stored record fails closed on status, record and eligibility', async () => {
    const backend = new InMemoryConsentCasBackend();
    backend.seedRawForTests(consentLedgerKey(), { bogus: true });
    const svc = createConsentService({ backend });
    await assert.rejects(
      svc.getConsentStatus({ uid: UID, purpose: 'account' }),
      ConsentRetentionUnavailableError,
    );
    await assert.rejects(
      svc.recordConsent({ uid: UID, purpose: 'account', occurredAt: T }),
      ConsentRetentionUnavailableError,
    );
    await assert.rejects(
      svc.evaluateRetentionEligibility({ purpose: 'account', ...ELIGIBLE }),
      ConsentRetentionUnavailableError,
    );
  });

  it('duplicate eventId and PII-shaped uid surface as request errors', async () => {
    const svc = createConsentService({ backend: new InMemoryConsentCasBackend() });
    await svc.recordConsent({ uid: UID, purpose: 'account', eventId: 'evt-1', occurredAt: T });
    await assert.rejects(
      svc.recordConsent({ uid: UID, purpose: 'account', eventId: 'evt-1', occurredAt: T }),
      ConsentRetentionRequestError,
    );
    await assert.rejects(
      svc.recordConsent({ uid: 'person@example.com', purpose: 'account', occurredAt: T }),
      (e: unknown) => {
        assert.ok(e instanceof ConsentRetentionRequestError);
        assert.ok(!e.message.includes('person@example.com'));
        return true;
      },
    );
  });
});

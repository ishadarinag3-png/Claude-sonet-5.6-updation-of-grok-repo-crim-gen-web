import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_LEDGER_GENESIS_HASH,
  CONSENT_RETENTION_POLICY,
  ConsentRetentionRequestError,
  ConsentRetentionUnavailableError,
  LEDGER_CONSENT_PURPOSES,
  RETENTION_POLICIES,
  canProcess,
  createInMemoryConsentRetentionLedger,
  currentConsent,
  evaluateDeletionEligibility,
  isLedgerConsentPurpose,
  resolveConsentRetentionLedger,
  verifyConsentChain,
  type ConsentLedgerEvent,
} from '../../lib/consent-retention.server';

// Synthetic uids only; no PII in fixtures.
const UID = 'uid-synthetic-001';
const OTHER_UID = 'uid-synthetic-002';
const T0 = '2026-12-25T10:00:00.000Z';
const T1 = '2026-12-25T11:00:00.000Z';
const T2 = '2026-12-25T12:00:00.000Z';

function ledgerWith(events: Array<Parameters<ReturnType<typeof createInMemoryConsentRetentionLedger>['append']>[0]>) {
  const ledger = createInMemoryConsentRetentionLedger();
  for (const event of events) ledger.append(event);
  return ledger;
}

describe('consent-retention policy surface', () => {
  it('is preview-only, deletion disabled, dry-run only, no durable store', () => {
    assert.equal(CONSENT_RETENTION_POLICY.mode, 'preview');
    assert.equal(CONSENT_RETENTION_POLICY.ownerApproved, false);
    assert.equal(CONSENT_RETENTION_POLICY.deletionEnabled, false);
    assert.equal(CONSENT_RETENTION_POLICY.dryRunOnly, true);
    assert.equal(CONSENT_RETENTION_POLICY.durableStoreWired, false);
  });

  it('allowlists exactly the four ledger purposes', () => {
    assert.deepEqual([...LEDGER_CONSENT_PURPOSES], ['account', 'analytics', 'marketing', 'ai-processing']);
    assert.equal(isLedgerConsentPurpose('account'), true);
    assert.equal(isLedgerConsentPurpose('ai-processing'), true);
    assert.equal(isLedgerConsentPurpose('account_service'), false);
    assert.equal(isLedgerConsentPurpose(''), false);
    assert.equal(isLedgerConsentPurpose(undefined), false);
  });

  it('fails closed without an injected store in every environment', () => {
    assert.throws(
      () => resolveConsentRetentionLedger({ nodeEnv: 'production' }),
      ConsentRetentionUnavailableError,
    );
    assert.throws(
      () => resolveConsentRetentionLedger({ nodeEnv: 'test' }),
      ConsentRetentionUnavailableError,
    );
    const injected = createInMemoryConsentRetentionLedger();
    const ledger = resolveConsentRetentionLedger({ nodeEnv: 'test', store: injected });
    assert.equal(ledger, injected);
    assert.equal(ledger.kind, 'in-memory');
    assert.equal(ledger.durable, false);
  });
});

describe('append-only consent ledger', () => {
  it('appends grant/withdraw events hash-chained from genesis', () => {
    const ledger = ledgerWith([
      { eventId: 'evt-1', uid: UID, purpose: 'analytics', action: 'grant', occurredAt: T0, noticeVersion: '2026-12-25' },
      { eventId: 'evt-2', uid: UID, purpose: 'analytics', action: 'withdraw', occurredAt: T1 },
    ]);
    const events = ledger.list();
    assert.equal(events.length, 2);
    assert.equal(events[0].seq, 0);
    assert.equal(events[0].prevHash, CONSENT_LEDGER_GENESIS_HASH);
    assert.equal(events[1].seq, 1);
    assert.equal(events[1].prevHash, events[0].eventHash);
    assert.match(events[0].eventHash, /^[a-f0-9]{64}$/);
    assert.equal(ledger.verifyChain().ok, true);
    assert.equal(verifyConsentChain(events).ok, true);
    assert.equal(verifyConsentChain([]).ok, true);
    assert.equal(verifyConsentChain([]).headHash, CONSENT_LEDGER_GENESIS_HASH);
  });

  it('rejects unknown purposes, bad actions, duplicate ids and PII-shaped uids', () => {
    const ledger = createInMemoryConsentRetentionLedger();
    assert.throws(
      () => ledger.append({ uid: UID, purpose: 'profiling', action: 'grant', occurredAt: T0 }),
      ConsentRetentionRequestError,
    );
    assert.throws(
      () => ledger.append({ uid: UID, purpose: 'account', action: 'maybe' as never, occurredAt: T0 }),
      ConsentRetentionRequestError,
    );
    assert.throws(
      () => ledger.append({ uid: 'person@example.com', purpose: 'account', action: 'grant', occurredAt: T0 }),
      ConsentRetentionRequestError,
    );
    assert.throws(
      () => ledger.append({ uid: UID, purpose: 'account', action: 'grant', occurredAt: 'not-a-date' }),
      ConsentRetentionRequestError,
    );
    ledger.append({ eventId: 'evt-dup', uid: UID, purpose: 'account', action: 'grant', occurredAt: T0 });
    assert.throws(
      () => ledger.append({ eventId: 'evt-dup', uid: UID, purpose: 'account', action: 'withdraw', occurredAt: T1 }),
      ConsentRetentionRequestError,
    );
    // Failed appends leave the ledger unchanged.
    assert.equal(ledger.list().length, 1);
  });

  it('returned events are copies; mutating them does not rewrite history', () => {
    const ledger = ledgerWith([
      { eventId: 'evt-1', uid: UID, purpose: 'marketing', action: 'grant', occurredAt: T0 },
    ]);
    const copy = ledger.list()[0] as ConsentLedgerEvent;
    copy.action = 'withdraw';
    assert.equal(ledger.list()[0].action, 'grant');
    assert.equal(ledger.verifyChain().ok, true);
  });
});

describe('current consent resolution (latest event wins)', () => {
  it('missing consent denies processing', () => {
    assert.equal(canProcess([], UID, 'analytics'), false);
    const result = currentConsent([], UID, 'analytics');
    assert.equal(result.status, 'missing');
    assert.equal(result.allowed, false);
    assert.equal(result.event, null);
  });

  it('grant allows, withdrawal blocks, re-grant allows again', () => {
    const ledger = ledgerWith([
      { eventId: 'e1', uid: UID, purpose: 'ai-processing', action: 'grant', occurredAt: T0 },
    ]);
    assert.equal(ledger.canProcess(UID, 'ai-processing'), true);
    ledger.append({ eventId: 'e2', uid: UID, purpose: 'ai-processing', action: 'withdraw', occurredAt: T1 });
    assert.equal(ledger.canProcess(UID, 'ai-processing'), false);
    assert.equal(ledger.currentConsent(UID, 'ai-processing').status, 'withdrawn');
    ledger.append({ eventId: 'e3', uid: UID, purpose: 'ai-processing', action: 'grant', occurredAt: T2 });
    assert.equal(ledger.canProcess(UID, 'ai-processing'), true);
    assert.equal(ledger.currentConsent(UID, 'ai-processing').status, 'granted');
  });

  it('consent is per uid and per purpose; unknown purpose fails closed', () => {
    const ledger = ledgerWith([
      { eventId: 'e1', uid: UID, purpose: 'analytics', action: 'grant', occurredAt: T0 },
    ]);
    assert.equal(ledger.canProcess(OTHER_UID, 'analytics'), false);
    assert.equal(ledger.canProcess(UID, 'marketing'), false);
    assert.equal(ledger.canProcess(UID, 'profiling'), false);
    assert.equal(currentConsent(ledger.list(), UID, 'profiling').status, 'unknown_purpose');
    assert.equal(canProcess(ledger.list(), UID, 'analytics'), true);
  });
});

describe('hash-chain tamper detection', () => {
  const base = () =>
    ledgerWith([
      { eventId: 'e1', uid: UID, purpose: 'account', action: 'grant', occurredAt: T0 },
      { eventId: 'e2', uid: UID, purpose: 'account', action: 'withdraw', occurredAt: T1 },
      { eventId: 'e3', uid: UID, purpose: 'marketing', action: 'grant', occurredAt: T2 },
    ]).list();

  it('detects an edited event', () => {
    const events = base().map((e) => ({ ...e }));
    events[1].action = 'grant';
    const result = verifyConsentChain(events);
    assert.equal(result.ok, false);
    assert.ok(result.failures.length > 0);
  });

  it('detects reordering and a broken prevHash link', () => {
    const events = base().map((e) => ({ ...e }));
    const reordered = [events[0], events[2], events[1]];
    assert.equal(verifyConsentChain(reordered).ok, false);
    const broken = base().map((e) => ({ ...e }));
    broken[2].prevHash = CONSENT_LEDGER_GENESIS_HASH;
    assert.equal(verifyConsentChain(broken).ok, false);
  });
});

describe('retention policy table', () => {
  it('has positive retentionDays and a legalHold flag per category', () => {
    assert.ok(RETENTION_POLICIES.length >= 5);
    const seen = new Set<string>();
    for (const policy of RETENTION_POLICIES) {
      assert.ok(!seen.has(policy.category), `duplicate category ${policy.category}`);
      seen.add(policy.category);
      assert.ok(Number.isInteger(policy.retentionDays) && policy.retentionDays > 0);
      assert.equal(typeof policy.legalHold, 'boolean');
    }
  });
});

describe('deletion eligibility (dry-run only, never deletes)', () => {
  const createdAt = '2025-01-01T00:00:00.000Z';
  const analytics = RETENTION_POLICIES.find((p) => p.category === 'analytics_events');
  assert.ok(analytics);
  const expiryMs = Date.parse(createdAt) + analytics.retentionDays * 86_400_000;

  it('eligible only after retention expiry, with deletionPerformed false', () => {
    const before = evaluateDeletionEligibility({
      category: 'analytics_events',
      createdAt,
      now: new Date(expiryMs - 86_400_000).toISOString(),
    });
    assert.equal(before.eligible, false);
    assert.deepEqual(before.reasons, ['retention_not_expired']);
    assert.equal(before.deletionPerformed, false);
    assert.equal(before.dryRun, true);

    const atExpiry = evaluateDeletionEligibility({
      category: 'analytics_events',
      createdAt,
      now: new Date(expiryMs).toISOString(),
    });
    assert.equal(atExpiry.eligible, true);
    assert.deepEqual(atExpiry.reasons, ['eligible']);
    assert.equal(atExpiry.deletionPerformed, false);
    assert.equal(atExpiry.dryRun, true);
    assert.equal(atExpiry.expiresAt, new Date(expiryMs).toISOString());
  });

  it('legal hold, active subscription and legal obligation each block, all reported', () => {
    const now = new Date(expiryMs + 86_400_000).toISOString();
    const held = evaluateDeletionEligibility({ category: 'analytics_events', createdAt, now, legalHold: true });
    assert.equal(held.eligible, false);
    assert.deepEqual(held.reasons, ['legal_hold']);

    const all = evaluateDeletionEligibility({
      category: 'analytics_events',
      createdAt,
      now,
      legalHold: true,
      hasActiveSubscription: true,
      hasLegalObligation: true,
    });
    assert.equal(all.eligible, false);
    assert.deepEqual(all.reasons, ['legal_hold', 'active_subscription', 'legal_obligation']);
    assert.equal(all.deletionPerformed, false);
  });

  it('policy-level legal hold cannot be cleared by a caller flag', () => {
    const heldPolicy = RETENTION_POLICIES.find((p) => p.legalHold);
    assert.ok(heldPolicy, 'expected at least one policy-level legal hold category');
    const result = evaluateDeletionEligibility({
      category: heldPolicy.category,
      createdAt: '2020-01-01T00:00:00.000Z',
      now: '2026-12-25T00:00:00.000Z',
      legalHold: false,
    });
    assert.equal(result.eligible, false);
    assert.ok(result.reasons.includes('legal_hold'));
  });

  it('unknown category and invalid dates fail closed', () => {
    const unknown = evaluateDeletionEligibility({
      category: 'mystery_data',
      createdAt,
      now: '2026-12-25T00:00:00.000Z',
    });
    assert.equal(unknown.eligible, false);
    assert.deepEqual(unknown.reasons, ['unknown_category']);
    assert.equal(unknown.deletionPerformed, false);

    const invalid = evaluateDeletionEligibility({
      category: 'analytics_events',
      createdAt: 'not-a-date',
      now: '2026-12-25T00:00:00.000Z',
    });
    assert.equal(invalid.eligible, false);
    assert.deepEqual(invalid.reasons, ['invalid_input']);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_VOCABULARY_MAPPING,
  CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
  CONSENT_VOCABULARY_MAPPING_VERSION,
  CONSENT_VOCABULARY_POLICY,
  buildMappingAuditRecord,
  computeMappingFingerprint,
  evaluateMappedDeletionEligibility,
  mapConsentPurpose,
  validateConsentVocabularyMapping,
  type ConsentVocabularyMappingEntry,
} from '../../lib/consent-vocabulary.server';
import { LEDGER_CONSENT_PURPOSES } from '../../lib/consent-retention.server';
import { CONSENT_PURPOSES } from '../../lib/user-rights.server';

const AT = '2026-12-25T22:00:00.000Z';
// Long past the 180-day analytics_events retention, no holds.
const ELIGIBLE_INPUT = {
  category: 'analytics_events',
  createdAt: '2025-01-01T00:00:00.000Z',
  now: AT,
};

describe('consent vocabulary mapping policy surface', () => {
  it('is preview, owner-unapproved, deletion disabled, dry-run only', () => {
    assert.equal(CONSENT_VOCABULARY_POLICY.mode, 'preview');
    assert.equal(CONSENT_VOCABULARY_POLICY.ownerApproved, false);
    assert.equal(CONSENT_VOCABULARY_POLICY.deletionEnabled, false);
    assert.equal(CONSENT_VOCABULARY_POLICY.dryRunOnly, true);
    assert.equal(CONSENT_VOCABULARY_POLICY.version, CONSENT_VOCABULARY_MAPPING_VERSION);
  });

  it('the two vocabularies share no identical purpose string (gap is real)', () => {
    for (const p of LEDGER_CONSENT_PURPOSES) {
      assert.ok(!(CONSENT_PURPOSES as readonly string[]).includes(p), p);
    }
    for (const p of CONSENT_PURPOSES) {
      assert.ok(!(LEDGER_CONSENT_PURPOSES as readonly string[]).includes(p), p);
    }
  });

  it('pins version 1 and the table fingerprint together (change needs a bump)', () => {
    assert.equal(CONSENT_VOCABULARY_MAPPING_VERSION, 1);
    assert.match(CONSENT_VOCABULARY_MAPPING_FINGERPRINT, /^[a-f0-9]{64}$/);
    assert.equal(
      computeMappingFingerprint(CONSENT_VOCABULARY_MAPPING_VERSION, CONSENT_VOCABULARY_MAPPING),
      CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
    );
    // Any table change changes the fingerprint, so it cannot slip in
    // under the pinned version+fingerprint pair asserted above.
    const tampered = CONSENT_VOCABULARY_MAPPING.map((e, i) =>
      i === 0 ? { ...e, status: 'exact' as const, pendingOwnerDecision: false } : e,
    );
    assert.notEqual(
      computeMappingFingerprint(CONSENT_VOCABULARY_MAPPING_VERSION, tampered),
      CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
    );
    assert.notEqual(
      computeMappingFingerprint(CONSENT_VOCABULARY_MAPPING_VERSION + 1, CONSENT_VOCABULARY_MAPPING),
      CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
    );
  });
});

describe('mapping table completeness and honesty', () => {
  it('covers every purpose in both directions exactly once and validates', () => {
    const result = validateConsentVocabularyMapping(CONSENT_VOCABULARY_MAPPING);
    assert.deepEqual(result, { ok: true, failures: [] });
    assert.equal(CONSENT_VOCABULARY_MAPPING.length, 8);
    for (const p of LEDGER_CONSENT_PURPOSES) {
      assert.equal(
        CONSENT_VOCABULARY_MAPPING.filter((e) => e.from === 'ledger' && e.sourcePurpose === p).length,
        1,
        p,
      );
    }
    for (const p of CONSENT_PURPOSES) {
      assert.equal(
        CONSENT_VOCABULARY_MAPPING.filter((e) => e.from === 'user_rights' && e.sourcePurpose === p).length,
        1,
        p,
      );
    }
  });

  it('claims no exact equivalence: every entry is pending owner decision', () => {
    for (const entry of CONSENT_VOCABULARY_MAPPING) {
      assert.notEqual(entry.status, 'exact', `${entry.from}:${entry.sourcePurpose}`);
      assert.equal(entry.pendingOwnerDecision, true, `${entry.from}:${entry.sourcePurpose}`);
      assert.ok(entry.rationale.length > 0);
    }
  });

  it('analytics and learning_progress have no counterpart (unmapped, null target)', () => {
    const analytics = CONSENT_VOCABULARY_MAPPING.find(
      (e) => e.from === 'ledger' && e.sourcePurpose === 'analytics',
    );
    assert.equal(analytics?.status, 'unmapped');
    assert.equal(analytics?.targetPurpose, null);
    const learning = CONSENT_VOCABULARY_MAPPING.find(
      (e) => e.from === 'user_rights' && e.sourcePurpose === 'learning_progress',
    );
    assert.equal(learning?.status, 'unmapped');
    assert.equal(learning?.targetPurpose, null);
  });

  it('candidate pairs are narrower ledger->user_rights and broader in reverse', () => {
    const pairs: Array<[string, string]> = [
      ['account', 'account_service'],
      ['marketing', 'marketing_communications'],
      ['ai-processing', 'external_ai_processing'],
    ];
    for (const [ledger, rights] of pairs) {
      const fwd = CONSENT_VOCABULARY_MAPPING.find(
        (e) => e.from === 'ledger' && e.sourcePurpose === ledger,
      );
      assert.equal(fwd?.targetPurpose, rights);
      assert.equal(fwd?.status, 'narrower', ledger);
      const rev = CONSENT_VOCABULARY_MAPPING.find(
        (e) => e.from === 'user_rights' && e.sourcePurpose === rights,
      );
      assert.equal(rev?.targetPurpose, ledger);
      assert.equal(rev?.status, 'broader', rights);
    }
  });

  it('validator rejects incomplete, duplicated, widened and unflagged tables', () => {
    const missing = CONSENT_VOCABULARY_MAPPING.slice(1);
    assert.equal(validateConsentVocabularyMapping(missing).ok, false);
    const duplicated = [...CONSENT_VOCABULARY_MAPPING, CONSENT_VOCABULARY_MAPPING[0]];
    assert.equal(validateConsentVocabularyMapping(duplicated).ok, false);
    const unflagged = CONSENT_VOCABULARY_MAPPING.map((e, i) =>
      i === 0 ? { ...e, pendingOwnerDecision: false } : e,
    );
    assert.equal(validateConsentVocabularyMapping(unflagged).ok, false);
    const badTarget = CONSENT_VOCABULARY_MAPPING.map((e, i) =>
      i === 0 ? { ...e, targetPurpose: 'not_a_purpose' } : e,
    );
    assert.equal(validateConsentVocabularyMapping(badTarget).ok, false);
    const unmappedWithTarget = CONSENT_VOCABULARY_MAPPING.map((e) =>
      e.status === 'unmapped' ? { ...e, targetPurpose: 'account' } : e,
    );
    assert.equal(validateConsentVocabularyMapping(unmappedWithTarget).ok, false);
  });
});

describe('mapConsentPurpose fail-closed behaviour', () => {
  it('broader mappings are never usable, for any use', () => {
    for (const use of ['retention_deletion_eligibility', 'consent_processing'] as const) {
      const d = mapConsentPurpose({ from: 'user_rights', purpose: 'marketing_communications', use });
      assert.equal(d.status, 'broader');
      assert.equal(d.usable, false);
      assert.equal(d.mappedPurpose, 'marketing'); // candidate shown for review only
      assert.ok(d.reasons.includes('broader_mapping_fails_closed'));
      assert.equal(d.deletionPerformed, false);
      assert.equal(d.dryRun, true);
    }
  });

  it('unmapped purposes fail closed with no target', () => {
    const d = mapConsentPurpose({
      from: 'ledger',
      purpose: 'analytics',
      use: 'retention_deletion_eligibility',
    });
    assert.equal(d.status, 'unmapped');
    assert.equal(d.mappedPurpose, null);
    assert.equal(d.usable, false);
    assert.ok(d.reasons.includes('unmapped_purpose'));
    const d2 = mapConsentPurpose({
      from: 'user_rights',
      purpose: 'learning_progress',
      use: 'consent_processing',
    });
    assert.equal(d2.usable, false);
    assert.equal(d2.mappedPurpose, null);
  });

  it('narrower candidates stay unusable while owner decision is pending', () => {
    for (const use of ['retention_deletion_eligibility', 'consent_processing'] as const) {
      const d = mapConsentPurpose({ from: 'ledger', purpose: 'ai-processing', use });
      assert.equal(d.status, 'narrower');
      assert.equal(d.mappedPurpose, 'external_ai_processing');
      assert.equal(d.pendingOwnerDecision, true);
      assert.equal(d.usable, false);
      assert.ok(d.reasons.includes('pending_owner_decision'));
    }
  });

  it('unknown / cross-vocabulary / PII-shaped purposes fail closed, never echoed', () => {
    for (const purpose of ['account_service', 'nonsense', 'someone@example.com', '']) {
      const d = mapConsentPurpose({ from: 'ledger', purpose, use: 'consent_processing' });
      assert.equal(d.status, 'unmapped', purpose);
      assert.equal(d.usable, false);
      assert.equal(d.sourcePurpose, null);
      assert.ok(d.reasons.includes('unknown_source_purpose'));
      assert.ok(!JSON.stringify(d).includes('someone@example.com'));
    }
  });

  it('no default-table mapping is usable for deletion eligibility (none exact)', () => {
    for (const entry of CONSENT_VOCABULARY_MAPPING) {
      const d = mapConsentPurpose({
        from: entry.from,
        purpose: entry.sourcePurpose,
        use: 'retention_deletion_eligibility',
      });
      assert.equal(d.usable, false, `${entry.from}:${entry.sourcePurpose}`);
      assert.equal(d.deletionPerformed, false);
    }
  });
});

describe('exact-mapping logic (injected hypothetical approved table)', () => {
  const approved: ConsentVocabularyMappingEntry[] = CONSENT_VOCABULARY_MAPPING.map((e) =>
    e.from === 'ledger' && e.sourcePurpose === 'marketing'
      ? { ...e, status: 'exact' as const, pendingOwnerDecision: false }
      : e.from === 'ledger' && e.sourcePurpose === 'account'
        ? { ...e, pendingOwnerDecision: false } // narrower, hypothetically approved
        : e,
  );

  it('exact + approved is usable for eligibility and processing', () => {
    for (const use of ['retention_deletion_eligibility', 'consent_processing'] as const) {
      const d = mapConsentPurpose(
        { from: 'ledger', purpose: 'marketing', use },
        { table: approved },
      );
      assert.equal(d.status, 'exact');
      assert.equal(d.usable, true);
      assert.deepEqual(d.reasons, ['exact_mapping']);
      assert.equal(d.deletionPerformed, false);
    }
  });

  it('approved narrower may narrow processing but never drives eligibility', () => {
    const processing = mapConsentPurpose(
      { from: 'ledger', purpose: 'account', use: 'consent_processing' },
      { table: approved },
    );
    assert.equal(processing.usable, true);
    const eligibility = mapConsentPurpose(
      { from: 'ledger', purpose: 'account', use: 'retention_deletion_eligibility' },
      { table: approved },
    );
    assert.equal(eligibility.usable, false);
    assert.ok(eligibility.reasons.includes('narrower_mapping_not_for_eligibility'));
  });
});

describe('evaluateMappedDeletionEligibility (dry-run gate)', () => {
  it('blocks eligibility when the mapping is not exact, even if retention expired', () => {
    const r = evaluateMappedDeletionEligibility({
      from: 'ledger',
      purpose: 'marketing',
      ...ELIGIBLE_INPUT,
    });
    assert.equal(r.eligible, false);
    assert.equal(r.dryRun, true);
    assert.equal(r.deletionPerformed, false);
    assert.ok(r.reasons.includes('mapping_not_usable_for_eligibility'));
    assert.equal(r.mapping.status, 'narrower');
  });

  it('blocks broader and unmapped routes to eligibility', () => {
    for (const [from, purpose] of [
      ['user_rights', 'account_service'],
      ['ledger', 'analytics'],
      ['user_rights', 'learning_progress'],
    ] as const) {
      const r = evaluateMappedDeletionEligibility({ from, purpose, ...ELIGIBLE_INPUT });
      assert.equal(r.eligible, false, purpose);
      assert.equal(r.deletionPerformed, false);
    }
  });

  it('delegates to retention evaluation only through an exact approved mapping', () => {
    const approved: ConsentVocabularyMappingEntry[] = CONSENT_VOCABULARY_MAPPING.map((e) =>
      e.from === 'ledger' && e.sourcePurpose === 'marketing'
        ? { ...e, status: 'exact' as const, pendingOwnerDecision: false }
        : e,
    );
    const r = evaluateMappedDeletionEligibility(
      { from: 'ledger', purpose: 'marketing', ...ELIGIBLE_INPUT },
      { table: approved },
    );
    assert.equal(r.eligible, true);
    assert.deepEqual(r.reasons, ['eligible']);
    assert.equal(r.deletionPerformed, false);
    // Retention not yet expired still blocks through the exact route.
    const early = evaluateMappedDeletionEligibility(
      {
        from: 'ledger',
        purpose: 'marketing',
        category: 'analytics_events',
        createdAt: AT,
        now: AT,
      },
      { table: approved },
    );
    assert.equal(early.eligible, false);
    assert.ok(early.reasons.includes('retention_not_expired'));
    assert.equal(early.deletionPerformed, false);
  });
});

describe('mapping audit record (no personal data)', () => {
  it('records version, fingerprint, decision and reasons; carries no uid/PII', () => {
    const decision = mapConsentPurpose({
      from: 'user_rights',
      purpose: 'external_ai_processing',
      use: 'retention_deletion_eligibility',
    });
    const audit = buildMappingAuditRecord(decision, AT);
    assert.equal(audit.mappingVersion, CONSENT_VOCABULARY_MAPPING_VERSION);
    assert.equal(audit.mappingFingerprint, CONSENT_VOCABULARY_MAPPING_FINGERPRINT);
    assert.equal(audit.from, 'user_rights');
    assert.equal(audit.sourcePurpose, 'external_ai_processing');
    assert.equal(audit.targetPurpose, 'ai-processing');
    assert.equal(audit.status, 'broader');
    assert.equal(audit.pendingOwnerDecision, true);
    assert.equal(audit.usable, false);
    assert.equal(audit.deletionPerformed, false);
    assert.equal(audit.recordedAt, AT);
    const json = JSON.stringify(audit);
    assert.ok(!json.includes('uid'));
    assert.ok(!json.includes('@'));
  });

  it('rejects a malformed audit timestamp', () => {
    const decision = mapConsentPurpose({
      from: 'ledger',
      purpose: 'account',
      use: 'consent_processing',
    });
    assert.throws(() => buildMappingAuditRecord(decision, 'not-a-date'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryPrivacyDispositionStore,
  PrivacyDispositionError,
  PrivacyDispositionRegister,
  createQuarantinedDisposition,
  dispositionEligibility,
  isIngestionEligible,
  summarizePrivacyDispositions,
  transitionPrivacyDisposition,
  validatePrivacyDisposition,
  type PrivacyDispositionEntry,
  type PrivacyDispositionTransition,
} from '../../lib/privacy-disposition.server';

const T0 = '2026-12-26T00:00:00.000Z';
const T1 = '2026-12-26T01:00:00.000Z';
const T2 = '2026-12-26T02:00:00.000Z';
const T3 = '2026-12-26T03:00:00.000Z';

function quarantined(id = 'holdout-001'): PrivacyDispositionEntry {
  return createQuarantinedDisposition({
    itemId: id,
    reviewerId: 'rev-intake',
    reviewerRole: 'privacy-reviewer',
    reasonCode: 'privacy-holdout-flagged',
    at: T0,
  });
}

function underReview(id = 'holdout-001'): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(quarantined(id), {
    action: 'begin-review',
    reviewerId: 'rev-one',
    reviewerRole: 'privacy-reviewer',
    reasonCode: 'review-started',
    at: T1,
  });
}

function approved(id = 'holdout-001'): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(underReview(id), {
    action: 'approve-clearance',
    reviewerId: 'rev-senior-a',
    reviewerRole: 'senior-privacy-reviewer',
    reasonCode: 'no-personal-data-found',
    at: T2,
  });
}

function cleared(id = 'holdout-001'): PrivacyDispositionEntry {
  return transitionPrivacyDisposition(approved(id), {
    action: 'clear-for-level-b',
    reviewerId: 'rev-dpo-b',
    reviewerRole: 'data-protection-officer',
    reasonCode: 'redaction-verified',
    at: T3,
  });
}

function expectCode(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof PrivacyDispositionError, String(err));
    assert.equal((err as PrivacyDispositionError).code, code);
    return true;
  });
}

describe('privacy hold-out disposition register (opaque IDs, counts only)', () => {
  it('happy path: quarantined -> under-review -> four-eyes cleared-for-level-b, never Level A', () => {
    const q = quarantined();
    assert.equal(q.state, 'quarantined');
    assert.equal(q.version, 1);
    assert.equal(isIngestionEligible(q), false);

    const c = cleared();
    assert.equal(c.state, 'cleared-for-level-b');
    assert.equal(c.version, 4);
    assert.deepEqual(c.clearanceApprovals, ['rev-senior-a']);
    assert.equal(isIngestionEligible(c), true);
    assert.deepEqual(dispositionEligibility(c), {
      eligible: true,
      maxLevel: 'B',
      levelA: false,
      officialVerified: false,
      gate0: 'open',
    });
    // History carries reviewer/role/reason-code only — no content, no free text.
    assert.deepEqual(
      c.history.map((h) => [h.seq, h.from, h.to, h.reviewerId, h.reasonCode]),
      [
        [1, null, 'quarantined', 'rev-intake', 'privacy-holdout-flagged'],
        [2, 'quarantined', 'under-review', 'rev-one', 'review-started'],
        [3, 'under-review', 'under-review', 'rev-senior-a', 'no-personal-data-found'],
        [4, 'under-review', 'cleared-for-level-b', 'rev-dpo-b', 'redaction-verified'],
      ],
    );
    assert.equal(validatePrivacyDisposition(JSON.parse(JSON.stringify(c))).state, 'cleared-for-level-b');
  });

  it('eligibility fails closed for unknown, quarantined, under-review, excluded and escalated', () => {
    assert.equal(isIngestionEligible(undefined), false);
    assert.equal(isIngestionEligible(null), false);
    assert.deepEqual(dispositionEligibility(undefined), {
      eligible: false, maxLevel: null, levelA: false, officialVerified: false, gate0: 'open',
    });
    assert.equal(isIngestionEligible(quarantined()), false);
    assert.equal(isIngestionEligible(underReview()), false);
    assert.equal(isIngestionEligible(approved()), false);

    const excluded = transitionPrivacyDisposition(underReview(), {
      action: 'permanently-exclude', reviewerId: 'rev-counsel', reviewerRole: 'counsel',
      reasonCode: 'sensitive-data-present', at: T2,
    });
    assert.equal(excluded.state, 'permanently-excluded');
    assert.equal(isIngestionEligible(excluded), false);

    const escalated = transitionPrivacyDisposition(quarantined('holdout-002'), {
      action: 'escalate-to-counsel', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'legal-uncertainty', at: T1,
    });
    assert.equal(escalated.state, 'escalated-to-counsel');
    assert.equal(isIngestionEligible(escalated), false);
  });

  it('excluded, escalated and cleared are terminal for every further action', () => {
    const excluded = transitionPrivacyDisposition(underReview(), {
      action: 'permanently-exclude', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
      reasonCode: 'personal-data-present', at: T2,
    });
    const escalated = transitionPrivacyDisposition(underReview('holdout-002'), {
      action: 'escalate-to-counsel', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'counsel-advice-required', at: T2,
    });
    const actions: PrivacyDispositionTransition['action'][] = [
      'begin-review', 'approve-clearance', 'clear-for-level-b', 'permanently-exclude', 'escalate-to-counsel',
    ];
    for (const terminal of [excluded, escalated, cleared('holdout-003')]) {
      for (const action of actions) {
        expectCode(
          () => transitionPrivacyDisposition(terminal, {
            action, reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
            reasonCode: 'review-started', at: T3,
          }),
          'TERMINAL_STATE',
        );
      }
    }
  });

  it('four-eyes: clearance needs a prior distinct senior approval; same reviewer cannot do both', () => {
    // No approval at all.
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'clear-for-level-b', reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
        reasonCode: 'no-personal-data-found', at: T2,
      }),
      'FOUR_EYES_REQUIRED',
    );
    // Approver tries to clear their own approval.
    expectCode(
      () => transitionPrivacyDisposition(approved(), {
        action: 'clear-for-level-b', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'no-personal-data-found', at: T3,
      }),
      'FOUR_EYES_REQUIRED',
    );
    // Same reviewer approving twice.
    expectCode(
      () => transitionPrivacyDisposition(approved(), {
        action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'public-record-confirmed', at: T3,
      }),
      'DUPLICATE_APPROVAL',
    );
    // A second distinct approval is allowed, then either approver still cannot clear alone
    // if they are the only other party? No: clearer must differ from every approver.
    const twice = transitionPrivacyDisposition(approved(), {
      action: 'approve-clearance', reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
      reasonCode: 'public-record-confirmed', at: T3,
    });
    assert.deepEqual(twice.clearanceApprovals, ['rev-senior-a', 'rev-dpo-b']);
    expectCode(
      () => transitionPrivacyDisposition(twice, {
        action: 'clear-for-level-b', reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
        reasonCode: 'public-record-confirmed', at: T3,
      }),
      'FOUR_EYES_REQUIRED',
    );
    const done = transitionPrivacyDisposition(twice, {
      action: 'clear-for-level-b', reviewerId: 'rev-senior-c', reviewerRole: 'senior-privacy-reviewer',
      reasonCode: 'public-record-confirmed', at: T3,
    });
    assert.equal(done.state, 'cleared-for-level-b');
  });

  it('role matrix and reason vocabulary are enforced; no free-text reasons', () => {
    // Junior reviewer cannot approve/clear/exclude.
    for (const action of ['approve-clearance', 'clear-for-level-b', 'permanently-exclude'] as const) {
      expectCode(
        () => transitionPrivacyDisposition(underReview(), {
          action, reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
          reasonCode: 'no-personal-data-found', at: T2,
        }),
        'ROLE_NOT_PERMITTED',
      );
    }
    // Counsel cannot begin review or clear, but can exclude/escalate.
    expectCode(
      () => transitionPrivacyDisposition(quarantined(), {
        action: 'begin-review', reviewerId: 'rev-counsel', reviewerRole: 'counsel',
        reasonCode: 'review-started', at: T1,
      }),
      'ROLE_NOT_PERMITTED',
    );
    // Reason must belong to the action's fixed vocabulary.
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'permanently-exclude', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'no-personal-data-found', at: T2,
      }),
      'REASON_NOT_PERMITTED',
    );
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        // @ts-expect-error free-text reason is not in the vocabulary
        reasonCode: 'looks fine to me, trust me', at: T2,
      }),
      'REASON_NOT_PERMITTED',
    );
    // Unknown role / action fail closed.
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'approve-clearance', reviewerId: 'rev-x',
        // @ts-expect-error unknown role
        reviewerRole: 'admin', reasonCode: 'no-personal-data-found', at: T2,
      }),
      'ROLE_NOT_PERMITTED',
    );
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        // @ts-expect-error unknown action
        action: 'delete', reviewerId: 'rev-x', reviewerRole: 'data-protection-officer',
        reasonCode: 'review-started', at: T2,
      }),
      'UNKNOWN_ACTION',
    );
  });

  it('illegal state jumps are rejected (no skipping review)', () => {
    expectCode(
      () => transitionPrivacyDisposition(quarantined(), {
        action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'no-personal-data-found', at: T1,
      }),
      'ILLEGAL_TRANSITION',
    );
    expectCode(
      () => transitionPrivacyDisposition(quarantined(), {
        action: 'clear-for-level-b', reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
        reasonCode: 'no-personal-data-found', at: T1,
      }),
      'ILLEGAL_TRANSITION',
    );
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'begin-review', reviewerId: 'rev-two', reviewerRole: 'privacy-reviewer',
        reasonCode: 'review-started', at: T2,
      }),
      'ILLEGAL_TRANSITION',
    );
  });

  it('opaque IDs only: personal-data-shaped ids, unknown fields and bad timestamps rejected', () => {
    for (const bad of ['', '  ', 'person@example.com', 'John Smith', 'a/b', '-leading', 'x'.repeat(129)]) {
      expectCode(
        () => createQuarantinedDisposition({
          itemId: bad, reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
          reasonCode: 'privacy-holdout-flagged', at: T0,
        }),
        'INVALID_ITEM_ID',
      );
    }
    expectCode(
      () => createQuarantinedDisposition({
        itemId: 'holdout-001', reviewerId: 'someone@example.com', reviewerRole: 'privacy-reviewer',
        reasonCode: 'privacy-holdout-flagged', at: T0,
      }),
      'INVALID_REVIEWER_ID',
    );
    expectCode(
      () => createQuarantinedDisposition({
        itemId: 'holdout-001', reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
        reasonCode: 'privacy-holdout-flagged', at: T0,
        // @ts-expect-error content must never enter the register
        text: 'judgment body',
      }),
      'UNKNOWN_FIELD',
    );
    expectCode(
      () => transitionPrivacyDisposition(quarantined(), {
        action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
        reasonCode: 'review-started', at: 'not-a-date',
      }),
      'INVALID_TIMESTAMP',
    );
    // Timestamps may not go backwards.
    expectCode(
      () => transitionPrivacyDisposition(underReview(), {
        action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'no-personal-data-found', at: T0,
      }),
      'INVALID_TIMESTAMP',
    );
  });

  it('transitions are pure: input entry is not mutated', () => {
    const before = underReview();
    const snapshot = JSON.stringify(before);
    transitionPrivacyDisposition(before, {
      action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
      reasonCode: 'no-personal-data-found', at: T2,
    });
    assert.equal(JSON.stringify(before), snapshot);
  });

  it('summary is counts-only with Gate 0 open and Level A / official-verified pinned at 0', () => {
    const excluded = transitionPrivacyDisposition(underReview('holdout-004'), {
      action: 'permanently-exclude', reviewerId: 'rev-counsel', reviewerRole: 'counsel',
      reasonCode: 'minor-data-present', at: T2,
    });
    const escalated = transitionPrivacyDisposition(quarantined('holdout-005'), {
      action: 'escalate-to-counsel', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'conflicting-reviewer-views', at: T1,
    });
    const summary = summarizePrivacyDispositions([
      quarantined('holdout-006'), underReview('holdout-007'), cleared('holdout-008'), excluded, escalated,
    ]);
    assert.deepEqual(summary, {
      total: 5,
      quarantined: 1,
      underReview: 1,
      clearedForLevelB: 1,
      permanentlyExcluded: 1,
      escalatedToCounsel: 1,
      eligible: 1,
      ineligible: 4,
      gate0: 'open',
      levelA: 0,
      officialVerified: 0,
    });
    // No ids leak into the summary.
    assert.equal(JSON.stringify(summary).includes('holdout'), false);
    assert.deepEqual(summarizePrivacyDispositions([]), {
      total: 0, quarantined: 0, underReview: 0, clearedForLevelB: 0,
      permanentlyExcluded: 0, escalatedToCounsel: 0, eligible: 0, ineligible: 0,
      gate0: 'open', levelA: 0, officialVerified: 0,
    });
    expectCode(
      () => summarizePrivacyDispositions([quarantined('holdout-009'), quarantined('holdout-009')]),
      'DUPLICATE_ITEM_ID',
    );
  });

  it('stored-record validation fails closed on tampered or malformed entries', () => {
    const good = cleared();
    const tampered = [
      null, 'x', {}, { ...good, state: 'cleared-for-level-a' }, { ...good, level: 'A' },
      { ...good, version: 99 }, { ...good, clearanceApprovals: [] },
      { ...good, clearanceApprovals: ['rev-dpo-b'] }, // clearer == sole approver
      { ...good, history: [] }, { ...good, itemId: 'person@example.com' },
    ];
    for (const bad of tampered) {
      expectCode(() => validatePrivacyDisposition(bad), 'MALFORMED_ENTRY');
    }
    // A forged cleared entry with no four-eyes history is not eligible via validation path.
    expectCode(
      () => validatePrivacyDisposition({ ...quarantined(), state: 'cleared-for-level-b' }),
      'MALFORMED_ENTRY',
    );
  });

  it('register over injected CAS store: quarantine, transition, conflict and fail-closed reads', async () => {
    const store = new InMemoryPrivacyDispositionStore();
    const register = new PrivacyDispositionRegister(store);

    assert.equal(await register.get('holdout-404'), null);
    assert.equal(await register.isEligible('holdout-404'), false);

    const q = await register.quarantine({
      itemId: 'holdout-010', reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
      reasonCode: 'sensitive-data-suspected', at: T0,
    });
    assert.equal(q.state, 'quarantined');

    // Re-quarantining the same id conflicts instead of overwriting.
    await assert.rejects(
      register.quarantine({
        itemId: 'holdout-010', reviewerId: 'rev-intake', reviewerRole: 'privacy-reviewer',
        reasonCode: 'privacy-holdout-flagged', at: T1,
      }),
      (err: unknown) => err instanceof PrivacyDispositionError && err.code === 'VERSION_CONFLICT',
    );

    const u = await register.transition('holdout-010', {
      action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'review-started', at: T1,
    });
    assert.equal(u.version, 2);
    assert.equal(await register.isEligible('holdout-010'), false);

    // Stale expectedVersion conflicts; correct one succeeds.
    await assert.rejects(
      register.transition('holdout-010', {
        action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
        reasonCode: 'no-personal-data-found', at: T2, expectedVersion: 1,
      }),
      (err: unknown) => err instanceof PrivacyDispositionError && err.code === 'VERSION_CONFLICT',
    );
    await register.transition('holdout-010', {
      action: 'approve-clearance', reviewerId: 'rev-senior-a', reviewerRole: 'senior-privacy-reviewer',
      reasonCode: 'no-personal-data-found', at: T2, expectedVersion: 2,
    });
    const c = await register.transition('holdout-010', {
      action: 'clear-for-level-b', reviewerId: 'rev-dpo-b', reviewerRole: 'data-protection-officer',
      reasonCode: 'no-personal-data-found', at: T3,
    });
    assert.equal(c.state, 'cleared-for-level-b');
    assert.equal(await register.isEligible('holdout-010'), true);

    // Transitioning an unknown item fails closed.
    await assert.rejects(
      register.transition('holdout-404', {
        action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
        reasonCode: 'review-started', at: T1,
      }),
      (err: unknown) => err instanceof PrivacyDispositionError && err.code === 'UNKNOWN_ITEM',
    );

    // Corrupted stored record: eligibility fails closed, reads throw coded error.
    await store.compareAndSwap('holdout-corrupt', null, { state: 'cleared-for-level-b' } as unknown as PrivacyDispositionEntry);
    assert.equal(await register.isEligible('holdout-corrupt'), false);
    await assert.rejects(
      register.get('holdout-corrupt'),
      (err: unknown) => err instanceof PrivacyDispositionError && err.code === 'MALFORMED_ENTRY',
    );

    // No deletion surface exists on the register.
    assert.equal('delete' in register, false);
    assert.equal('remove' in register, false);
  });
});

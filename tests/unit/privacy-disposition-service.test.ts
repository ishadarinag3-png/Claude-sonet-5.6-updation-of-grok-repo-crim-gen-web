import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIVACY_DISPOSITION_SERVICE_POLICY,
  PrivacyDispositionService,
  PrivacyDispositionServiceError,
  createPrivacyDispositionService,
  type PrivacyDispositionServicePersistence,
} from '../../lib/privacy-disposition-service.server';
import {
  CasPrivacyDispositionRegister,
  InMemoryPrivacyDispositionCasBackend,
  PrivacyDispositionPersistenceError,
  privacyDispositionRegisterKey,
  type PrivacyDispositionCasBackend,
} from '../../lib/privacy-disposition-persistence.server';
import type { PrivacyDispositionEntry } from '../../lib/privacy-disposition.server';

const T0 = '2026-12-26T00:00:00.000Z';
const T1 = '2026-12-26T01:00:00.000Z';
const T2 = '2026-12-26T02:00:00.000Z';
const T3 = '2026-12-26T03:00:00.000Z';
const ITEM = 'holdout-secret-001';
const ITEM2 = 'holdout-secret-002';

function service(
  backend: PrivacyDispositionCasBackend = new InMemoryPrivacyDispositionCasBackend(),
  extra: Record<string, unknown> = {},
): PrivacyDispositionService {
  return createPrivacyDispositionService({ backend, maxAttempts: 3, ...extra } as never);
}

function quarantineInput(itemId = ITEM) {
  return {
    itemId,
    reviewerId: 'rev-intake-secret',
    reviewerRole: 'privacy-reviewer' as const,
    reasonCode: 'privacy-holdout-flagged' as const,
    at: T0,
  };
}

function assertNoIds(value: unknown): void {
  const json = JSON.stringify(value);
  for (const secret of [ITEM, ITEM2, 'rev-', 'person@example.com']) {
    assert.ok(!json.includes(secret), `output must not echo ${secret}: ${json}`);
  }
}

async function assertServiceError(
  p: Promise<unknown>,
  code: string,
): Promise<PrivacyDispositionServiceError> {
  try {
    await p;
  } catch (e) {
    assert.ok(
      e instanceof PrivacyDispositionServiceError,
      `expected service error, got ${String(e)}`,
    );
    assert.equal((e as PrivacyDispositionServiceError).code, code);
    assertNoIds((e as Error).message);
    return e as PrivacyDispositionServiceError;
  }
  assert.fail(`expected PrivacyDispositionServiceError ${code}`);
}

describe('privacy disposition service policy + configuration', () => {
  it('policy: interface only, Gate 0 open, Level A 0, no official badge, no deletion', () => {
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.gate0, 'open');
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.levelA, 0);
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.officialVerifiedBadge, false);
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.maxLevel, 'B');
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.deletionEnabled, false);
    assert.equal(PRIVACY_DISPOSITION_SERVICE_POLICY.liveBackendWired, false);
    assert.ok(Object.isFrozen(PRIVACY_DISPOSITION_SERVICE_POLICY));
  });

  it('injection is required; maxAttempts must be injected and bounded', () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    for (const bad of [
      {},
      { maxAttempts: 3 },
      { backend },
      { backend, maxAttempts: 0 },
      { backend, maxAttempts: -1 },
      { backend, maxAttempts: 1.5 },
      { backend, maxAttempts: 1001 },
      { backend, maxAttempts: Number.POSITIVE_INFINITY },
      {
        backend,
        persistence: new CasPrivacyDispositionRegister(backend),
        maxAttempts: 3,
      },
      { persistence: { kind: 'in-memory', durable: false }, maxAttempts: 3 },
      { backend, maxAttempts: 3, requireDurable: true },
      { backend, maxAttempts: 3, bogusOption: true },
    ]) {
      assert.throws(
        () => createPrivacyDispositionService(bad as never),
        PrivacyDispositionServiceError,
        JSON.stringify(Object.keys(bad)),
      );
    }
    const ok = service();
    assert.equal(ok.kind, 'in-memory');
    assert.equal(ok.durable, false);
  });

  it('no delete/remove surface exists', () => {
    const svc = service();
    for (const name of ['delete', 'remove', 'truncate', 'clear', 'destroy', 'purge']) {
      assert.equal((svc as unknown as Record<string, unknown>)[name], undefined, name);
    }
  });
});

describe('quarantine / transition / eligibility (load-modify-save)', () => {
  it('full four-eyes flow to cleared-for-level-b; frozen counts-only outputs, Level B cap', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const svc = service(backend);

    const q = await svc.quarantine(quarantineInput());
    assert.equal(q.outcome, 'quarantined');
    assert.equal(q.state, 'quarantined');
    assert.equal(q.entryVersion, 1);
    assert.equal(q.registerVersion, 1);
    assert.equal(q.attempts, 1);
    assert.equal(q.eligible, false);
    assert.equal(q.maxLevel, null);
    assert.equal(q.levelA, false);
    assert.equal(q.officialVerifiedBadge, false);
    assert.equal(q.gate0, 'open');
    assert.equal(q.deletionPerformed, false);
    assert.equal(q.summary.total, 1);
    assert.equal(q.summary.quarantined, 1);
    assert.ok(Object.isFrozen(q));
    assert.ok(Object.isFrozen(q.summary));
    assertNoIds(q);

    await svc.transition(ITEM, {
      action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
      reasonCode: 'review-started', at: T1,
    });
    // Four-eyes: clearance before any senior approval fails closed.
    await assertServiceError(
      svc.transition(ITEM, {
        action: 'clear-for-level-b', reviewerId: 'rev-dpo-b',
        reviewerRole: 'data-protection-officer', reasonCode: 'redaction-verified', at: T2,
      }),
      'FOUR_EYES_REQUIRED',
    );
    await svc.transition(ITEM, {
      action: 'approve-clearance', reviewerId: 'rev-senior-a',
      reviewerRole: 'senior-privacy-reviewer', reasonCode: 'no-personal-data-found', at: T2,
    });
    // Same reviewer cannot complete four-eyes alone.
    await assertServiceError(
      svc.transition(ITEM, {
        action: 'clear-for-level-b', reviewerId: 'rev-senior-a',
        reviewerRole: 'senior-privacy-reviewer', reasonCode: 'no-personal-data-found', at: T3,
      }),
      'FOUR_EYES_REQUIRED',
    );
    const cleared = await svc.transition(ITEM, {
      action: 'clear-for-level-b', reviewerId: 'rev-dpo-b',
      reviewerRole: 'data-protection-officer', reasonCode: 'redaction-verified', at: T3,
    });
    assert.equal(cleared.outcome, 'transitioned');
    assert.equal(cleared.action, 'clear-for-level-b');
    assert.equal(cleared.state, 'cleared-for-level-b');
    assert.equal(cleared.eligible, true);
    assert.equal(cleared.maxLevel, 'B');
    assert.equal(cleared.levelA, false);
    assert.equal(cleared.officialVerifiedBadge, false);
    assert.equal(cleared.summary.clearedForLevelB, 1);
    assert.equal(cleared.summary.levelA, 0);
    assert.equal(cleared.summary.officialVerified, 0);
    assertNoIds(cleared);

    const eligibility = await svc.getEligibility(ITEM);
    assert.equal(eligibility.found, true);
    assert.equal(eligibility.eligible, true);
    assert.equal(eligibility.maxLevel, 'B');
    assert.equal(eligibility.officialVerifiedBadge, false);
    assert.ok(Object.isFrozen(eligibility));
    assertNoIds(eligibility);

    const status = await svc.getDispositionStatus(ITEM);
    assert.equal(status.found, true);
    assert.equal(status.state, 'cleared-for-level-b');
    assert.equal(status.entryVersion, 4);
    assert.equal(status.historyLength, 4);
    assert.equal(status.clearanceApprovalCount, 1);
    assertNoIds(status);

    // Terminal: no further transitions, state preserved.
    await assertServiceError(
      svc.transition(ITEM, {
        action: 'escalate-to-counsel', reviewerId: 'rev-one',
        reviewerRole: 'counsel', reasonCode: 'legal-uncertainty', at: T3,
      }),
      'TERMINAL_STATE',
    );
    assert.equal((await svc.summary()).clearedForLevelB, 1);

    // A fresh service over the same backend sees persisted state.
    const restarted = service(backend);
    assert.equal((await restarted.getEligibility(ITEM)).eligible, true);
  });

  it('exclusion/escalation are terminal and ineligible; other items are never removed', async () => {
    const svc = service();
    await svc.quarantine(quarantineInput(ITEM));
    await svc.quarantine(quarantineInput(ITEM2));
    const excluded = await svc.transition(ITEM, {
      action: 'permanently-exclude', reviewerId: 'rev-senior-a',
      reviewerRole: 'senior-privacy-reviewer', reasonCode: 'personal-data-present', at: T1,
    });
    assert.equal(excluded.eligible, false);
    assert.equal(excluded.summary.total, 2);
    assert.equal(excluded.summary.permanentlyExcluded, 1);
    assert.equal(excluded.summary.quarantined, 1);
    assert.equal((await svc.getEligibility(ITEM)).eligible, false);
    assert.equal((await svc.summary()).total, 2);
  });

  it('duplicate quarantine and unknown-item transition fail closed without echoing ids', async () => {
    const svc = service();
    await svc.quarantine(quarantineInput());
    await assertServiceError(svc.quarantine(quarantineInput()), 'DUPLICATE_ITEM');
    await assertServiceError(
      svc.transition(ITEM2, {
        action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
        reasonCode: 'review-started', at: T1,
      }),
      'UNKNOWN_ITEM',
    );
    assert.equal((await svc.summary()).total, 1);
  });

  it('invalid inputs are sanitised: unknown fields, PII ids, bad role/reason/action', async () => {
    const svc = service();
    await assertServiceError(
      svc.quarantine({ ...quarantineInput(), email: 'person@example.com' } as never),
      'UNKNOWN_FIELD',
    );
    await assertServiceError(
      svc.quarantine(quarantineInput('person@example.com')),
      'INVALID_ITEM_ID',
    );
    await assertServiceError(
      svc.quarantine({ ...quarantineInput(), reviewerId: 'Real Name' }),
      'INVALID_REVIEWER_ID',
    );
    await assertServiceError(
      svc.quarantine({ ...quarantineInput(), reviewerRole: 'counsel' as never }),
      'ROLE_NOT_PERMITTED',
    );
    await assertServiceError(
      svc.quarantine({ ...quarantineInput(), reasonCode: 'made-up' as never }),
      'REASON_NOT_PERMITTED',
    );
    await svc.quarantine(quarantineInput());
    await assertServiceError(
      svc.transition(ITEM, {
        action: 'delete-it' as never, reviewerId: 'rev-one',
        reviewerRole: 'privacy-reviewer', reasonCode: 'review-started', at: T1,
      }),
      'UNKNOWN_ACTION',
    );
    await assertServiceError(
      svc.transition(ITEM, {
        action: 'begin-review', reviewerId: 'rev-one', reviewerRole: 'privacy-reviewer',
        reasonCode: 'review-started', at: 'not-a-date',
      }),
      'INVALID_TIMESTAMP',
    );
    assert.equal((await svc.summary()).total, 1);
    assert.equal((await svc.summary()).quarantined, 1);
  });

  it('eligibility/status fail closed for unknown or malformed ids', async () => {
    const svc = service();
    for (const id of [ITEM, 'person@example.com', '', 42 as never, null as never]) {
      const e = await svc.getEligibility(id);
      assert.equal(e.found, false);
      assert.equal(e.eligible, false);
      assert.equal(e.maxLevel, null);
      assert.equal(e.officialVerifiedBadge, false);
      assertNoIds(e);
      const s = await svc.getDispositionStatus(id);
      assert.equal(s.found, false);
      assert.equal(s.state, null);
      assert.equal(s.eligible, false);
    }
    const summary = await svc.summary();
    assert.equal(summary.total, 0);
    assert.equal(summary.levelA, 0);
    assert.equal(summary.officialVerified, 0);
    assert.equal(summary.gate0, 'open');
    assert.ok(Object.isFrozen(summary));
  });
});

describe('CAS retry: bounded, conflict-only, fail-closed', () => {
  function flakyPersistence(failuresBeforeSuccess: number) {
    const inner = new CasPrivacyDispositionRegister(new InMemoryPrivacyDispositionCasBackend());
    let saves = 0;
    let loads = 0;
    const persistence: PrivacyDispositionServicePersistence = {
      kind: inner.kind,
      durable: inner.durable,
      loadState: () => { loads += 1; return inner.loadState(); },
      save: async (entries, expected) => {
        saves += 1;
        if (saves <= failuresBeforeSuccess) {
          throw new PrivacyDispositionPersistenceError('VERSION_CONFLICT', 'conflict');
        }
        return inner.save(entries, expected);
      },
    };
    return { persistence, inner, counts: () => ({ saves, loads }) };
  }

  it('retries version conflicts up to injected maxAttempts, then succeeds', async () => {
    const { persistence, counts } = flakyPersistence(2);
    const svc = createPrivacyDispositionService({ persistence, maxAttempts: 3 });
    const q = await svc.quarantine(quarantineInput());
    assert.equal(q.attempts, 3);
    assert.equal(q.state, 'quarantined');
    assert.deepEqual(counts(), { saves: 3, loads: 3 });
  });

  it('exhausted conflicts surface fail-closed and write nothing', async () => {
    const { persistence, inner, counts } = flakyPersistence(99);
    const svc = createPrivacyDispositionService({ persistence, maxAttempts: 2 });
    const err = await assertServiceError(svc.quarantine(quarantineInput()), 'CONFLICT_EXHAUSTED');
    assert.equal(err.attempts, 2);
    assert.deepEqual(counts(), { saves: 2, loads: 2 });
    assert.equal(await inner.loadState(), null);
  });

  it('non-conflict persistence errors are not retried and backend text is not echoed', async () => {
    let saves = 0;
    const persistence: PrivacyDispositionServicePersistence = {
      kind: 'durable',
      durable: true,
      loadState: async () => null,
      save: async () => {
        saves += 1;
        throw new Error(`secret backend detail ${ITEM}`);
      },
    };
    const svc = createPrivacyDispositionService({ persistence, maxAttempts: 5 });
    await assertServiceError(svc.quarantine(quarantineInput()), 'UNAVAILABLE');
    assert.equal(saves, 1);
  });

  it('concurrent quarantines from two services both land via retry, no fork', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    const a = service(backend, { maxAttempts: 5 });
    const b = service(backend, { maxAttempts: 5 });
    const [r1, r2] = await Promise.all([
      a.quarantine(quarantineInput(ITEM)),
      b.quarantine(quarantineInput(ITEM2)),
    ]);
    assert.equal(r1.state, 'quarantined');
    assert.equal(r2.state, 'quarantined');
    assert.equal((await a.summary()).total, 2);
  });

  it('corrupt stored record and malformed injected state fail closed', async () => {
    const backend = new InMemoryPrivacyDispositionCasBackend();
    backend.seedRawForTests(privacyDispositionRegisterKey(), { bogus: ITEM });
    const svc = service(backend);
    await assertServiceError(svc.summary(), 'CORRUPT_RECORD');
    await assertServiceError(svc.quarantine(quarantineInput()), 'CORRUPT_RECORD');
    await assertServiceError(svc.getEligibility(ITEM), 'CORRUPT_RECORD');

    const malformed: PrivacyDispositionServicePersistence = {
      kind: 'in-memory',
      durable: false,
      loadState: async () => ({
        version: 1,
        entries: [{ itemId: ITEM, state: 'cleared-for-level-b' } as unknown as PrivacyDispositionEntry],
        summary: undefined as never,
      }),
      save: async () => { throw new Error('must not be called'); },
    };
    const svc2 = createPrivacyDispositionService({ persistence: malformed, maxAttempts: 2 });
    await assertServiceError(svc2.quarantine(quarantineInput(ITEM2)), 'CORRUPT_RECORD');
    await assertServiceError(svc2.getEligibility(ITEM), 'CORRUPT_RECORD');
  });
});

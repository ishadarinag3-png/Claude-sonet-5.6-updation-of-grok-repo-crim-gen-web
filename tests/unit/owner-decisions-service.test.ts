import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasOwnerDecisionRegister,
  InMemoryOwnerDecisionCasBackend,
  OwnerDecisionPersistenceError,
} from '../../lib/owner-decisions-persistence.server';
import type { OwnerDecisionRegister } from '../../lib/owner-decisions.server';
import {
  OWNER_DECISIONS_SERVICE_POLICY,
  OwnerDecisionsService,
  createOwnerDecisionsService,
  type OwnerDecisionsServicePersistence,
} from '../../lib/owner-decisions-service.server';

// Interface-only service tests. Every recorded fixture below is an
// explicit synthetic caller input: no owner decision is claimed to
// have been made by Babbu, Gate 0 remains open, Level A remains 0,
// payments/external AI remain OFF and Firestore rules remain
// undeployed. The seeded default is all ten decisions pending.

const REF = 'synthetic-owner-ref-7f3a';
const DATE = '2026-12-26';

function makeService(options: { maxAttempts?: number; requireDurable?: boolean } = {}) {
  const backend = new InMemoryOwnerDecisionCasBackend();
  const persistence = new CasOwnerDecisionRegister(backend);
  const service = createOwnerDecisionsService({ persistence, ...options });
  return { backend, persistence, service };
}

const validInput = {
  decisionId: 'owner-uid-pin-and-claim',
  optionId: 'uid-pin-and-claim',
  ownerReferenceId: REF,
  decidedOn: DATE,
};

describe('owner decisions service construction', () => {
  it('requires injected persistence; there is no live/env fallback', () => {
    assert.throws(
      () => new OwnerDecisionsService({} as never),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'UNAVAILABLE',
    );
    assert.throws(
      () =>
        new OwnerDecisionsService({
          persistence: { kind: 'in-memory', durable: false } as never,
        }),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'UNAVAILABLE',
    );
  });

  it('refuses kind/durable mismatch and requireDurable on volatile state', () => {
    const { persistence } = makeService();
    const mismatched: OwnerDecisionsServicePersistence = {
      kind: 'durable',
      durable: false,
      loadState: () => persistence.loadState(),
      save: (register, version) => persistence.save(register, version),
    };
    assert.throws(() => new OwnerDecisionsService({ persistence: mismatched }));
    assert.throws(
      () => makeService({ requireDurable: true }),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'UNAVAILABLE',
    );
  });

  it('bounds injected CAS attempts', () => {
    for (const maxAttempts of [0, -1, 1.5, 11, Number.NaN]) {
      assert.throws(
        () => makeService({ maxAttempts }),
        (err: unknown) =>
          err instanceof OwnerDecisionPersistenceError && err.code === 'INVALID_INPUT',
      );
    }
    assert.equal(makeService({ maxAttempts: 1 }).service.maxAttempts, 1);
    assert.equal(makeService().service.maxAttempts, 3);
  });

  it('exposes an interface-only policy and no delete path', () => {
    const { service } = makeService();
    assert.equal(service.kind, 'in-memory');
    assert.equal(service.durable, false);
    assert.equal(OWNER_DECISIONS_SERVICE_POLICY.liveBackendWired, false);
    assert.equal(OWNER_DECISIONS_SERVICE_POLICY.routeWired, false);
    assert.equal(OWNER_DECISIONS_SERVICE_POLICY.deletionEnabled, false);
    assert.equal(OWNER_DECISIONS_SERVICE_POLICY.launchGateClosed, false);
    assert.ok(Object.isFrozen(OWNER_DECISIONS_SERVICE_POLICY));
    for (const name of ['delete', 'remove', 'clear', 'reset', 'deleteDecision']) {
      assert.equal(name in service, false, name);
    }
  });
});

describe('owner decisions service summary', () => {
  it('seeded summary is counts only: ten pending, version null, gate open', async () => {
    const { service } = makeService();
    const summary = await service.summary();
    assert.deepEqual(summary, {
      total: 10,
      byStatus: { pending: 10, decided: 0, deferred: 0 },
      version: null,
      launchGateClosed: false,
      deletionPerformed: false,
    });
    assert.ok(Object.isFrozen(summary));
    assert.ok(Object.isFrozen(summary.byStatus));
  });
});

describe('owner decisions service recording', () => {
  it('records only an explicit caller-supplied input, counts/reasons only out', async () => {
    const { service, persistence } = makeService();
    const result = await service.recordDecision(validInput);
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error('expected recorded');
    assert.equal(result.outcome, 'recorded');
    assert.equal(result.status, 'decided');
    assert.equal(result.version, 1);
    assert.equal(result.attempts, 1);
    assert.deepEqual(result.summary.byStatus, { pending: 9, decided: 1, deferred: 0 });
    assert.equal(result.launchGateClosed, false);
    assert.equal(result.deletionPerformed, false);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.summary));
    assert.ok(Object.isFrozen(result.summary.byStatus));
    const echoed = JSON.stringify(result);
    assert.equal(echoed.includes(REF), false);
    assert.equal(echoed.includes(DATE), false);
    assert.equal(echoed.includes(validInput.decisionId), false);
    assert.equal(echoed.includes(validInput.optionId), false);
    // The stored register is the register module's own transition.
    const loaded = await persistence.loadState();
    assert.equal(loaded.version, 1);
    assert.equal(loaded.summary.byStatus.decided, 1);
    assert.equal(loaded.register.launchGateClosed, false);
  });

  it('a deferred option records a deferral, never a go-ahead', async () => {
    const { service } = makeService();
    const result = await service.recordDecision({
      decisionId: 'staging-environment',
      optionId: 'defer-staging',
      ownerReferenceId: REF,
      decidedOn: DATE,
    });
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error('expected recorded');
    assert.equal(result.status, 'deferred');
    assert.deepEqual(result.summary.byStatus, { pending: 9, decided: 0, deferred: 1 });
    assert.equal(result.launchGateClosed, false);
  });

  it('invalid inputs are rejected with reason codes and write nothing', async () => {
    const { service, persistence } = makeService();
    const cases: Array<[unknown, string]> = [
      [{ ...validInput, decisionId: 'no-such-decision' }, 'unknown-decision'],
      [{ ...validInput, optionId: 'no-such-option' }, 'unknown-option'],
      [{ ...validInput, ownerReferenceId: 'x' }, 'invalid-owner-reference'],
      [{ ...validInput, decidedOn: '2026-02-30' }, 'invalid-decision-date'],
      [{ ...validInput, note: 'free text must not ride along' }, 'unexpected-field'],
      [null, 'invalid-input'],
    ];
    for (const [input, reason] of cases) {
      const result = await service.recordDecision(input as never);
      assert.equal(result.ok, false, reason);
      if (result.ok) throw new Error('expected rejected');
      assert.equal(result.outcome, 'rejected');
      assert.deepEqual(result.reasons, [reason]);
      assert.equal(result.launchGateClosed, false);
      assert.equal(result.deletionPerformed, false);
      assert.ok(Object.isFrozen(result));
      assert.ok(Object.isFrozen(result.reasons));
      const echoed = JSON.stringify(result);
      assert.equal(echoed.includes(REF), false);
      assert.equal(echoed.includes('free text'), false);
    }
    assert.equal((await persistence.loadState()).version, null);
  });

  it('a decided decision cannot revert or be overwritten without supersession', async () => {
    const { service, persistence } = makeService();
    assert.equal((await service.recordDecision(validInput)).ok, true);

    const duplicate = await service.recordDecision({
      ...validInput,
      optionId: 'defer-owner-pin',
      ownerReferenceId: 'synthetic-owner-ref-other',
    });
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) assert.deepEqual(duplicate.reasons, ['duplicate-decision']);

    const wrongRef = await service.recordDecision({
      ...validInput,
      optionId: 'defer-owner-pin',
      ownerReferenceId: 'synthetic-owner-ref-other',
      supersedesReferenceId: 'synthetic-owner-ref-wrong',
    });
    assert.equal(wrongRef.ok, false);
    if (!wrongRef.ok) assert.deepEqual(wrongRef.reasons, ['supersede-reference-mismatch']);
    assert.equal((await persistence.loadState()).version, 1);

    // Supersession with the matching reference is the only change path,
    // and it still cannot return the entry to pending.
    const superseded = await service.recordDecision({
      ...validInput,
      optionId: 'defer-owner-pin',
      ownerReferenceId: 'synthetic-owner-ref-other',
      supersedesReferenceId: REF,
    });
    assert.equal(superseded.ok, true);
    if (!superseded.ok) throw new Error('expected recorded');
    assert.equal(superseded.status, 'deferred');
    assert.deepEqual(superseded.summary.byStatus, { pending: 9, decided: 0, deferred: 1 });
    assert.equal(superseded.version, 2);
  });
});

describe('owner decisions service CAS behaviour', () => {
  it('retries load-modify-save on a version conflict, preserving the concurrent write', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const inner = new CasOwnerDecisionRegister(backend);
    let raced = false;
    const persistence: OwnerDecisionsServicePersistence = {
      kind: inner.kind,
      durable: inner.durable,
      loadState: () => inner.loadState(),
      save: async (register: OwnerDecisionRegister, version: number | null) => {
        if (!raced) {
          raced = true;
          // A concurrent writer records a different decision first.
          const other = createOwnerDecisionsService({ persistence: inner });
          const concurrent = await other.recordDecision({
            decisionId: 'backup-storage',
            optionId: 'defer-backup-storage',
            ownerReferenceId: 'synthetic-owner-ref-concurrent',
            decidedOn: DATE,
          });
          assert.equal(concurrent.ok, true);
          throw new OwnerDecisionPersistenceError(
            'VERSION_CONFLICT',
            'Owner decision register version conflict; re-load and retry. Nothing written.',
          );
        }
        return inner.save(register, version);
      },
    };
    const service = createOwnerDecisionsService({ persistence, maxAttempts: 3 });
    const result = await service.recordDecision(validInput);
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error('expected recorded');
    assert.equal(result.attempts, 2);
    assert.equal(result.version, 2);
    assert.deepEqual(result.summary.byStatus, { pending: 8, decided: 1, deferred: 1 });
  });

  it('a concurrent record of the same decision wins; retry rejects, never overwrites', async () => {
    const backend = new InMemoryOwnerDecisionCasBackend();
    const inner = new CasOwnerDecisionRegister(backend);
    let raced = false;
    const persistence: OwnerDecisionsServicePersistence = {
      kind: inner.kind,
      durable: inner.durable,
      loadState: () => inner.loadState(),
      save: async (register: OwnerDecisionRegister, version: number | null) => {
        if (!raced) {
          raced = true;
          const other = createOwnerDecisionsService({ persistence: inner });
          assert.equal((await other.recordDecision(validInput)).ok, true);
          throw new OwnerDecisionPersistenceError(
            'VERSION_CONFLICT',
            'Owner decision register version conflict; re-load and retry. Nothing written.',
          );
        }
        return inner.save(register, version);
      },
    };
    const service = createOwnerDecisionsService({ persistence, maxAttempts: 3 });
    const result = await service.recordDecision({
      ...validInput,
      ownerReferenceId: 'synthetic-owner-ref-loser',
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.deepEqual(result.reasons, ['duplicate-decision']);
      assert.equal(result.attempts, 2);
    }
    assert.equal((await inner.loadState()).version, 1);
  });

  it('exhausted conflicts fail closed with a reason code, claiming nothing recorded', async () => {
    const { persistence: inner } = makeService();
    let saves = 0;
    const persistence: OwnerDecisionsServicePersistence = {
      kind: inner.kind,
      durable: inner.durable,
      loadState: () => inner.loadState(),
      save: async () => {
        saves += 1;
        throw new OwnerDecisionPersistenceError(
          'VERSION_CONFLICT',
          'Owner decision register version conflict; re-load and retry. Nothing written.',
        );
      },
    };
    const service = createOwnerDecisionsService({ persistence, maxAttempts: 2 });
    const result = await service.recordDecision(validInput);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.deepEqual(result.reasons, ['version-conflict']);
      assert.equal(result.attempts, 2);
      assert.deepEqual(result.summary.byStatus, { pending: 10, decided: 0, deferred: 0 });
      assert.equal(result.launchGateClosed, false);
    }
    assert.equal(saves, 2);
    assert.equal((await inner.loadState()).version, null);
  });

  it('corrupt/unavailable persistence propagates and nothing is saved', async () => {
    let saves = 0;
    const persistence: OwnerDecisionsServicePersistence = {
      kind: 'in-memory',
      durable: false,
      loadState: async () => {
        throw new OwnerDecisionPersistenceError(
          'CORRUPT_RECORD',
          'Stored owner decision record is corrupt; failing closed.',
        );
      },
      save: async () => {
        saves += 1;
        throw new Error('must not be called');
      },
    };
    const service = createOwnerDecisionsService({ persistence });
    await assert.rejects(
      () => service.recordDecision(validInput),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'CORRUPT_RECORD',
    );
    await assert.rejects(
      () => service.summary(),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'CORRUPT_RECORD',
    );
    assert.equal(saves, 0);
  });

  it('malformed loaded state fails closed instead of summarising garbage', async () => {
    const persistence: OwnerDecisionsServicePersistence = {
      kind: 'in-memory',
      durable: false,
      loadState: async () =>
        ({
          version: 'one',
          register: { entries: [{ status: 'decided' }], launchGateClosed: true },
          summary: { total: 1 },
        }) as never,
      save: async () => {
        throw new Error('must not be called');
      },
    };
    const service = createOwnerDecisionsService({ persistence });
    await assert.rejects(
      () => service.summary(),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'CORRUPT_RECORD',
    );
    await assert.rejects(
      () => service.recordDecision(validInput),
      (err: unknown) =>
        err instanceof OwnerDecisionPersistenceError && err.code === 'CORRUPT_RECORD',
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OWNER_DECISION_CATALOGUE,
  createOwnerDecisionRegister,
  recordOwnerDecision,
  summarizeOwnerDecisions,
} from '@/lib/owner-decisions.server';

// Interface-only register tests. Every fixture is synthetic: no owner
// decision is claimed to have been made by Babbu, Gate 0 remains open,
// Level A remains 0, payments/external AI remain OFF and Firestore
// rules remain undeployed.

describe('owner decision register', () => {
  it('seeds the ten owed decisions from the 2026-12-25 pack, all pending', () => {
    const register = createOwnerDecisionRegister();
    assert.equal(OWNER_DECISION_CATALOGUE.length, 10);
    assert.deepEqual(
      OWNER_DECISION_CATALOGUE.map((d) => d.id),
      [
        'gate0-counsel-route',
        'level-a-official-copy-access',
        'privacy-review-ownership',
        'pricing-conduct-tax-consumer',
        'owner-uid-pin-and-claim',
        'firestore-rules-deployment',
        'staging-environment',
        'backup-storage',
        'ibm-bob-route',
        'knight-king-repository-access',
      ],
    );
    assert.ok(register.entries.every((e) => e.status === 'pending' && e.record === null));
    assert.equal(register.launchGateClosed, false);
    const summary = summarizeOwnerDecisions(register);
    assert.equal(summary.total, 10);
    assert.deepEqual(summary.byStatus, { pending: 10, decided: 0, deferred: 0 });
    assert.equal(summary.launchGateClosed, false);
  });

  it('reports launch gates blocked by pending decisions from the catalogue mapping', () => {
    const summary = summarizeOwnerDecisions(createOwnerDecisionRegister());
    const blocked = new Map(summary.gatesBlockedByPending.map((g) => [g.gate, g.decisionIds]));
    assert.deepEqual(blocked.get('launch-gate-1'), ['gate0-counsel-route']);
    assert.deepEqual(blocked.get('launch-gate-6'), ['firestore-rules-deployment']);
    assert.deepEqual(blocked.get('launch-gate-8'), ['pricing-conduct-tax-consumer']);
    assert.deepEqual(blocked.get('launch-gate-9'), ['pricing-conduct-tax-consumer']);
    assert.ok(blocked.get('launch-gate-12')?.includes('staging-environment'));
    assert.ok(blocked.get('launch-gate-12')?.includes('backup-storage'));
    // Team-mechanics items block no launch gate.
    for (const ids of blocked.values()) {
      assert.ok(!ids.includes('ibm-bob-route'));
      assert.ok(!ids.includes('knight-king-repository-access'));
    }
  });

  it('counts by category', () => {
    const summary = summarizeOwnerDecisions(createOwnerDecisionRegister());
    const total = Object.values(summary.byCategory).reduce((n, c) => n + c.total, 0);
    assert.equal(total, 10);
    assert.ok(Object.values(summary.byCategory).every((c) => c.pending === c.total));
  });

  it('records a decision only with owner reference, valid date and declared option', () => {
    const register = createOwnerDecisionRegister();
    const out = recordOwnerDecision(register, {
      decisionId: 'owner-uid-pin-and-claim',
      optionId: 'uid-pin-and-claim',
      ownerReferenceId: 'owner-note-2026-12-26-a',
      decidedOn: '2026-12-26',
    });
    assert.equal(out.ok, true);
    if (!out.ok) return;
    const entry = out.register.entries.find((e) => e.decisionId === 'owner-uid-pin-and-claim');
    assert.equal(entry?.status, 'decided');
    assert.equal(entry?.record?.optionId, 'uid-pin-and-claim');
    assert.equal(entry?.record?.ownerReferenceId, 'owner-note-2026-12-26-a');
    assert.equal(entry?.record?.decidedOn, '2026-12-26');
    // Original register is unchanged (immutable transition).
    assert.equal(
      register.entries.find((e) => e.decisionId === 'owner-uid-pin-and-claim')?.status,
      'pending',
    );
    // Recording a decision never closes a launch gate in this module.
    assert.equal(out.register.launchGateClosed, false);
    assert.equal(summarizeOwnerDecisions(out.register).launchGateClosed, false);
  });

  it('marks a declared defer option as deferred, still gate-blocking', () => {
    const out = recordOwnerDecision(createOwnerDecisionRegister(), {
      decisionId: 'gate0-counsel-route',
      optionId: 'defer-infrastructure-only',
      ownerReferenceId: 'owner-note-1',
      decidedOn: '2026-12-26',
    });
    assert.equal(out.ok, true);
    if (!out.ok) return;
    assert.equal(out.register.entries[0]?.status, 'deferred');
    const summary = summarizeOwnerDecisions(out.register);
    assert.deepEqual(summary.byStatus, { pending: 9, decided: 0, deferred: 1 });
    assert.deepEqual(summary.gatesBlockedByDeferred, [
      { gate: 'launch-gate-1', decisionIds: ['gate0-counsel-route'] },
    ]);
    assert.equal(summary.launchGateClosed, false);
  });

  it('rejects unknown decision, unknown option and free-text extras without echoing values', () => {
    const register = createOwnerDecisionRegister();
    const secret = 'should-never-be-echoed-123';
    for (const input of [
      { decisionId: secret, optionId: 'x', ownerReferenceId: 'ref-1', decidedOn: '2026-12-26' },
      {
        decisionId: 'gate0-counsel-route',
        optionId: secret,
        ownerReferenceId: 'ref-1',
        decidedOn: '2026-12-26',
      },
      {
        decisionId: 'gate0-counsel-route',
        optionId: 'independent-counsel-review',
        ownerReferenceId: 'ref-1',
        decidedOn: '2026-12-26',
        note: secret,
      },
    ]) {
      const out = recordOwnerDecision(register, input as never);
      assert.equal(out.ok, false);
      if (!out.ok) assert.ok(!JSON.stringify(out).includes(secret));
    }
  });

  it('rejects missing/malformed owner reference and malformed dates', () => {
    const register = createOwnerDecisionRegister();
    const base = {
      decisionId: 'staging-environment',
      optionId: 'separate-staging-project',
      ownerReferenceId: 'ref-1',
      decidedOn: '2026-12-26',
    };
    for (const patch of [
      { ownerReferenceId: '' },
      { ownerReferenceId: 'has spaces and/slashes' },
      { decidedOn: '26-12-2026' },
      { decidedOn: '2026-02-30' },
      { decidedOn: '2026-13-01' },
      { decidedOn: '2026-12-26T00:00:00Z' },
    ]) {
      assert.equal(recordOwnerDecision(register, { ...base, ...patch }).ok, false, JSON.stringify(patch));
    }
    // Leap day is a real date.
    assert.equal(recordOwnerDecision(register, { ...base, decidedOn: '2028-02-29' }).ok, true);
  });

  it('rejects a duplicate decision unless it supersedes the recorded reference', () => {
    const first = recordOwnerDecision(createOwnerDecisionRegister(), {
      decisionId: 'ibm-bob-route',
      optionId: 'park-bob',
      ownerReferenceId: 'ref-bob-1',
      decidedOn: '2026-12-26',
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const dup = recordOwnerDecision(first.register, {
      decisionId: 'ibm-bob-route',
      optionId: 'interactive-session-with-owner',
      ownerReferenceId: 'ref-bob-2',
      decidedOn: '2026-12-27',
    });
    assert.equal(dup.ok, false);
    const wrongSupersede = recordOwnerDecision(first.register, {
      decisionId: 'ibm-bob-route',
      optionId: 'interactive-session-with-owner',
      ownerReferenceId: 'ref-bob-2',
      decidedOn: '2026-12-27',
      supersedesReferenceId: 'ref-other',
    });
    assert.equal(wrongSupersede.ok, false);
    const superseded = recordOwnerDecision(first.register, {
      decisionId: 'ibm-bob-route',
      optionId: 'interactive-session-with-owner',
      ownerReferenceId: 'ref-bob-2',
      decidedOn: '2026-12-27',
      supersedesReferenceId: 'ref-bob-1',
    });
    assert.equal(superseded.ok, true);
    if (!superseded.ok) return;
    const entry = superseded.register.entries.find((e) => e.decisionId === 'ibm-bob-route');
    assert.equal(entry?.status, 'decided');
    assert.equal(entry?.record?.ownerReferenceId, 'ref-bob-2');
    assert.equal(entry?.supersededCount, 1);
  });

  it('returns deeply frozen outputs', () => {
    const register = createOwnerDecisionRegister();
    assert.ok(Object.isFrozen(register));
    assert.ok(Object.isFrozen(register.entries));
    assert.ok(Object.isFrozen(register.entries[0]));
    assert.ok(Object.isFrozen(OWNER_DECISION_CATALOGUE));
    assert.ok(Object.isFrozen(OWNER_DECISION_CATALOGUE[0]?.options));
    const summary = summarizeOwnerDecisions(register);
    assert.ok(Object.isFrozen(summary));
    assert.ok(Object.isFrozen(summary.byStatus));
    assert.ok(Object.isFrozen(summary.gatesBlockedByPending));
  });
});

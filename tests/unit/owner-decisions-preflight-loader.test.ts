import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasOwnerDecisionRegister,
  InMemoryOwnerDecisionCasBackend,
} from '../../lib/owner-decisions-persistence.server';
import { createOwnerDecisionsService } from '../../lib/owner-decisions-service.server';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import {
  OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY,
  evaluateReleasePreflightWithOwnerDecisions,
  loadOwnerDecisionsPreflightInput,
} from '../../lib/owner-decisions-preflight-loader.server';

// Async loader composition tests. Fixtures are synthetic: no owner
// decision is claimed to have been made by Babbu. Gate 0 stays open,
// Level A stays 0, payments/external AI stay OFF, rules undeployed,
// and no loaded state closes a launch gate.

const NOW = new Date('2026-12-26T00:00:00.000Z');
const SECRET = 'owner-secret-never-echoed-456';

function makeService() {
  const backend = new InMemoryOwnerDecisionCasBackend();
  const persistence = new CasOwnerDecisionRegister(backend);
  return createOwnerDecisionsService({ persistence });
}

describe('owner decisions preflight loader', () => {
  it('policy is interface-only and never closes a gate', () => {
    assert.equal(OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY.mode, 'interface');
    assert.equal(OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY.launchGateClosed, false);
    assert.equal(OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY.liveBackendWired, false);
    assert.equal(OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY.routeWired, false);
  });

  it('loads the seeded register as ten pending into preflight', async () => {
    const loaded = await loadOwnerDecisionsPreflightInput(makeService());
    assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.launchGateClosed, false);
    const result = evaluateReleasePreflight({}, NOW, undefined, {
      ownerDecisions: loaded.ownerDecisions,
    }) as unknown as Record<string, unknown>;
    const summary = result.ownerDecisions as Record<string, unknown>;
    assert.equal(summary.status, 'pending');
    assert.deepEqual(summary.counts, {
      total: 10, pending: 10, decided: 0, deferred: 0, owed: 10,
    });
    assert.equal(summary.launchGateClosed, false);
  });

  it('reflects a recorded synthetic decision as counts only', async () => {
    const service = makeService();
    const recorded = await service.recordDecision({
      decisionId: 'owner-uid-pin-and-claim',
      optionId: 'uid-pin-and-claim',
      ownerReferenceId: SECRET,
      decidedOn: '2026-12-26',
    });
    assert.equal(recorded.ok, true);
    const result = await evaluateReleasePreflightWithOwnerDecisions(service, {}, NOW);
    const summary = (result as unknown as Record<string, unknown>)
      .ownerDecisions as Record<string, unknown>;
    assert.equal(summary.status, 'pending');
    assert.deepEqual(summary.counts, {
      total: 10, pending: 9, decided: 1, deferred: 0, owed: 9,
    });
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  it('fails closed as supplied-malformed when the source throws', async () => {
    const loaded = await loadOwnerDecisionsPreflightInput({
      summary: async () => { throw new Error(SECRET); },
    });
    assert.equal(loaded.status, 'unavailable');
    assert.equal(loaded.ownerDecisions, null);
    const result = await evaluateReleasePreflightWithOwnerDecisions(
      { summary: async () => { throw new Error(SECRET); } }, {}, NOW,
    );
    const summary = (result as unknown as Record<string, unknown>)
      .ownerDecisions as Record<string, unknown>;
    assert.equal(summary.status, 'malformed');
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  it('rejects lying summaries: closed gate, bad counts, extra keys', async () => {
    const lying = [
      { total: 10, byStatus: { pending: 0, decided: 10, deferred: 0 }, version: 1, launchGateClosed: true, deletionPerformed: false },
      { total: 10, byStatus: { pending: 1, decided: 1, deferred: 0 }, version: 1, launchGateClosed: false, deletionPerformed: false },
      { total: 10, byStatus: { pending: 10, decided: 0, deferred: 0 }, version: 1, launchGateClosed: false, deletionPerformed: false, note: SECRET },
      null,
      { total: 9, byStatus: { pending: 9, decided: 0, deferred: 0 }, version: null, launchGateClosed: false, deletionPerformed: false },
    ];
    for (const summary of lying) {
      const loaded = await loadOwnerDecisionsPreflightInput({
        summary: async () => summary,
      });
      assert.equal(loaded.status, 'malformed');
      assert.equal(loaded.ownerDecisions, null);
      assert.equal(JSON.stringify(loaded).includes(SECRET), false);
    }
  });

  it('refuses a caller-supplied ownerDecisions override', async () => {
    const result = await evaluateReleasePreflightWithOwnerDecisions(
      makeService(), {}, NOW, undefined,
      { ownerDecisions: { total: 10, byStatus: { pending: 0, decided: 10, deferred: 0 }, launchGateClosed: false } },
    );
    const summary = (result as unknown as Record<string, unknown>)
      .ownerDecisions as Record<string, unknown>;
    assert.equal(summary.status, 'malformed');
  });

  it('absent loader leaves preflight output without owner summary', () => {
    const result = evaluateReleasePreflight({}, NOW) as unknown as Record<string, unknown>;
    assert.equal('ownerDecisions' in result, false);
  });
});

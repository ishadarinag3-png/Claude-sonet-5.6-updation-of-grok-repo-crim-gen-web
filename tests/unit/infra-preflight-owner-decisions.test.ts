import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import {
  OWNER_DECISION_CATALOGUE,
  createOwnerDecisionRegister,
  recordOwnerDecision,
  summarizeOwnerDecisions,
  type OwnerDecisionRegister,
} from '../../lib/owner-decisions.server';

// Owner-decision wiring into release preflight. Every fixture is
// synthetic: no owner decision is claimed to have been made by Babbu.
// Gate 0 stays open, Level A stays 0, payments/external AI stay OFF,
// Firestore rules stay undeployed, and no supplied state — even an
// all-decided one — closes a launch gate or authorises deployment.

const NOW = new Date('2026-12-26T00:00:00.000Z');
const goodStaging: Record<string, string | undefined> = {
  NODE_ENV: 'production',
  CLPA_DEPLOYMENT_ENV: 'staging',
  APP_URL: 'https://staging.example.invalid',
  NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
  NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
  CLPA_COMMERCIAL_MODE: 'preview',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_SEO_INDEXING_APPROVED: 'false',
  CLPA_HTTPS_PRODUCTION: 'true',
  CLPA_TRUST_PROXY_HEADERS: 'false',
  CLPA_OWNER_UID: 'owner-uid-not-echoed',
  CLPA_OBSERVABILITY_PROVIDER: 'off',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
};

const SECRET = 'owner-secret-never-echoed-123';

/** Synthetic register with the first `decidedCount` catalogue items decided. */
function syntheticRegister(decidedCount: number): OwnerDecisionRegister {
  let register = createOwnerDecisionRegister();
  for (const def of OWNER_DECISION_CATALOGUE.slice(0, decidedCount)) {
    const option = def.options.find((o) => o.disposition === 'decided');
    assert.ok(option, def.id);
    const out = recordOwnerDecision(register, {
      decisionId: def.id,
      optionId: option.id,
      ownerReferenceId: SECRET,
      decidedOn: '2026-12-26',
    });
    assert.equal(out.ok, true, def.id);
    if (out.ok) register = out.register;
  }
  return register;
}

function ownerCheck(r: ReturnType<typeof evaluateReleasePreflight>) {
  return r.checks.find((c) => c.id === 'owner-decisions');
}

describe('release preflight owner-decision input (optional, fail-closed)', () => {
  test('absent input: output byte-identical to existing behaviour', () => {
    const baseline = evaluateReleasePreflight(goodStaging, NOW);
    for (const options of [undefined, {}, { ownerDecisions: undefined }]) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, options);
      assert.equal(JSON.stringify(r), JSON.stringify(baseline));
      assert.ok(!('ownerDecisions' in r));
      assert.equal(ownerCheck(r), undefined);
    }
    assert.equal(baseline.counts.fail, 0);
    assert.equal(baseline.decision, 'blocked');
  });

  test('supplied summary with pending decisions: blocked-owner, counts only', () => {
    const summary = summarizeOwnerDecisions(createOwnerDecisionRegister());
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      ownerDecisions: summary,
    });
    assert.deepEqual(ownerCheck(r), {
      id: 'owner-decisions',
      status: 'blocked-owner',
      reasonCode: 'owner-decisions-pending',
    });
    assert.ok(r.reasonCodes.includes('owner-decisions-pending'));
    assert.equal(r.ownerDecisions?.supplied, true);
    assert.equal(r.ownerDecisions?.status, 'pending');
    assert.deepEqual(r.ownerDecisions?.counts, {
      total: 10, pending: 10, decided: 0, deferred: 0, owed: 10,
    });
    assert.equal(r.ownerDecisions?.launchGateClosed, false);
    assert.equal(r.ownerDecisions?.gate0, 'open');
    assert.equal(r.ownerDecisions?.levelACount, 0);
    assert.ok(Object.isFrozen(r.ownerDecisions));
    assert.ok(Object.isFrozen(r.ownerDecisions?.counts));
    assert.equal(r.counts.fail, 0);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.deploymentAuthorized, false);
    // Decision/gate identifiers from the summary are never echoed.
    const text = JSON.stringify(r);
    for (const def of OWNER_DECISION_CATALOGUE) assert.ok(!text.includes(def.id), def.id);
    assert.ok(!text.includes('launch-gate-'));
  });

  test('supplied register state with pending + deferred: blocked-owner, refs never echoed', () => {
    let register = syntheticRegister(1);
    const defer = recordOwnerDecision(register, {
      decisionId: 'ibm-bob-route',
      optionId: 'park-bob',
      ownerReferenceId: SECRET,
      decidedOn: '2026-12-26',
    });
    assert.equal(defer.ok, true);
    if (defer.ok) register = defer.register;
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      ownerDecisions: register,
    });
    assert.deepEqual(ownerCheck(r), {
      id: 'owner-decisions',
      status: 'blocked-owner',
      reasonCode: 'owner-decisions-pending-and-deferred',
    });
    assert.equal(r.ownerDecisions?.status, 'pending-and-deferred');
    assert.deepEqual(r.ownerDecisions?.counts, {
      total: 10, pending: 8, decided: 1, deferred: 1, owed: 9,
    });
    const text = JSON.stringify(r);
    assert.ok(!text.includes(SECRET));
    assert.ok(!text.includes('park-bob'));
    assert.ok(!text.includes('2026-12-26T') || text.includes(NOW.toISOString()));
  });

  test('deferred-only owed decisions still block as blocked-owner', () => {
    const summary = {
      total: 10,
      byStatus: { pending: 0, decided: 9, deferred: 1 },
      launchGateClosed: false,
    };
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      ownerDecisions: summary,
    });
    assert.deepEqual(ownerCheck(r), {
      id: 'owner-decisions',
      status: 'blocked-owner',
      reasonCode: 'owner-decisions-deferred',
    });
    assert.equal(r.ownerDecisions?.counts.owed, 1);
    assert.equal(r.decision, 'blocked');
  });

  test('all decided: that check passes, launch gates still blocked', () => {
    for (const input of [
      summarizeOwnerDecisions(syntheticRegister(10)),
      syntheticRegister(10),
    ]) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
        ownerDecisions: input,
      });
      assert.deepEqual(ownerCheck(r), {
        id: 'owner-decisions',
        status: 'pass',
        reasonCode: 'owner-decisions-decided',
      });
      assert.equal(r.ownerDecisions?.status, 'decided');
      assert.deepEqual(r.ownerDecisions?.counts, {
        total: 10, pending: 0, decided: 10, deferred: 0, owed: 0,
      });
      // Nothing else unblocks: gate closure stays false everywhere.
      assert.equal(r.decision, 'blocked');
      assert.equal(r.deploymentPerformed, false);
      assert.equal(r.deploymentAuthorized, false);
      assert.equal(r.commercialReady, false);
      assert.equal(r.evaluation.launchGateClosed, false);
      assert.equal(r.evaluation.launchReady, false);
      assert.equal(r.gates.gate0SourceLegality, 'open');
      assert.equal(r.gates.levelAVerifiedJudgments, 0);
      assert.equal(r.gates.payments, 'off');
      assert.equal(r.gates.externalAi, 'off');
      assert.ok(r.counts.blockedOwner >= 3);
      assert.ok(r.reasonCodes.includes('gate0-open'));
      assert.ok(r.reasonCodes.includes('owner-deployment-approval-required'));
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  test('malformed supplied input fails closed, never throws, never echoes', () => {
    const malformed: unknown[] = [
      null,
      SECRET,
      42,
      true,
      [],
      {},
      { total: 10 },
      { total: 9, byStatus: { pending: 9, decided: 0, deferred: 0 }, launchGateClosed: false },
      { total: 10, byStatus: { pending: 9, decided: 0, deferred: 0 }, launchGateClosed: false },
      { total: 10, byStatus: { pending: -1, decided: 11, deferred: 0 }, launchGateClosed: false },
      { total: 10, byStatus: { pending: 0.5, decided: 9.5, deferred: 0 }, launchGateClosed: false },
      { total: 10, byStatus: { pending: 0, decided: 10, deferred: 0 }, launchGateClosed: true },
      { total: 10, byStatus: { pending: 0, decided: 10, deferred: 0 } },
      {
        total: 10,
        byStatus: { pending: 0, decided: 10, deferred: 0 },
        launchGateClosed: false,
        note: SECRET,
      },
      { entries: [], launchGateClosed: false },
      { entries: 'nope', launchGateClosed: false },
      // Both shapes at once is ambiguous.
      {
        entries: createOwnerDecisionRegister().entries,
        total: 10,
        byStatus: { pending: 10, decided: 0, deferred: 0 },
        launchGateClosed: false,
      },
    ];
    for (const input of malformed) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
        ownerDecisions: input,
      });
      assert.deepEqual(ownerCheck(r), {
        id: 'owner-decisions',
        status: 'fail',
        reasonCode: 'owner-decisions-malformed',
      }, JSON.stringify(input)?.slice(0, 80));
      assert.equal(r.ownerDecisions?.status, 'malformed');
      assert.equal(r.ownerDecisions?.launchGateClosed, false);
      assert.equal(r.decision, 'blocked');
      assert.equal(r.deploymentAuthorized, false);
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  test('inconsistent register entries fail closed', () => {
    const base = createOwnerDecisionRegister();
    const variants: unknown[] = [
      // Missing one owed decision.
      { entries: base.entries.slice(1), launchGateClosed: false },
      // Duplicate decision id.
      {
        entries: [...base.entries.slice(1), base.entries[1]],
        launchGateClosed: false,
      },
      // Unknown status value.
      {
        entries: base.entries.map((e, i) => (i === 0 ? { ...e, status: SECRET } : e)),
        launchGateClosed: false,
      },
      // Decided without a record.
      {
        entries: base.entries.map((e, i) => (i === 0 ? { ...e, status: 'decided' } : e)),
        launchGateClosed: false,
      },
      // Pending carrying a record.
      {
        entries: base.entries.map((e, i) =>
          i === 0
            ? {
                ...e,
                record: { optionId: 'x', ownerReferenceId: SECRET, decidedOn: '2026-12-26' },
              }
            : e),
        launchGateClosed: false,
      },
      // Record option disposition does not match the entry status.
      {
        entries: syntheticRegister(10).entries.map((e, i) =>
          i === 0 ? { ...e, status: 'deferred' } : e),
        launchGateClosed: false,
      },
      // Gate-closure claim is never accepted from supplied state.
      { entries: base.entries, launchGateClosed: true },
    ];
    for (const input of variants) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
        ownerDecisions: input,
      });
      assert.equal(ownerCheck(r)?.status, 'fail');
      assert.equal(ownerCheck(r)?.reasonCode, 'owner-decisions-malformed');
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  test('throwing getters and malformed options fail closed without throwing', () => {
    const hostile = {};
    Object.defineProperty(hostile, 'entries', {
      enumerable: true,
      get() {
        throw new Error(SECRET);
      },
    });
    for (const options of [
      { ownerDecisions: hostile },
      null,
      SECRET,
      [],
    ] as unknown[]) {
      const r = evaluateReleasePreflight(
        goodStaging, NOW, undefined, options as never,
      );
      assert.equal(ownerCheck(r)?.status, 'fail');
      assert.equal(ownerCheck(r)?.reasonCode, 'owner-decisions-malformed');
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  test('deterministic with supplied input; check ids unique', () => {
    const options = { ownerDecisions: summarizeOwnerDecisions(syntheticRegister(3)) };
    const a = evaluateReleasePreflight(goodStaging, NOW, undefined, options);
    const b = evaluateReleasePreflight({ ...goodStaging }, NOW, undefined, options);
    assert.deepEqual(a, b);
    assert.equal(new Set(a.checks.map((c) => c.id)).size, a.checks.length);
    assert.equal(a.counts.total, a.counts.pass + a.counts.fail + a.counts.blockedOwner);
  });
});

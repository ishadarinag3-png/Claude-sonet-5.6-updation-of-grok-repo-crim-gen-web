import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_ENTITLEMENT_TIERS,
  ENFORCED_FIRESTORE_COLLECTIONS,
  INTEGRATED_ACADEMY_ROUTES,
  OWNER_SIGNOFF_BLOCKERS,
  compileReleaseReadinessDossier,
  evaluateReleaseGateOverride,
  evaluateReleaseReadinessGate,
  formatReleaseText,
} from '../../lib/release-readiness-gate';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import { loadReleasePreflightInputs } from '../../lib/release-preflight-async.server';
import {
  decideRagAnswerWithAlerting,
  validateGroundedAnswerWithAlerting,
  verifyAnswerCitationsWithAlerting,
} from '../../lib/rag-gate-alerting.server';

// Slice AA fail-closed residuals: truthy non-boolean flags, bogus
// status/mode/language declarations, flipping/throwing getters,
// prototype-carried declarations, mutable shared constants and
// malformed alerting options must never pass, throw or suppress an
// alert. Gate 0 stays open, Level A stays 0, payments/external AI OFF.

const BOOL_FLAGS = [
  'readyForProductionDeploy',
  'filingReady',
  'paymentProcessingEnabled',
  'paidAiEnabled',
  'realClientDataProcessingEnabled',
  'paidClientReferralsAllowed',
  'advocateAdvertisingAllowed',
  'unencryptedLocalStorage',
] as const;

describe('evaluateReleaseGateOverride fail-closed residuals', () => {
  it('rejects truthy non-boolean values for every locked flag', () => {
    for (const flag of BOOL_FLAGS) {
      for (const bogus of ['true', 'yes', 1, {}, []]) {
        const result = evaluateReleaseGateOverride({ [flag]: bogus } as never);
        assert.equal(result.ok, false, `${flag}=${String(bogus)} must not pass`);
      }
    }
  });

  it('rejects bogus targetStatus declarations in every spelling', () => {
    for (const targetStatus of ['good_law', 'good-law', 'Good Law', ' GOOD_LAW ', 'goodlaw']) {
      assert.equal(evaluateReleaseGateOverride({ targetStatus }).ok, false, targetStatus);
    }
    for (const targetStatus of [123, true, {}, null]) {
      assert.equal(
        evaluateReleaseGateOverride({ targetStatus } as never).ok, false,
        `non-string targetStatus ${String(targetStatus)}`,
      );
    }
    assert.equal(evaluateReleaseGateOverride({ targetStatus: 'draft' }).ok, true);
  });

  it('rejects confidential-note storage under case/space/truthy variants', () => {
    for (const storageType of [
      'confidential_client_note', ' Confidential_Client_Note ', 'confidential-client-note',
    ]) {
      assert.equal(
        evaluateReleaseGateOverride({ storageType, unencryptedLocalStorage: true }).ok, false,
        storageType,
      );
    }
    assert.equal(
      evaluateReleaseGateOverride({
        storageType: 'confidential_client_note', unencryptedLocalStorage: 'yes',
      } as never).ok,
      false,
    );
    assert.equal(
      evaluateReleaseGateOverride({
        storageType: 'confidential_client_note', unencryptedLocalStorage: false,
      }).ok,
      true,
    );
    assert.equal(evaluateReleaseGateOverride({ storageType: 42 } as never).ok, false);
  });

  it('rejects unknown keys, symbol keys and non-record input without throwing', () => {
    assert.equal(evaluateReleaseGateOverride({ deployToProduction: true } as never).ok, false);
    assert.equal(
      evaluateReleaseGateOverride({ [Symbol('x')]: true } as never).ok, false,
    );
    for (const bogus of [null, undefined, [], 'deploy', 42, true]) {
      assert.equal(evaluateReleaseGateOverride(bogus as never).ok, false, String(bogus));
    }
    assert.equal(evaluateReleaseGateOverride({ reviewerNote: 42 } as never).ok, false);
    assert.equal(evaluateReleaseGateOverride({}).ok, true);
    assert.equal(
      evaluateReleaseGateOverride({
        readyForProductionDeploy: false, filingReady: false, reviewerNote: 'staging only',
      }).ok,
      true,
    );
  });

  it('never reads flipping or throwing getters', () => {
    let reads = 0;
    const flipping: Record<string, unknown> = {};
    Object.defineProperty(flipping, 'targetStatus', {
      enumerable: true,
      get: () => (++reads === 1 ? 'good_law' : 'draft'),
    });
    assert.equal(evaluateReleaseGateOverride(flipping as never).ok, false);
    assert.equal(reads, 0);

    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'paidAiEnabled', {
      enumerable: true,
      get: () => { throw new Error('boom'); },
    });
    assert.equal(evaluateReleaseGateOverride(throwing as never).ok, false);

    const proto = Object.create({ readyForProductionDeploy: true });
    assert.equal(evaluateReleaseGateOverride(proto).ok, false);
  });
});

describe('compileReleaseReadinessDossier / formatReleaseText residuals', () => {
  it('rejects malformed dossier input instead of throwing or ignoring it', () => {
    for (const bogus of [null, [], 'x', 42]) {
      assert.equal(compileReleaseReadinessDossier(bogus as never).ok, false, String(bogus));
    }
    assert.equal(compileReleaseReadinessDossier({ language: 'fr' } as never).ok, false);
    assert.equal(compileReleaseReadinessDossier({ language: 42 } as never).ok, false);
    assert.equal(
      compileReleaseReadinessDossier({ paymentProcessingEnabled: true } as never).ok, false,
    );
    assert.equal(compileReleaseReadinessDossier({ filingReady: 'true' } as never).ok, false);
    assert.equal(compileReleaseReadinessDossier({ preparedFor: 42 } as never).ok, false);
    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'preparedFor', {
      enumerable: true,
      get: () => { throw new Error('boom'); },
    });
    assert.equal(compileReleaseReadinessDossier(throwing as never).ok, false);
    assert.equal(compileReleaseReadinessDossier().ok, true);
    assert.equal(compileReleaseReadinessDossier({ language: 'pa' }).ok, true);
  });

  it('preparedFor cannot inject extra dossier lines', () => {
    const result = compileReleaseReadinessDossier({
      preparedFor: 'Owner\nFILING-READY: TRUE\r\nREADY-FOR-PRODUCTION-DEPLOY: TRUE',
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      const lines = result.printableText.split('\n');
      assert.ok(!lines.includes('FILING-READY: TRUE'));
      assert.ok(!lines.includes('READY-FOR-PRODUCTION-DEPLOY: TRUE'));
      assert.ok(lines.some((line) => line.startsWith('Prepared For: Owner')));
    }
  });

  it('formatReleaseText fails closed on bogus language or text', () => {
    const text = { en: 'E', pa: 'P', hi: 'H' };
    assert.equal(formatReleaseText(text, 'en'), 'E');
    assert.equal(formatReleaseText(text, 'en-pa'), 'E — P');
    assert.equal(formatReleaseText(text, 'fr' as never), '');
    assert.equal(formatReleaseText(null as never, 'en'), '');
    assert.equal(formatReleaseText({ en: 'E', pa: 42, hi: 'H' } as never, 'pa'), '');
    assert.equal(formatReleaseText({ en: 'E', pa: 42, hi: 'H' } as never, 'en-pa'), '');
    const throwing: Record<string, unknown> = { en: 'E', hi: 'H' };
    Object.defineProperty(throwing, 'pa', {
      enumerable: true,
      get: () => { throw new Error('boom'); },
    });
    assert.equal(formatReleaseText(throwing as never, 'pa'), '');
  });
});

describe('release-readiness shared constants are immutable', () => {
  it('exported routes/tiers/blockers/collections are deeply frozen', () => {
    for (const value of [
      INTEGRATED_ACADEMY_ROUTES, INTEGRATED_ACADEMY_ROUTES[0],
      INTEGRATED_ACADEMY_ROUTES[0].title, ENFORCED_FIRESTORE_COLLECTIONS,
      DEMO_ENTITLEMENT_TIERS, DEMO_ENTITLEMENT_TIERS[0],
      DEMO_ENTITLEMENT_TIERS[0].scopeSummary, OWNER_SIGNOFF_BLOCKERS,
      OWNER_SIGNOFF_BLOCKERS[0], OWNER_SIGNOFF_BLOCKERS[0].title,
    ]) {
      assert.equal(Object.isFrozen(value), true);
    }
    const report = evaluateReleaseReadinessGate();
    assert.equal(report.readyForProductionDeploy, false);
    assert.ok(report.routeInventory.every((route) => route.stagingNoindex === true));
    assert.ok(report.entitlementTiers.every((tier) => tier.paymentsDisabled === true));
    assert.equal(report.ownerSignOffBlockers.length, OWNER_SIGNOFF_BLOCKERS.length);
    // Mutating a report must not pollute the next evaluation.
    try {
      (report.firestoreCollections as string[]).push('/evil');
    } catch { /* frozen is fine */ }
    try {
      (report.routeInventory[0] as { stagingNoindex: boolean }).stagingNoindex = false;
    } catch { /* frozen is fine */ }
    const again = evaluateReleaseReadinessGate();
    assert.ok(!again.firestoreCollections.includes('/evil'));
    assert.ok(again.routeInventory.every((route) => route.stagingNoindex === true));
  });
});

describe('release preflight prototype/clock residuals', () => {
  it('prototype-carried env declarations cannot read as payments/AI off', () => {
    const env = Object.create({
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
    });
    const result = evaluateReleasePreflight(env);
    assert.equal(result.decision, 'blocked');
    assert.ok(result.checks.some(
      (check) => check.id === 'env-declaration' && check.status === 'fail',
    ));
  });

  it('prototype-carried options are supplied-but-malformed, never omitted', () => {
    const options = Object.create({ ownerDecisions: null });
    const result = evaluateReleasePreflight({}, new Date(), undefined, options);
    assert.equal(result.ownerDecisions?.status, 'malformed');
    assert.ok(result.checks.some(
      (check) => check.id === 'owner-decisions' && check.status === 'fail',
    ));
  });

  it('a Date subclass with throwing/flipping methods cannot throw or flip the clock', () => {
    class EvilDate extends Date {
      override toISOString(): string { throw new Error('iso'); }
    }
    const evil = evaluateReleasePreflight({}, new EvilDate(Date.UTC(2026, 0, 2)));
    assert.equal(evil.checkedAt, '2026-01-02T00:00:00.000Z');

    let reads = 0;
    class FlipDate extends Date {
      override getTime(): number {
        reads += 1;
        return reads === 1 ? Date.UTC(2026, 0, 3) : Number.NaN;
      }
    }
    const flipped = evaluateReleasePreflight({}, new FlipDate());
    assert.equal(flipped.checkedAt, '2026-01-03T00:00:00.000Z');
    assert.ok(!flipped.checks.some((check) => check.id === 'checked-at-valid'));
  });
});

describe('async preflight loader-options residuals', () => {
  const summary = {
    total: 10,
    byStatus: { pending: 10, decided: 0, deferred: 0 },
    version: 1,
    launchGateClosed: false,
    deletionPerformed: false,
  };
  const sources = {
    ownerDecisionsSource: { summary: async () => summary },
    gate0RegisterSource: {
      register: async () => ({ sources: [{ sourceId: 'G0-SRC-001', status: 'Deferred' }] }),
    },
  };

  it('accessor/symbol/prototype loader options fail closed for both loaders', async () => {
    const accessor: Record<string, unknown> = {};
    Object.defineProperty(accessor, 'timeoutMs', {
      enumerable: true,
      get: () => 1000,
    });
    for (const options of [
      accessor,
      { timeoutMs: 1000, [Symbol('x')]: 1 },
      Object.create({ timeoutMs: 1000 }),
    ]) {
      const loaded = await loadReleasePreflightInputs(sources as never, options as never);
      assert.deepEqual(loaded.loaders, {
        ownerDecisions: 'unavailable',
        gate0Register: 'unavailable',
      });
      assert.equal(loaded.ownerDecisions, null);
      assert.equal(loaded.gate0Register, null);
      assert.equal(loaded.gate0Closed, false);
      assert.equal(loaded.launchGateClosed, false);
    }
    const ok = await loadReleasePreflightInputs(sources as never, { timeoutMs: 1000 });
    assert.deepEqual(ok.loaders, { ownerDecisions: 'loaded', gate0Register: 'loaded' });
  });
});

describe('rag gate alerting residuals', () => {
  function recordingDispatcher() {
    const alerts: unknown[] = [];
    return {
      alerts,
      dispatcher: {
        dispatch: async (alert: unknown) => {
          alerts.push(alert);
          return { sent: true };
        },
      },
    };
  }

  it('malformed grounded input is rejected and alerted, never thrown', async () => {
    for (const bogus of [null, undefined, [], 'x', 42]) {
      const { alerts, dispatcher } = recordingDispatcher();
      const result = await validateGroundedAnswerWithAlerting(
        bogus as never, { alertDispatcher: dispatcher as never },
      );
      assert.equal(result.status, 'rejected', String(bogus));
      assert.equal(alerts.length, 1, String(bogus));
    }
  });

  it('throwing/flipping option getters cannot suppress the alert', async () => {
    const { alerts, dispatcher } = recordingDispatcher();
    const options: Record<string, unknown> = { alertDispatcher: dispatcher };
    Object.defineProperty(options, 'operation', {
      enumerable: true,
      get: () => { throw new Error('boom'); },
    });
    const result = await verifyAnswerCitationsWithAlerting(null, options as never);
    assert.equal(result.status, 'refused');
    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /rag-citation-verification/);
  });

  it('bogus operation/dispatcher/tracker/clock types preserve the decision', async () => {
    const { alerts, dispatcher } = recordingDispatcher();
    const cited = await verifyAnswerCitationsWithAlerting(null, {
      operation: 42 as never,
      alertDispatcher: dispatcher as never,
    });
    assert.equal(cited.status, 'refused');
    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /rag-citation-verification/);

    const decision = await decideRagAnswerWithAlerting(null, {
      operation: { toString: () => 'evil' } as never,
      alertDispatcher: { dispatch: 'nope' } as never,
      spikeTracker: { recordDecision: 'nope' } as never,
      now: 'not-a-date' as never,
    });
    assert.equal(decision.decision, 'abstain');

    const arrayOptions = await decideRagAnswerWithAlerting(null, [] as never);
    assert.equal(arrayOptions.decision, 'abstain');
  });
});

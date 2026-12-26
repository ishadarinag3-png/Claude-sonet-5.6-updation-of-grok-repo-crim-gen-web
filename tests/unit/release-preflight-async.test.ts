import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';
import {
  RELEASE_PREFLIGHT_ASYNC_POLICY,
  evaluateReleasePreflightAsync,
  loadReleasePreflightInputs,
} from '../../lib/release-preflight-async.server';

// Async release-preflight composition tests. Fixtures are synthetic:
// no owner decision is claimed to have been made by Babbu and no
// Gate 0 source is cleared. Loader failure or an absent source must
// fail closed (supplied-but-malformed), never be omitted and never
// report ready: Gate 0 stays open, Level A stays 0, payments /
// external AI / indexing stay OFF and rules stay undeployed.

const NOW = new Date('2026-12-26T00:00:00.000Z');
const SECRET = 'async-preflight-secret-never-echoed-321';
const SHA = 'd'.repeat(64);

const pendingSummary = {
  total: 10,
  byStatus: { pending: 10, decided: 0, deferred: 0 },
  version: 1,
  launchGateClosed: false,
  deletionPerformed: false,
};

const decidedSummary = {
  total: 10,
  byStatus: { pending: 0, decided: 10, deferred: 0 },
  version: 2,
  launchGateClosed: false,
  deletionPerformed: false,
};

const notClearedRegister = {
  sources: [
    { sourceId: 'G0-SRC-001', status: 'Blocked pending terms/reuse review' },
    { sourceId: 'G0-SRC-002', status: 'Deferred' },
  ],
};

function clearedSource(id: string): Record<string, unknown> {
  return {
    sourceId: id,
    status: GATE0_CLEARED_STATUS,
    evidence: {
      termsCaptureRef: `evidence/${SECRET}/terms-capture`,
      termsSha256: SHA,
      robotsTxtPosition: 'recorded: no disallow for the permitted method',
      capturedAt: '2026-12-26T02:40:00Z',
      capturedByRef: SECRET,
      simReviewRef: 'sim-review-ref-1',
      permittedMethod: 'manual',
      rateLimit: 'recorded: manual capture only, no automated rate',
      redistributionPosition: 'recorded position text',
      privacyDuties: 'recorded anonymisation duties text',
      writtenPermission: { required: true, reference: 'permission-ref-1' },
    },
    counselSignOffRef: SECRET,
    ownerSignOffRef: 'owner-signoff-ref-1',
  };
}

const allClearedRegister = { sources: [clearedSource('G0-SRC-001')] };

function ownerSource(summary: unknown = pendingSummary) {
  return { summary: async () => summary };
}

function gate0Source(register: unknown = notClearedRegister) {
  return { register: async () => register };
}

function assertNeverReady(result: Awaited<ReturnType<typeof evaluateReleasePreflightAsync>>) {
  assert.equal(result.decision, 'blocked');
  assert.equal(result.deploymentAuthorized, false);
  assert.equal(result.commercialReady, false);
  assert.equal(result.gate0Closed, false);
  assert.equal(result.launchGateClosed, false);
  assert.equal(result.launchReady, false);
  assert.equal(result.gate0, 'open');
  assert.equal(result.levelACount, 0);
  assert.equal(result.preflight.decision, 'blocked');
  assert.equal(result.preflight.deploymentPerformed, false);
  assert.equal(result.preflight.deploymentAuthorized, false);
  assert.equal(result.preflight.commercialReady, false);
  assert.equal(result.preflight.gates.gate0SourceLegality, 'open');
  assert.equal(result.preflight.gates.levelAVerifiedJudgments, 0);
  const text = JSON.stringify(result);
  assert.equal(text.includes(SECRET), false);
  assert.equal(text.includes(SHA), false);
  assert.equal(text.includes('G0-SRC-'), false);
}

describe('async release preflight composition', () => {
  it('policy is interface-only and enables nothing', () => {
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.mode, 'interface');
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.liveBackendWired, false);
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.routeWired, false);
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.gate0Closed, false);
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.launchGateClosed, false);
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.deploymentAuthorized, false);
    assert.equal(RELEASE_PREFLIGHT_ASYNC_POLICY.commercialReady, false);
    assert.ok(Object.isFrozen(RELEASE_PREFLIGHT_ASYNC_POLICY));
  });

  it('loads both inputs and reports pending owner + gate0-open, blocked', async () => {
    const result = await evaluateReleasePreflightAsync(
      { ownerDecisionsSource: ownerSource(), gate0RegisterSource: gate0Source() },
      {},
      NOW,
    );
    assert.equal(result.loaders.ownerDecisions, 'loaded');
    assert.equal(result.loaders.gate0Register, 'loaded');
    assert.equal(result.preflight.ownerDecisions?.status, 'pending');
    assert.deepEqual(result.preflight.ownerDecisions?.counts, {
      total: 10, pending: 10, decided: 0, deferred: 0, owed: 10,
    });
    assert.equal(result.preflight.gate0Register?.status, 'gate0-open');
    assert.equal(result.preflight.gate0Register?.gate0Closed, false);
    assert.ok(result.preflight.checks.some(
      (c) => c.id === 'owner-decisions' && c.status === 'blocked-owner',
    ));
    assert.ok(result.preflight.checks.some(
      (c) => c.id === 'gate0-register' && c.status === 'blocked-owner',
    ));
    assert.equal(result.preflight.gates.payments, 'off');
    assert.equal(result.preflight.gates.externalAi, 'off');
    assert.equal(result.preflight.gates.indexing, 'off');
    assertNeverReady(result);
  });

  it('all-decided + all-cleared-claimed still closes nothing', async () => {
    const result = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: ownerSource(decidedSummary),
        gate0RegisterSource: gate0Source(allClearedRegister),
      },
      {},
      NOW,
    );
    assert.equal(result.loaders.ownerDecisions, 'loaded');
    assert.equal(result.loaders.gate0Register, 'loaded');
    assert.equal(result.preflight.ownerDecisions?.status, 'decided');
    assert.equal(
      result.preflight.gate0Register?.status,
      'all-cleared-claimed-validator-only',
    );
    assert.ok(result.preflight.checks.some(
      (c) => c.id === 'gate0-register' && c.status === 'blocked-owner',
    ));
    assertNeverReady(result);
  });

  it('absent sources fail closed as supplied-malformed, never omitted', async () => {
    for (const sources of [undefined, null, {}, {
      ownerDecisionsSource: null, gate0RegisterSource: undefined,
    }]) {
      const result = await evaluateReleasePreflightAsync(sources as never, {}, NOW);
      assert.equal(result.loaders.ownerDecisions, 'unavailable');
      assert.equal(result.loaders.gate0Register, 'unavailable');
      assert.equal(result.preflight.ownerDecisions?.status, 'malformed');
      assert.equal(result.preflight.gate0Register?.status, 'malformed');
      assert.ok(result.preflight.checks.some(
        (c) => c.id === 'owner-decisions' && c.status === 'fail',
      ));
      assert.ok(result.preflight.checks.some(
        (c) => c.id === 'gate0-register' && c.status === 'fail',
      ));
      assertNeverReady(result);
    }
  });

  it('one loader failing does not stop or weaken the other', async () => {
    const ownerDown = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: { summary: async () => { throw new Error(SECRET); } },
        gate0RegisterSource: gate0Source(),
      },
      {},
      NOW,
    );
    assert.equal(ownerDown.loaders.ownerDecisions, 'unavailable');
    assert.equal(ownerDown.loaders.gate0Register, 'loaded');
    assert.equal(ownerDown.preflight.ownerDecisions?.status, 'malformed');
    assert.equal(ownerDown.preflight.gate0Register?.status, 'gate0-open');
    assertNeverReady(ownerDown);

    const gate0Down = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: ownerSource(),
        gate0RegisterSource: { register: async () => { throw new Error(SECRET); } },
      },
      {},
      NOW,
    );
    assert.equal(gate0Down.loaders.ownerDecisions, 'loaded');
    assert.equal(gate0Down.loaders.gate0Register, 'unavailable');
    assert.equal(gate0Down.preflight.ownerDecisions?.status, 'pending');
    assert.equal(gate0Down.preflight.gate0Register?.status, 'malformed');
    assertNeverReady(gate0Down);
  });

  it('malformed loaded state from either source fails its check closed', async () => {
    const result = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: ownerSource({ ...decidedSummary, launchGateClosed: true }),
        gate0RegisterSource: gate0Source({ sources: [], note: SECRET }),
      },
      {},
      NOW,
    );
    assert.equal(result.loaders.ownerDecisions, 'malformed');
    assert.equal(result.loaders.gate0Register, 'malformed');
    assert.equal(result.preflight.ownerDecisions?.status, 'malformed');
    assert.equal(result.preflight.gate0Register?.status, 'malformed');
    assertNeverReady(result);
  });

  it('starts both loaders before awaiting either (parallel)', async () => {
    const started: string[] = [];
    let releaseOwner!: () => void;
    let releaseGate0!: () => void;
    const ownerGate = new Promise<void>((resolve) => { releaseOwner = resolve; });
    const gate0Gate = new Promise<void>((resolve) => { releaseGate0 = resolve; });
    const pending = loadReleasePreflightInputs({
      ownerDecisionsSource: {
        summary: async () => { started.push('owner'); await ownerGate; return pendingSummary; },
      },
      gate0RegisterSource: {
        register: async () => { started.push('gate0'); await gate0Gate; return notClearedRegister; },
      },
    });
    // Both loaders must have started while neither has resolved.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual([...started].sort(), ['gate0', 'owner']);
    releaseGate0();
    releaseOwner();
    const inputs = await pending;
    assert.equal(inputs.loaders.ownerDecisions, 'loaded');
    assert.equal(inputs.loaders.gate0Register, 'loaded');
    assert.notEqual(inputs.ownerDecisions, null);
    assert.notEqual(inputs.gate0Register, null);
    assert.equal(inputs.gate0Closed, false);
    assert.equal(inputs.launchGateClosed, false);
  });

  it('loadReleasePreflightInputs never yields undefined inputs', async () => {
    const inputs = await loadReleasePreflightInputs(undefined as never);
    assert.equal(inputs.ownerDecisions, null);
    assert.equal(inputs.gate0Register, null);
    assert.equal(inputs.loaders.ownerDecisions, 'unavailable');
    assert.equal(inputs.loaders.gate0Register, 'unavailable');
  });

  it('refuses caller overrides and unknown extra options', async () => {
    const sources = {
      ownerDecisionsSource: ownerSource(decidedSummary),
      gate0RegisterSource: gate0Source(allClearedRegister),
    };
    const ownerOverride = await evaluateReleasePreflightAsync(
      sources, {}, NOW, undefined,
      { ownerDecisions: { total: 10, byStatus: { pending: 0, decided: 10, deferred: 0 }, launchGateClosed: false } },
    );
    assert.equal(ownerOverride.preflight.ownerDecisions?.status, 'malformed');
    assert.equal(
      ownerOverride.preflight.gate0Register?.status,
      'all-cleared-claimed-validator-only',
    );
    assertNeverReady(ownerOverride);

    const gate0Override = await evaluateReleasePreflightAsync(
      sources, {}, NOW, undefined, { gate0Register: allClearedRegister },
    );
    assert.equal(gate0Override.preflight.gate0Register?.status, 'malformed');
    assert.equal(gate0Override.preflight.ownerDecisions?.status, 'decided');
    assertNeverReady(gate0Override);

    for (const extra of [{ note: SECRET }, 'nope', null]) {
      const result = await evaluateReleasePreflightAsync(
        sources, {}, NOW, undefined, extra as never,
      );
      assert.equal(result.preflight.ownerDecisions?.status, 'malformed');
      assert.equal(result.preflight.gate0Register?.status, 'malformed');
      assertNeverReady(result);
    }
  });

  it('hostile source getters fail closed without throwing', async () => {
    const hostile = {
      get ownerDecisionsSource(): never { throw new Error(SECRET); },
      gate0RegisterSource: gate0Source(),
    };
    const result = await evaluateReleasePreflightAsync(hostile as never, {}, NOW);
    assert.equal(result.loaders.ownerDecisions, 'unavailable');
    assert.equal(result.loaders.gate0Register, 'loaded');
    assert.equal(result.preflight.ownerDecisions?.status, 'malformed');
    assert.equal(result.preflight.gate0Register?.status, 'gate0-open');
    assertNeverReady(result);
  });

  it('live-mode env requests stay blocked, never enabled', async () => {
    const result = await evaluateReleasePreflightAsync(
      {
        ownerDecisionsSource: ownerSource(decidedSummary),
        gate0RegisterSource: gate0Source(allClearedRegister),
      },
      {
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_SEO_INDEXING_APPROVED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      NOW,
    );
    assertNeverReady(result);
    assert.notEqual(result.preflight.gates.payments, 'on');
    assert.notEqual(result.preflight.gates.externalAi, 'on');
    assert.notEqual(result.preflight.gates.indexing, 'on');
  });
});

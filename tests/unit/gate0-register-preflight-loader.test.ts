import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import {
  GATE0_REGISTER_PREFLIGHT_LOADER_POLICY,
  evaluateReleasePreflightWithGate0Register,
  loadGate0RegisterPreflightInput,
} from '../../lib/gate0-register-preflight-loader.server';

// Async Gate 0 register loader composition tests. Fixtures are
// synthetic with opaque source ids: no real source is named, no
// source is cleared, and no loaded state — even a valid
// all-cleared-claimed record — closes Gate 0 or any launch gate.
// Gate 0 stays open, Level A stays 0, payments/external AI/indexing
// stay OFF and Firestore rules stay undeployed.

const NOW = new Date('2026-12-26T00:00:00.000Z');
const SECRET = 'gate0-loader-secret-never-echoed-789';
const SHA = 'c'.repeat(64);

function completeEvidence(): Record<string, unknown> {
  return {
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
  };
}

function clearedSource(id: string): Record<string, unknown> {
  return {
    sourceId: id,
    status: GATE0_CLEARED_STATUS,
    evidence: completeEvidence(),
    counselSignOffRef: SECRET,
    ownerSignOffRef: 'owner-signoff-ref-1',
  };
}

const notClearedRegister = {
  sources: [
    { sourceId: 'G0-SRC-001', status: 'Blocked pending terms/reuse review' },
    { sourceId: 'G0-SRC-002', status: 'Deferred' },
    { sourceId: 'G0-SRC-003', status: 'Not started' },
  ],
};

const allClearedRegister = {
  sources: [clearedSource('G0-SRC-001'), clearedSource('G0-SRC-002')],
};

function gate0Summary(result: unknown): Record<string, unknown> {
  return (result as Record<string, unknown>).gate0Register as Record<
    string,
    unknown
  >;
}

function assertNoEcho(value: unknown): void {
  const text = JSON.stringify(value);
  assert.equal(text.includes(SECRET), false);
  assert.equal(text.includes(SHA), false);
  assert.equal(text.includes('G0-SRC-'), false);
}

describe('gate0 register preflight loader', () => {
  it('policy is interface-only and never closes a gate', () => {
    assert.equal(GATE0_REGISTER_PREFLIGHT_LOADER_POLICY.mode, 'interface');
    assert.equal(GATE0_REGISTER_PREFLIGHT_LOADER_POLICY.liveBackendWired, false);
    assert.equal(GATE0_REGISTER_PREFLIGHT_LOADER_POLICY.routeWired, false);
    assert.equal(GATE0_REGISTER_PREFLIGHT_LOADER_POLICY.gate0Closed, false);
    assert.equal(GATE0_REGISTER_PREFLIGHT_LOADER_POLICY.launchGateClosed, false);
  });

  it('loads a valid not-cleared register into preflight as gate0-open', async () => {
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => notClearedRegister,
    });
    assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.gate0Closed, false);
    assert.equal(loaded.launchGateClosed, false);
    assert.notEqual(loaded.gate0Register, null);
    assert.notEqual(loaded.gate0Register, undefined);

    const result = await evaluateReleasePreflightWithGate0Register(
      { register: async () => notClearedRegister },
      {},
      NOW,
    );
    const summary = gate0Summary(result);
    assert.equal(summary.supplied, true);
    assert.equal(summary.valid, true);
    assert.equal(summary.status, 'gate0-open');
    assert.deepEqual(summary.counts, {
      total: 3,
      clearedClaimed: 0,
      notCleared: 3,
      withCompleteEvidence: 0,
      withCounselSignOff: 0,
      reasons: 0,
    });
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchGateClosed, false);
    assert.equal(summary.gate0, 'open');
    assert.equal(summary.levelACount, 0);
    assert.equal(result.decision, 'blocked');
    assert.equal(result.deploymentAuthorized, false);
    assertNoEcho(result);
  });

  it('all-cleared-claimed input still closes nothing (validator-only)', async () => {
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => allClearedRegister,
    });
    assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.gate0Closed, false);
    assert.equal(loaded.launchGateClosed, false);

    const result = await evaluateReleasePreflightWithGate0Register(
      { register: async () => allClearedRegister },
      {},
      NOW,
    );
    const summary = gate0Summary(result);
    assert.equal(summary.valid, true);
    assert.equal(summary.status, 'all-cleared-claimed-validator-only');
    assert.deepEqual(summary.counts, {
      total: 2,
      clearedClaimed: 2,
      notCleared: 0,
      withCompleteEvidence: 2,
      withCounselSignOff: 2,
      reasons: 0,
    });
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchReady, false);
    assert.equal(summary.launchGateClosed, false);
    assert.equal(result.decision, 'blocked');
    assert.equal(result.commercialReady, false);
    assert.equal(result.gates.gate0SourceLegality, 'open');
    assert.equal(result.gates.levelAVerifiedJudgments, 0);
    assert.equal(result.gates.payments, 'off');
    assert.equal(result.gates.externalAi, 'off');
    assertNoEcho(result);
  });

  it('supplies a frozen clone: later source mutation cannot change it', async () => {
    const mutable = {
      sources: [{ sourceId: 'G0-SRC-001', status: 'Deferred' }],
    };
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => mutable,
    });
    assert.equal(loaded.status, 'loaded');
    mutable.sources[0].status = GATE0_CLEARED_STATUS;
    const supplied = loaded.gate0Register as {
      sources: { status: string }[];
    };
    assert.equal(supplied.sources[0].status, 'Deferred');
    assert.ok(Object.isFrozen(supplied));
    assert.ok(Object.isFrozen(supplied.sources));
    assert.ok(Object.isFrozen(supplied.sources[0]));
    assert.ok(Object.isFrozen(loaded));
  });

  it('fails closed as supplied-malformed null when the source throws', async () => {
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => {
        throw new Error(SECRET);
      },
    });
    assert.equal(loaded.status, 'unavailable');
    assert.equal(loaded.gate0Register, null);
    assert.equal(loaded.gate0Closed, false);
    assert.equal(loaded.launchGateClosed, false);
    assertNoEcho(loaded);

    const result = await evaluateReleasePreflightWithGate0Register(
      {
        register: async () => {
          throw new Error(SECRET);
        },
      },
      {},
      NOW,
    );
    const summary = gate0Summary(result);
    assert.equal(summary.supplied, true);
    assert.equal(summary.valid, false);
    assert.equal(summary.status, 'malformed');
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchGateClosed, false);
    assert.ok(
      result.checks.some(
        (c) => c.id === 'gate0-register' && c.status === 'fail',
      ),
    );
    assertNoEcho(result);
  });

  it('missing or non-function source is unavailable, never omitted', async () => {
    for (const source of [undefined, null, {}, { register: 'nope' }]) {
      const loaded = await loadGate0RegisterPreflightInput(
        source as never,
      );
      assert.equal(loaded.status, 'unavailable');
      assert.equal(loaded.gate0Register, null);
    }
  });

  it('corrupt or inconsistent register state becomes malformed null', async () => {
    const corrupt: unknown[] = [
      null,
      'register',
      {},
      { sources: [] },
      { sources: [{ sourceId: 'G0-SRC-001', status: 'Cleared' }] },
      {
        sources: [
          { sourceId: 'G0-SRC-001', status: 'Deferred', note: SECRET },
        ],
      },
      { sources: [{ sourceId: SECRET, status: 'Not-a-status' }] },
      { sources: notClearedRegister.sources, gate0Closed: true },
    ];
    for (const state of corrupt) {
      const loaded = await loadGate0RegisterPreflightInput({
        register: async () => state,
      });
      assert.equal(loaded.status, 'malformed');
      assert.equal(loaded.gate0Register, null);
      assert.equal(loaded.gate0Closed, false);
      assert.equal(loaded.launchGateClosed, false);
      assertNoEcho(loaded);
    }
    const result = await evaluateReleasePreflightWithGate0Register(
      { register: async () => ({ sources: [] }) },
      {},
      NOW,
    );
    assert.equal(gate0Summary(result).status, 'malformed');
    assertNoEcho(result);
  });

  it('hostile getters that change value after validation fail closed', async () => {
    let reads = 0;
    const hostile = {
      get sources() {
        reads += 1;
        return reads === 1
          ? [{ sourceId: 'G0-SRC-001', status: 'Deferred' }]
          : [{ sourceId: 'G0-SRC-001', status: GATE0_CLEARED_STATUS }];
      },
    };
    const loaded = await loadGate0RegisterPreflightInput({
      register: async () => hostile,
    });
    assert.equal(loaded.status, 'malformed');
    assert.equal(loaded.gate0Register, null);
    assertNoEcho(loaded);
  });

  it('refuses a caller-supplied gate0Register override', async () => {
    const result = await evaluateReleasePreflightWithGate0Register(
      { register: async () => notClearedRegister },
      {},
      NOW,
      undefined,
      { gate0Register: allClearedRegister },
    );
    const summary = gate0Summary(result);
    assert.equal(summary.supplied, true);
    assert.equal(summary.valid, false);
    assert.equal(summary.status, 'malformed');
    assert.equal(summary.gate0Closed, false);
    assert.equal(summary.launchGateClosed, false);
    assertNoEcho(result);
  });

  it('passes through a caller ownerDecisions input alongside the loader', async () => {
    const result = await evaluateReleasePreflightWithGate0Register(
      { register: async () => notClearedRegister },
      {},
      NOW,
      undefined,
      {
        ownerDecisions: {
          total: 10,
          byStatus: { pending: 10, decided: 0, deferred: 0 },
          launchGateClosed: false,
        },
      },
    );
    assert.equal(gate0Summary(result).status, 'gate0-open');
    const owner = (result as unknown as Record<string, unknown>)
      .ownerDecisions as Record<string, unknown>;
    assert.equal(owner.status, 'pending');
    assertNoEcho(result);
  });

  it('absent loader leaves preflight output byte-identical', () => {
    const baseline = evaluateReleasePreflight({}, NOW);
    for (const options of [
      undefined,
      {},
      { gate0Register: undefined },
      { ownerDecisions: undefined, gate0Register: undefined },
    ]) {
      const result = evaluateReleasePreflight({}, NOW, undefined, options);
      assert.equal(JSON.stringify(result), JSON.stringify(baseline));
      assert.equal('gate0Register' in result, false);
    }
  });
});

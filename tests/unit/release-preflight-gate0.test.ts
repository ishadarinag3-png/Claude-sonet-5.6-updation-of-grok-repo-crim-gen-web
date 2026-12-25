import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';
import { GATE0_CLEARED_STATUS } from '../../lib/gate0-register.server';

// Gate 0 register wiring into release preflight. Every fixture is
// synthetic with opaque source ids: no real source is named, no source
// is cleared, and no supplied record — even a valid all-cleared-claimed
// one — closes Gate 0, because the validator checks shape/consistency
// only. Gate 0 stays open, Level A stays 0, payments/external AI stay
// OFF, Firestore rules stay undeployed and deployment stays
// unauthorised.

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

const SECRET = 'gate0-secret-never-echoed-123';
const SHA = 'b'.repeat(64);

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

function gate0Check(r: ReturnType<typeof evaluateReleasePreflight>) {
  return r.checks.find((c) => c.id === 'gate0-register');
}

function assertGateStaysOpen(r: ReturnType<typeof evaluateReleasePreflight>) {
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
  assert.ok(r.reasonCodes.includes('gate0-open'));
  assert.ok(r.reasonCodes.includes('owner-deployment-approval-required'));
  const text = JSON.stringify(r);
  assert.ok(!text.includes(SECRET));
  assert.ok(!text.includes(SHA));
  assert.ok(!text.includes('G0-SRC-'));
}

describe('release preflight Gate 0 register input (optional, fail-closed)', () => {
  test('absent input: output byte-identical to existing behaviour', () => {
    const baseline = evaluateReleasePreflight(goodStaging, NOW);
    for (const options of [
      undefined,
      {},
      { gate0Register: undefined },
      { ownerDecisions: undefined, gate0Register: undefined },
    ]) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, options);
      assert.equal(JSON.stringify(r), JSON.stringify(baseline));
      assert.ok(!('gate0Register' in r));
      assert.equal(gate0Check(r), undefined);
    }
    assert.equal(baseline.counts.fail, 0);
    assert.equal(baseline.decision, 'blocked');
  });

  test('valid but not cleared: blocked-owner as gate0-open, counts only', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      gate0Register: notClearedRegister,
    });
    assert.deepEqual(gate0Check(r), {
      id: 'gate0-register',
      status: 'blocked-owner',
      reasonCode: 'gate0-register-gate0-open',
    });
    assert.ok(r.reasonCodes.includes('gate0-register-gate0-open'));
    assert.equal(r.gate0Register?.supplied, true);
    assert.equal(r.gate0Register?.valid, true);
    assert.equal(r.gate0Register?.status, 'gate0-open');
    assert.deepEqual(r.gate0Register?.counts, {
      total: 3,
      clearedClaimed: 0,
      notCleared: 3,
      withCompleteEvidence: 0,
      withCounselSignOff: 0,
      reasons: 0,
    });
    assert.equal(r.gate0Register?.gate0Closed, false);
    assert.equal(r.gate0Register?.launchReady, false);
    assert.equal(r.gate0Register?.launchGateClosed, false);
    assert.equal(r.gate0Register?.gate0, 'open');
    assert.equal(r.gate0Register?.levelACount, 0);
    assert.ok(Object.isFrozen(r.gate0Register));
    assert.ok(Object.isFrozen(r.gate0Register?.counts));
    assert.ok(!('ownerDecisions' in r));
    assert.equal(r.counts.fail, 0);
    assertGateStaysOpen(r);
  });

  test('valid mixed cleared + blocked still blocks as gate0-open', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      gate0Register: {
        sources: [
          clearedSource('G0-SRC-001'),
          { sourceId: 'G0-SRC-002', status: 'Blocked pending terms review' },
        ],
      },
    });
    assert.deepEqual(gate0Check(r), {
      id: 'gate0-register',
      status: 'blocked-owner',
      reasonCode: 'gate0-register-gate0-open',
    });
    assert.equal(r.gate0Register?.status, 'gate0-open');
    assert.equal(r.gate0Register?.counts.total, 2);
    assert.equal(r.gate0Register?.counts.clearedClaimed, 1);
    assert.equal(r.gate0Register?.counts.notCleared, 1);
    assert.equal(r.gate0Register?.counts.withCompleteEvidence, 1);
    assert.equal(r.gate0Register?.counts.withCounselSignOff, 1);
    assertGateStaysOpen(r);
  });

  test('all-cleared-claimed valid record never closes the gate (validator-only)', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      gate0Register: allClearedRegister,
    });
    // The validator proves shape/consistency only: this check can
    // never pass, and no gate closes on a supplied record.
    assert.deepEqual(gate0Check(r), {
      id: 'gate0-register',
      status: 'blocked-owner',
      reasonCode: 'gate0-register-all-cleared-claimed-validator-only',
    });
    assert.equal(r.gate0Register?.valid, true);
    assert.equal(r.gate0Register?.status, 'all-cleared-claimed-validator-only');
    assert.deepEqual(r.gate0Register?.counts, {
      total: 2,
      clearedClaimed: 2,
      notCleared: 0,
      withCompleteEvidence: 2,
      withCounselSignOff: 2,
      reasons: 0,
    });
    assert.equal(r.gate0Register?.gate0Closed, false);
    assert.equal(r.gate0Register?.launchReady, false);
    assert.equal(r.gate0Register?.launchGateClosed, false);
    assert.equal(r.gate0Register?.gate0, 'open');
    assert.equal(r.gate0Register?.levelACount, 0);
    assert.equal(r.counts.fail, 0);
    assert.ok(r.counts.blockedOwner >= 3);
    assertGateStaysOpen(r);
  });

  test('malformed or invalid supplied input fails that check closed, never echoes', () => {
    const clearedNoEvidence = clearedSource('G0-SRC-001');
    delete clearedNoEvidence.evidence;
    const clearedTbd = clearedSource('G0-SRC-001');
    (clearedTbd.evidence as Record<string, unknown>).termsCaptureRef = 'TBD';
    const malformed: unknown[] = [
      null,
      SECRET,
      42,
      true,
      [],
      {},
      { sources: [] },
      { sources: 'nope' },
      { sources: [{ sourceId: 'G0-SRC-001', status: SECRET }] },
      { sources: [clearedNoEvidence] },
      { sources: [clearedTbd] },
      // Duplicate source ids.
      {
        sources: [
          { sourceId: 'G0-SRC-001', status: 'Deferred' },
          { sourceId: 'G0-SRC-001', status: 'Deferred' },
        ],
      },
      // A gate-closure claim in the record is an unknown field.
      { sources: notClearedRegister.sources, gate0Closed: true },
      { sources: notClearedRegister.sources, launchReady: true },
    ];
    for (const input of malformed) {
      const r = evaluateReleasePreflight(goodStaging, NOW, undefined, {
        gate0Register: input,
      });
      assert.deepEqual(gate0Check(r), {
        id: 'gate0-register',
        status: 'fail',
        reasonCode: 'gate0-register-malformed',
      }, JSON.stringify(input)?.slice(0, 80));
      assert.equal(r.gate0Register?.supplied, true);
      assert.equal(r.gate0Register?.valid, false);
      assert.equal(r.gate0Register?.status, 'malformed');
      assert.ok((r.gate0Register?.counts.reasons ?? 0) >= 1);
      assert.equal(r.gate0Register?.gate0Closed, false);
      assert.equal(r.gate0Register?.launchReady, false);
      assert.ok(r.counts.fail >= 1);
      assertGateStaysOpen(r);
    }
  });

  test('unknown option keys still fail closed', () => {
    // Supplied Gate 0 input alongside an unknown key: the whole
    // options object is malformed, so the Gate 0 check fails closed
    // even though the record itself would have validated.
    const withGate0 = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      gate0Register: allClearedRegister,
      bogus: SECRET,
    } as never);
    assert.deepEqual(gate0Check(withGate0), {
      id: 'gate0-register',
      status: 'fail',
      reasonCode: 'gate0-register-malformed',
    });
    assert.equal(withGate0.gate0Register?.status, 'malformed');
    assert.ok(!('ownerDecisions' in withGate0));
    assertGateStaysOpen(withGate0);

    // Both inputs supplied alongside an unknown key: both fail closed.
    const withBoth = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      ownerDecisions: {
        total: 10,
        byStatus: { pending: 0, decided: 10, deferred: 0 },
        launchGateClosed: false,
      },
      gate0Register: allClearedRegister,
      bogus: SECRET,
    } as never);
    assert.equal(
      withBoth.checks.find((c) => c.id === 'owner-decisions')?.status,
      'fail',
    );
    assert.equal(gate0Check(withBoth)?.status, 'fail');
    assertGateStaysOpen(withBoth);

    // Unknown key alone keeps the existing behaviour exactly:
    // owner-decisions malformed, and no Gate 0 check or summary.
    const unknownOnly = evaluateReleasePreflight(goodStaging, NOW, undefined, {
      bogus: SECRET,
    } as never);
    assert.equal(
      unknownOnly.checks.find((c) => c.id === 'owner-decisions')?.reasonCode,
      'owner-decisions-malformed',
    );
    assert.ok(!('gate0Register' in unknownOnly));
    assert.equal(gate0Check(unknownOnly), undefined);
    assertGateStaysOpen(unknownOnly);
  });

  test('throwing getters fail closed without throwing or echoing', () => {
    const hostileRecord = {};
    Object.defineProperty(hostileRecord, 'sources', {
      enumerable: true,
      get() {
        throw new Error(SECRET);
      },
    });
    const hostileOptions = {};
    Object.defineProperty(hostileOptions, 'gate0Register', {
      enumerable: true,
      get() {
        throw new Error(SECRET);
      },
    });
    for (const options of [
      { gate0Register: hostileRecord },
      hostileOptions,
    ] as unknown[]) {
      const r = evaluateReleasePreflight(
        goodStaging, NOW, undefined, options as never,
      );
      assert.deepEqual(gate0Check(r), {
        id: 'gate0-register',
        status: 'fail',
        reasonCode: 'gate0-register-malformed',
      });
      assert.equal(r.gate0Register?.status, 'malformed');
      assertGateStaysOpen(r);
    }
  });

  test('owner decisions and Gate 0 register compose; ids unique, counts reconcile', () => {
    const options = {
      ownerDecisions: {
        total: 10,
        byStatus: { pending: 10, decided: 0, deferred: 0 },
        launchGateClosed: false,
      },
      gate0Register: notClearedRegister,
    };
    const a = evaluateReleasePreflight(goodStaging, NOW, undefined, options);
    const b = evaluateReleasePreflight({ ...goodStaging }, NOW, undefined, options);
    assert.deepEqual(a, b);
    assert.equal(
      a.checks.find((c) => c.id === 'owner-decisions')?.status,
      'blocked-owner',
    );
    assert.equal(gate0Check(a)?.status, 'blocked-owner');
    assert.equal(new Set(a.checks.map((c) => c.id)).size, a.checks.length);
    assert.equal(a.counts.total, a.counts.pass + a.counts.fail + a.counts.blockedOwner);
    assertGateStaysOpen(a);
  });
});

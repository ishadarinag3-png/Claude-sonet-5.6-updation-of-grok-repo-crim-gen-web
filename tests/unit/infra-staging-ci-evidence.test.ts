import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStagingReadiness } from '../../lib/staging-readiness.server';
import {
  CI_EVIDENCE_REQUIRED_MARKERS,
  CI_EVIDENCE_REQUIRED_STEPS,
} from '../../lib/ci-evidence.server';

// Interface-only wiring tests. Every evidence fixture below is synthetic:
// no green CI/emulator run is claimed to have happened, Firestore rules
// remain undeployed, Gate 0 remains open and Level A remains 0. A
// valid-shaped record passing this one staging check is not real proof.

const HEAD = '38090b40fdbb60926855b7c8036e2529efc7a329';
const NOW = new Date('2026-12-26T03:00:00Z');
const MAX_AGE_MS = 60 * 60 * 1000;
const RUN_ID = '987654321';
const RUN_URL = 'https://example.invalid/actions/runs/987654321';

const goodStaging = {
  NODE_ENV: 'production',
  CLPA_DEPLOYMENT_ENV: 'staging',
  APP_URL: 'https://staging.example.invalid',
  NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
  NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
  CLPA_COMMERCIAL_MODE: 'preview',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_HTTPS_PRODUCTION: 'true',
  CLPA_TRUST_PROXY_HEADERS: 'false',
  CLPA_OWNER_UID: 'owner-uid-not-echoed',
  CLPA_OBSERVABILITY_PROVIDER: 'off',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
};

function validRecord(): Record<string, unknown> {
  return {
    commitSha: HEAD,
    workflowName: 'clpav4 quality gates',
    runId: RUN_ID,
    runUrl: RUN_URL,
    startedAt: '2026-12-26T02:40:00Z',
    completedAt: '2026-12-26T02:55:00Z',
    jobs: [
      {
        name: 'baseline',
        conclusion: 'success',
        steps: CI_EVIDENCE_REQUIRED_STEPS.map((name) => ({ name, conclusion: 'success' })),
      },
    ],
    rulesSuite: { pass: 42, fail: 0, skipped: 0 },
    markers: [...CI_EVIDENCE_REQUIRED_MARKERS],
  };
}

function withEvidence(record: unknown, expectations: Record<string, unknown> = {}) {
  return evaluateStagingReadiness(goodStaging, NOW, {
    ciEvidence: {
      record,
      expectations: {
        expectedHeadSha: HEAD,
        now: NOW.toISOString(),
        maxAgeMs: MAX_AGE_MS,
        ...expectations,
      },
    },
  } as never);
}

function proofCheck(r: ReturnType<typeof evaluateStagingReadiness>) {
  const check = r.checklist.find((c) => c.id === 'firestore-rules-emulator-proof');
  assert.ok(check, 'firestore-rules-emulator-proof check present');
  return check;
}

function assertNoEcho(r: unknown) {
  const json = JSON.stringify(r);
  assert.ok(!json.includes(RUN_ID), 'run id not echoed');
  assert.ok(!json.includes(RUN_URL), 'run url not echoed');
  assert.ok(!json.includes(HEAD), 'head sha not echoed');
  assert.ok(!json.includes('owner-uid-not-echoed'), 'owner uid not echoed');
}

describe('staging readiness CI/emulator evidence input (optional, interface only)', () => {
  test('absent evidence input leaves existing behaviour unchanged', () => {
    const absent = evaluateStagingReadiness(goodStaging, NOW);
    const emptyOptions = evaluateStagingReadiness(goodStaging, NOW, {});
    const undefinedEvidence = evaluateStagingReadiness(goodStaging, NOW, { ciEvidence: undefined });
    assert.deepEqual(emptyOptions, absent);
    assert.deepEqual(undefinedEvidence, absent);
    assert.equal(absent.configReady, true);
    assert.equal(proofCheck(absent).status, 'blocked-owner');
    assert.equal(absent.deploymentAuthorized, false);
    assert.equal(absent.commercialReady, false);
  });

  test('valid-shaped synthetic record passes only that one check, without claiming real proof', () => {
    const r = withEvidence(validRecord());
    const check = proofCheck(r);
    assert.equal(check.status, 'pass');
    // Interface-only honesty: no claim a real green run happened, rules
    // stay undeployed and Gate 0 / owner decision stay blocked.
    assert.match(check.evidence, /interface.only/i);
    assert.match(check.evidence, /does not (establish|prove|claim)/i);
    assert.match(check.evidence, /undeployed/i);
    assert.ok(r.checklist.some((c) => c.id === 'gate0-source-legality' && c.status === 'blocked-owner'));
    assert.ok(r.checklist.some((c) => c.id === 'owner-deployment-decision' && c.status === 'blocked-owner'));
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assert.equal(r.configReady, true);
    assertNoEcho(r);
  });

  test('stale evidence fails closed with reason codes only', () => {
    const record = validRecord();
    record.startedAt = '2026-12-26T00:40:00Z';
    record.completedAt = '2026-12-26T00:55:00Z';
    const r = withEvidence(record);
    const check = proofCheck(r);
    assert.equal(check.status, 'fail');
    assert.ok(check.evidence.includes('evidence-stale'));
    assert.equal(r.configReady, false);
    assert.equal(r.deploymentAuthorized, false);
    assertNoEcho(r);
  });

  test('incomplete evidence (missing step, marker, rules failures) fails closed', () => {
    const missingStep = validRecord();
    (missingStep.jobs as Array<{ steps: unknown[] }>)[0].steps.splice(0, 1);
    const r1 = withEvidence(missingStep);
    assert.equal(proofCheck(r1).status, 'fail');
    assert.ok(proofCheck(r1).evidence.includes('required-step-missing'));
    assert.equal(r1.configReady, false);

    const missingMarker = validRecord();
    missingMarker.markers = (missingMarker.markers as string[]).slice(1);
    const r2 = withEvidence(missingMarker);
    assert.equal(proofCheck(r2).status, 'fail');
    assert.ok(proofCheck(r2).evidence.includes('marker-missing'));

    const rulesFail = validRecord();
    rulesFail.rulesSuite = { pass: 42, fail: 1, skipped: 0 };
    const r3 = withEvidence(rulesFail);
    assert.equal(proofCheck(r3).status, 'fail');
    assert.ok(proofCheck(r3).evidence.includes('rules-suite-failures-present'));
    assertNoEcho(r3);
  });

  test('commit mismatch and malformed expectations fail closed; no default maxAge is invented', () => {
    const wrongHead = validRecord();
    wrongHead.commitSha = 'a'.repeat(40);
    const r1 = withEvidence(wrongHead);
    assert.equal(proofCheck(r1).status, 'fail');
    assert.ok(proofCheck(r1).evidence.includes('commit-mismatch'));
    assert.ok(!JSON.stringify(r1).includes('a'.repeat(40)));

    for (const expectations of [
      { maxAgeMs: undefined },
      { maxAgeMs: 0 },
      { maxAgeMs: '3600000' },
      { now: 'whenever' },
      { expectedHeadSha: 'nope' },
    ]) {
      const r = withEvidence(validRecord(), expectations);
      assert.equal(proofCheck(r).status, 'fail', JSON.stringify(expectations));
      assert.equal(r.configReady, false, JSON.stringify(expectations));
    }
    assert.ok(proofCheck(withEvidence(validRecord(), { maxAgeMs: undefined }))
      .evidence.includes('max-age-ms-invalid'));
  });

  test('malformed evidence input fails closed and never throws', () => {
    for (const ciEvidence of [
      null,
      'green, trust me',
      42,
      [],
      {},
      { record: null },
      { expectations: { expectedHeadSha: HEAD, now: NOW.toISOString(), maxAgeMs: MAX_AGE_MS } },
      { record: validRecord() },
      { record: validRecord(), expectations: null },
      { record: 'green', expectations: 'fresh' },
    ]) {
      let r: ReturnType<typeof evaluateStagingReadiness> | undefined;
      assert.doesNotThrow(() => {
        r = evaluateStagingReadiness(goodStaging, NOW, { ciEvidence } as never);
      }, JSON.stringify(ciEvidence));
      assert.ok(r);
      assert.equal(proofCheck(r).status, 'fail', JSON.stringify(ciEvidence));
      assert.equal(r.configReady, false, JSON.stringify(ciEvidence));
      assert.equal(r.deploymentAuthorized, false);
      assertNoEcho(r);
    }
  });

  test('arbitrary record values are never echoed through reason codes', () => {
    const record = validRecord();
    // A secret-shaped job name duplicated: validator reasons embed job
    // names, so staging must surface reason codes only, never values.
    const jobs = record.jobs as Array<Record<string, unknown>>;
    jobs.push({ name: 'secret-job-value-12345', conclusion: 'failure', steps: [] });
    jobs.push({ name: 'secret-job-value-12345', conclusion: 'failure', steps: [] });
    record.runUrl = 'https://user:secret-url-value@example.invalid/runs/1';
    const r = withEvidence(record);
    assert.equal(proofCheck(r).status, 'fail');
    const json = JSON.stringify(r);
    assert.ok(!json.includes('secret-job-value-12345'));
    assert.ok(!json.includes('secret-url-value'));
    assertNoEcho(r);
  });

  test('supplied evidence does not change any other check', () => {
    const absent = evaluateStagingReadiness(goodStaging, NOW);
    const supplied = withEvidence(validRecord());
    assert.deepEqual(
      supplied.checklist.filter((c) => c.id !== 'firestore-rules-emulator-proof'),
      absent.checklist.filter((c) => c.id !== 'firestore-rules-emulator-proof'),
    );
    assert.deepEqual(supplied.flags, absent.flags);
    assert.equal(supplied.environment, absent.environment);
    assert.equal(supplied.checkedAt, absent.checkedAt);
  });
});

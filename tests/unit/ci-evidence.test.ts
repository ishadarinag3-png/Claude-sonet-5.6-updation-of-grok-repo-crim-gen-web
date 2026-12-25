import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CI_EVIDENCE_REQUIRED_MARKERS,
  CI_EVIDENCE_REQUIRED_STEPS,
  validateCiEvidence,
} from '@/lib/ci-evidence.server';

// Interface-only validator tests. Every fixture below is synthetic: no
// green CI run is claimed to have happened, rules remain undeployed, and
// a real emulator/rules proof at the exact head is still owed.

const HEAD = '38090b40fdbb60926855b7c8036e2529efc7a329';
const NOW = '2026-12-26T03:00:00Z';
const MAX_AGE_MS = 60 * 60 * 1000;

function validRecord(): Record<string, unknown> {
  return {
    commitSha: HEAD,
    workflowName: 'clpav4 quality gates',
    runId: '123456789',
    runUrl: 'https://example.invalid/actions/runs/123456789',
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

function validate(record: unknown, overrides: Record<string, unknown> = {}) {
  return validateCiEvidence(record, {
    expectedHeadSha: HEAD,
    now: NOW,
    maxAgeMs: MAX_AGE_MS,
    ...overrides,
  } as never);
}

describe('CI/emulator proof evidence-record validator', () => {
  it('accepts a complete synthetic record and reports counts only', () => {
    const out = validate(validRecord());
    assert.equal(out.proofAccepted, true);
    assert.deepEqual(out.reasons, []);
    assert.equal(out.counts.jobsTotal, 1);
    assert.equal(out.counts.jobsPassed, 1);
    assert.equal(out.counts.stepsPassed, CI_EVIDENCE_REQUIRED_STEPS.length);
    assert.equal(out.counts.rulesPass, 42);
    assert.equal(out.counts.markersPresent, CI_EVIDENCE_REQUIRED_MARKERS.length);
    // Counts/reasons only: no run id, url or sha echoed back.
    assert.ok(!JSON.stringify(out).includes('123456789'));
    assert.ok(!JSON.stringify(out).includes(HEAD));
  });

  it('required markers are the exact workflow seed/restore markers', () => {
    assert.deepEqual([...CI_EVIDENCE_REQUIRED_MARKERS], [
      'Synthetic Firestore seed: 2 documents',
      'Synthetic Firestore restore: 2 documents',
      'Synthetic Auth seed: stable UID',
      'Synthetic Auth restore: stable UID',
    ]);
    assert.ok(CI_EVIDENCE_REQUIRED_STEPS.includes(
      'Delegated-admin Firestore rules behavioural tests (emulator, demo project)',
    ));
  });

  it('fails closed on commit mismatch with expected head', () => {
    const r = validRecord();
    r.commitSha = 'a'.repeat(40);
    const out = validate(r);
    assert.equal(out.proofAccepted, false);
    assert.ok(out.reasons.includes('commit-mismatch'));
  });

  it('fails closed on malformed SHA (record and expectation)', () => {
    const r = validRecord();
    r.commitSha = '38090b4';
    assert.ok(validate(r).reasons.includes('commit-sha-malformed'));
    assert.ok(validate(validRecord(), { expectedHeadSha: 'nope' })
      .reasons.includes('expected-head-sha-malformed'));
  });

  it('fails closed on wrong workflow name and missing run identity', () => {
    const r = validRecord();
    r.workflowName = 'some other workflow';
    r.runId = '';
    r.runUrl = 'not a url';
    const out = validate(r);
    assert.equal(out.proofAccepted, false);
    assert.ok(out.reasons.includes('workflow-name-mismatch'));
    assert.ok(out.reasons.includes('run-id-missing'));
    assert.ok(out.reasons.includes('run-url-malformed'));
  });

  it('rejects a run URL carrying credentials and never echoes it', () => {
    const r = validRecord();
    r.runUrl = 'https://user:secret-value@example.invalid/runs/1';
    const out = validate(r);
    assert.equal(out.proofAccepted, false);
    assert.ok(out.reasons.includes('run-url-malformed'));
    assert.ok(!JSON.stringify(out).includes('secret-value'));
  });

  it('fails closed on missing, failed and skipped required jobs', () => {
    const missing = validRecord();
    missing.jobs = [];
    assert.ok(validate(missing).reasons.includes('required-job-missing:baseline'));

    for (const conclusion of ['failure', 'skipped', 'cancelled']) {
      const r = validRecord();
      (r.jobs as Array<Record<string, unknown>>)[0].conclusion = conclusion;
      const out = validate(r);
      assert.equal(out.proofAccepted, false, conclusion);
      assert.ok(out.reasons.includes(`job-not-success:baseline:${conclusion}`), conclusion);
    }
  });

  it('fails closed on missing, failed and skipped required steps', () => {
    const missing = validRecord();
    const steps = (missing.jobs as Array<{ steps: unknown[] }>)[0].steps;
    steps.splice(0, 1);
    assert.ok(validate(missing).reasons.some((x) => x.startsWith('required-step-missing:')));

    const skipped = validRecord();
    (skipped.jobs as Array<{ steps: Array<Record<string, unknown>> }>)[0]
      .steps[0].conclusion = 'skipped';
    const out = validate(skipped);
    assert.equal(out.proofAccepted, false);
    assert.ok(out.reasons.some((x) => x.startsWith('step-not-success:')));
  });

  it('fails closed on duplicate jobs and unknown conclusions', () => {
    const r = validRecord();
    const jobs = r.jobs as unknown[];
    jobs.push(structuredClone(jobs[0]));
    assert.ok(validate(r).reasons.includes('job-duplicate:baseline'));

    const u = validRecord();
    (u.jobs as Array<Record<string, unknown>>)[0].conclusion = 'green-ish';
    assert.ok(validate(u).reasons.includes('job-conclusion-unknown:baseline'));
  });

  it('fails closed on rules suite fail>0, skipped>0, pass=0 and malformed counts', () => {
    for (const [suite, reason] of [
      [{ pass: 42, fail: 1, skipped: 0 }, 'rules-suite-failures-present'],
      [{ pass: 42, fail: 0, skipped: 1 }, 'rules-suite-skipped-present'],
      [{ pass: 0, fail: 0, skipped: 0 }, 'rules-suite-empty'],
      [{ pass: -1, fail: 0, skipped: 0 }, 'rules-suite-count-malformed'],
      [{ pass: 1.5, fail: 0, skipped: 0 }, 'rules-suite-count-malformed'],
      [null, 'rules-suite-missing'],
    ] as const) {
      const r = validRecord();
      r.rulesSuite = suite;
      const out = validate(r);
      assert.equal(out.proofAccepted, false, reason);
      assert.ok(out.reasons.includes(reason), reason);
    }
  });

  it('fails closed on each missing seed/restore marker', () => {
    for (const marker of CI_EVIDENCE_REQUIRED_MARKERS) {
      const r = validRecord();
      r.markers = (r.markers as string[]).filter((m) => m !== marker);
      const out = validate(r);
      assert.equal(out.proofAccepted, false, marker);
      assert.ok(out.reasons.includes(`marker-missing:${marker}`), marker);
    }
    const r = validRecord();
    r.markers = 'all of them, trust me';
    assert.ok(validate(r).reasons.includes('markers-malformed'));
  });

  it('fails closed on stale, future, inverted and malformed timestamps', () => {
    const stale = validRecord();
    stale.startedAt = '2026-12-26T00:40:00Z';
    stale.completedAt = '2026-12-26T00:55:00Z';
    assert.ok(validate(stale).reasons.includes('evidence-stale'));

    const future = validRecord();
    future.completedAt = '2026-12-26T03:30:00Z';
    assert.ok(validate(future).reasons.includes('completed-at-in-future'));

    const inverted = validRecord();
    inverted.startedAt = '2026-12-26T02:56:00Z';
    assert.ok(validate(inverted).reasons.includes('timestamps-inverted'));

    const bad = validRecord();
    bad.completedAt = 'yesterday-ish';
    assert.ok(validate(bad).reasons.includes('completed-at-malformed'));
  });

  it('max-age is a required injected parameter with no invented default', () => {
    for (const maxAgeMs of [undefined, 0, -1, Number.NaN, '3600000']) {
      const out = validate(validRecord(), { maxAgeMs });
      assert.equal(out.proofAccepted, false, String(maxAgeMs));
      assert.ok(out.reasons.includes('max-age-ms-invalid'), String(maxAgeMs));
    }
    // Exactly at the boundary is not stale; one ms beyond is.
    const edge = validRecord();
    edge.startedAt = '2026-12-26T01:45:00Z';
    edge.completedAt = '2026-12-26T02:00:00Z';
    assert.equal(validate(edge).proofAccepted, true);
    edge.completedAt = '2026-12-26T01:59:59.999Z';
    assert.ok(validate(edge).reasons.includes('evidence-stale'));
  });

  it('fails closed on unknown extra claim fields, echoing names only', () => {
    const r = validRecord();
    r.deployed = true;
    r.rulesDeployed = true;
    (r.rulesSuite as Record<string, unknown>).officialVerified = true;
    const out = validate(r);
    assert.equal(out.proofAccepted, false);
    assert.ok(out.reasons.includes('unknown-field:deployed'));
    assert.ok(out.reasons.includes('unknown-field:rulesDeployed'));
    assert.ok(out.reasons.includes('unknown-field:rulesSuite.officialVerified'));
  });

  it('fails closed on non-object records and invalid injected now', () => {
    for (const bad of [null, undefined, 'green', 42, []]) {
      const out = validate(bad);
      assert.equal(out.proofAccepted, false);
      assert.ok(out.reasons.includes('record-not-object'));
    }
    assert.ok(validate(validRecord(), { now: 'whenever' }).reasons.includes('now-malformed'));
  });

  it('is deterministic and does not mutate the record', () => {
    const r = validRecord();
    const before = structuredClone(r);
    const a = validate(r);
    const b = validate(r);
    assert.deepEqual(a, b);
    assert.deepEqual(r, before);
  });
});

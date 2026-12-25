import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleasePreflight } from '../../lib/release-preflight.server';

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

describe('release/staging preflight (dry-run, fail-closed)', () => {
  test('good staging config: no fails, still blocked-owner, never deploys or auto-approves', () => {
    const r = evaluateReleasePreflight(goodStaging, NOW);
    assert.equal(r.dryRun, true);
    assert.equal(r.deploymentPerformed, false);
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.counts.fail, 0);
    assert.ok(r.counts.blockedOwner >= 3);
    assert.equal(r.counts.total, r.counts.pass + r.counts.fail + r.counts.blockedOwner);
    assert.equal(r.gates.payments, 'off');
    assert.equal(r.gates.externalAi, 'off');
    assert.equal(r.gates.indexing, 'off');
    assert.equal(r.gates.firestoreRules, 'undeployed');
    assert.equal(r.gates.gate0SourceLegality, 'open');
    assert.equal(r.gates.levelAVerifiedJudgments, 0);
    assert.equal(r.counts.killSwitchesPresent, 4);
    assert.ok(r.reasonCodes.includes('owner-deployment-approval-required'));
    assert.ok(r.reasonCodes.includes('gate0-open'));
    assert.ok(!JSON.stringify(r).includes('owner-uid-not-echoed'));
    assert.ok(!JSON.stringify(r).includes('staging.example.invalid'));
  });

  test('deterministic: same env and clock give identical output, checks in fixed order', () => {
    const a = evaluateReleasePreflight(goodStaging, NOW);
    const b = evaluateReleasePreflight({ ...goodStaging }, NOW);
    assert.deepEqual(a, b);
    assert.deepEqual(a.checks.map((c) => c.id), [...a.checks.map((c) => c.id)].sort((x, y) => a.checks.findIndex((c) => c.id === x) - a.checks.findIndex((c) => c.id === y)));
    assert.equal(new Set(a.checks.map((c) => c.id)).size, a.checks.length);
  });

  test('live payments or AI without owner approval fail; approval alone never unblocks', () => {
    const noApproval = evaluateReleasePreflight({
      ...goodStaging, CLPA_COMMERCIAL_MODE: 'live', CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
    }, NOW);
    assert.ok(noApproval.reasonCodes.includes('payments-live-without-owner-approval'));
    assert.ok(noApproval.reasonCodes.includes('external-ai-without-owner-approval'));
    assert.ok(noApproval.counts.fail >= 2);
    assert.equal(noApproval.decision, 'blocked');

    const approved = evaluateReleasePreflight({
      ...goodStaging, CLPA_COMMERCIAL_MODE: 'live', CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: 'true',
    }, NOW);
    // Owner flag present, but payments/AI must still be OFF for release while
    // Gate 0/rules/durable-store blockers stand — never auto-approved.
    assert.ok(approved.reasonCodes.includes('payments-effective'));
    assert.ok(approved.reasonCodes.includes('external-ai-effective'));
    assert.equal(approved.deploymentAuthorized, false);
    assert.equal(approved.decision, 'blocked');
  });

  test('indexing approval fails preflight while Gate 0 is open', () => {
    const r = evaluateReleasePreflight({ ...goodStaging, CLPA_SEO_INDEXING_APPROVED: 'true' }, NOW);
    assert.equal(r.gates.indexing, 'requested-blocked');
    assert.ok(r.reasonCodes.includes('indexing-requested-while-gate0-open'));
    assert.ok(r.counts.fail >= 1);
  });

  test('missing or invalid kill switches fail closed, names/presence only', () => {
    const missing = evaluateReleasePreflight({ ...goodStaging, CLPA_KILL_SEARCH: undefined }, NOW);
    assert.ok(missing.reasonCodes.includes('kill-switch-missing-or-invalid'));
    assert.equal(missing.counts.killSwitchesPresent, 3);
    const invalid = evaluateReleasePreflight({ ...goodStaging, CLPA_KILL_PAYMENTS: 'maybe-secret' }, NOW);
    assert.ok(invalid.reasonCodes.includes('kill-switch-missing-or-invalid'));
    assert.ok(!JSON.stringify(invalid).includes('maybe-secret'));
  });

  test('env fail-closed: public secret and invalid booleans counted, values never echoed', () => {
    const r = evaluateReleasePreflight({
      ...goodStaging,
      NEXT_PUBLIC_API_KEY: 'public-secret-value-999',
      CLPA_EXTERNAL_AI_ENABLED: 'yes-please',
      GEMINI_API_KEY: 'gemini-secret-value-888',
    }, NOW);
    assert.ok(r.counts.publicSecretViolations >= 1);
    assert.ok(r.counts.envErrors >= 1);
    assert.ok(r.counts.fail >= 1);
    const text = JSON.stringify(r);
    for (const secret of ['public-secret-value-999', 'yes-please', 'gemini-secret-value-888', 'NEXT_PUBLIC_API_KEY']) {
      assert.ok(!text.includes(secret), secret);
    }
  });

  test('empty env fails closed and still performs no deployment', () => {
    const r = evaluateReleasePreflight({}, NOW);
    assert.equal(r.decision, 'blocked');
    assert.equal(r.deploymentPerformed, false);
    assert.ok(r.counts.fail >= 1);
    assert.equal(r.counts.killSwitchesPresent, 0);
  });
});

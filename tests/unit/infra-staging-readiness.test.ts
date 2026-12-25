import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStagingReadiness, resolveFeatureFlags } from '../../lib/staging-readiness.server';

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

describe('staging readiness', () => {
  test('well-formed staging config passes config checks but deployment stays owner-blocked', () => {
    const r = evaluateStagingReadiness(goodStaging, new Date('2026-12-25T00:00:00Z'));
    assert.equal(r.environment, 'staging');
    assert.equal(r.configReady, true);
    assert.equal(r.deploymentAuthorized, false);
    assert.equal(r.commercialReady, false);
    assert.ok(r.checklist.some((c) => c.id === 'owner-deployment-decision' && c.status === 'blocked-owner'));
    assert.ok(r.checklist.some((c) => c.id === 'gate0-source-legality' && c.status === 'blocked-owner'));
    assert.ok(!JSON.stringify(r).includes('owner-uid-not-echoed'));
  });

  test('kill switches override enable flags for AI and payments', () => {
    const flags = resolveFeatureFlags({
      ...goodStaging,
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      CLPA_KILL_EXTERNAL_AI: 'true',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
      CLPA_KILL_PAYMENTS: 'true',
    });
    assert.equal(flags.externalAi.effective, false);
    assert.equal(flags.externalAi.killed, true);
    assert.equal(flags.payments.effective, false);
    assert.equal(flags.payments.killed, true);
  });

  test('staging rejects live payments, external AI, http/localhost URL and missing owner pin', () => {
    const r = evaluateStagingReadiness({
      ...goodStaging,
      APP_URL: 'http://localhost:3000',
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
      CLPA_EXTERNAL_AI_ENABLED: 'true',
      CLPA_OWNER_UID: '',
    });
    assert.equal(r.configReady, false);
    const failed = r.checklist.filter((c) => c.status === 'fail').map((c) => c.id);
    for (const id of ['app-url-https', 'payments-off-in-staging', 'external-ai-off-in-staging', 'owner-identity-configured']) {
      assert.ok(failed.includes(id), id);
    }
  });

  test('invalid boolean and unknown deployment env fail closed without echoing values', () => {
    const r = evaluateStagingReadiness({
      ...goodStaging,
      CLPA_DEPLOYMENT_ENV: 'prod-ish-secret-value',
      CLPA_EXTERNAL_AI_ENABLED: 'yes-please',
    });
    assert.equal(r.environment, 'unknown');
    assert.equal(r.configReady, false);
    assert.ok(!JSON.stringify(r).includes('prod-ish-secret-value'));
    assert.ok(!JSON.stringify(r).includes('yes-please'));
  });

  test('public secret-shaped env fails staging config', () => {
    const r = evaluateStagingReadiness({ ...goodStaging, NEXT_PUBLIC_API_KEY: 'sk-12345678901234567890' });
    assert.equal(r.configReady, false);
    assert.ok(r.checklist.some((c) => c.id === 'public-env-secrets' && c.status === 'fail'));
    assert.ok(!JSON.stringify(r).includes('sk-12345678901234567890'));
  });
});

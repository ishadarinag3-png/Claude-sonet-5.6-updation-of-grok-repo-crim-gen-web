import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCommercialMode } from '../../lib/commercial/plans';
import { evaluateStagingReadiness } from '../../lib/staging-readiness.server';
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

const KILL_ENVS = [
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
] as const;

describe('mode hardening — external AI requires owner live approval', () => {
  test('external AI flag alone never enables AI in any mode', () => {
    for (const mode of [undefined, 'preview', 'sandbox', 'live', 'off']) {
      const r = resolveCommercialMode({
        CLPA_COMMERCIAL_MODE: mode,
        CLPA_EXTERNAL_AI_ENABLED: 'true',
      });
      assert.equal(r.externalAiEnabled, false, `mode=${mode}`);
    }
  });

  test('approval absent, false or non-strict keeps external AI off', () => {
    for (const approval of [undefined, 'false', 'yes', '1', 'TRUE ']) {
      const r = resolveCommercialMode({
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: approval,
      });
      assert.equal(r.externalAiEnabled, false, `approval=${approval}`);
    }
  });

  test('owner approval alone does not enable AI; both flags together resolve enabled', () => {
    assert.equal(
      resolveCommercialMode({ CLPA_OWNER_LIVE_APPROVAL: 'true' }).externalAiEnabled,
      false,
    );
    assert.equal(
      resolveCommercialMode({
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      }).externalAiEnabled,
      true,
    );
  });

  test('defaults and sandbox/preview postures unchanged', () => {
    assert.deepEqual(resolveCommercialMode({}), {
      mode: 'preview',
      paymentsEnabled: false,
      externalAiEnabled: false,
    });
    assert.equal(
      resolveCommercialMode({ CLPA_COMMERCIAL_MODE: 'sandbox' }).paymentsEnabled,
      false,
    );
  });

  test('preflight stays consistent: AI requested without approval fails, gate off', () => {
    const r = evaluateReleasePreflight(
      { ...goodStaging, CLPA_EXTERNAL_AI_ENABLED: 'true' },
      NOW,
    );
    const check = r.checks.find((c) => c.id === 'external-ai-off');
    assert.equal(check?.status, 'fail');
    assert.equal(check?.reasonCode, 'external-ai-without-owner-approval');
    assert.equal(r.gates.externalAi, 'off');
  });
});

describe('mode hardening — staging kill switches must be present and strict', () => {
  test('absent kill switches fail kill-switches-armed and config readiness', () => {
    const env = { ...goodStaging };
    for (const name of KILL_ENVS) delete env[name];
    const r = evaluateStagingReadiness(env, NOW);
    const check = r.checklist.find((c) => c.id === 'kill-switches-armed');
    assert.equal(check?.status, 'fail');
    assert.equal(r.configReady, false);
    for (const name of KILL_ENVS) assert.ok(check?.evidence.includes(name), name);
  });

  test('partial, empty or invalid kill switches fail, naming only the offenders', () => {
    const partial = { ...goodStaging };
    delete partial.CLPA_KILL_SEARCH;
    const r1 = evaluateStagingReadiness(partial, NOW);
    const c1 = r1.checklist.find((c) => c.id === 'kill-switches-armed');
    assert.equal(c1?.status, 'fail');
    assert.ok(c1?.evidence.includes('CLPA_KILL_SEARCH'));
    assert.ok(!c1?.evidence.includes('CLPA_KILL_PAYMENTS'));

    for (const bad of ['', 'yes-please', '1']) {
      const r = evaluateStagingReadiness({ ...goodStaging, CLPA_KILL_UPLOADS: bad }, NOW);
      const check = r.checklist.find((c) => c.id === 'kill-switches-armed');
      assert.equal(check?.status, 'fail', `value=${JSON.stringify(bad)}`);
      assert.ok(!JSON.stringify(r).includes('yes-please'));
    }
  });

  test('all four kill switches present as strict booleans pass', () => {
    const r = evaluateStagingReadiness(goodStaging, NOW);
    assert.equal(
      r.checklist.find((c) => c.id === 'kill-switches-armed')?.status,
      'pass',
    );
    assert.equal(r.configReady, true);

    const armed = evaluateStagingReadiness(
      { ...goodStaging, CLPA_KILL_EXTERNAL_AI: 'true', CLPA_KILL_SEARCH: ' TRUE ' },
      NOW,
    );
    assert.equal(
      armed.checklist.find((c) => c.id === 'kill-switches-armed')?.status,
      'pass',
    );
  });
});

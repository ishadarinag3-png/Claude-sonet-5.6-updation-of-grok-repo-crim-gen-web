import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCommercialMode } from '../../lib/commercial/plans';
import { selectPaymentProvider } from '../../lib/commercial/payment-provider';
import {
  evaluateStagingReadiness,
  isKillSwitchActive,
  resolveFeatureFlags,
} from '../../lib/staging-readiness.server';
import { evaluateOpsHealth } from '../../lib/ops-health.server';
import { extractClientIp } from '../../lib/client-ip.server';
import { assertExternalAiEnabled } from '../../lib/gemini';

/**
 * Inheritance direction regression suite.
 *
 * A partial env object may inherit only RESTRICTIVE process
 * declarations (production, mode off/preview, armed/invalid kill
 * switches). Enabling values (mode sandbox/live, *_ENABLED=true,
 * owner approval=true, proxy trust) are never inherited into a grant
 * decision, so parallel test files mutating process.env cannot leak
 * enablement into a partial declaration — and ambient process state
 * alone never grants. Explicit declaration in the supplied env, or
 * no env argument at all (process.env is the declaration), still
 * works. Reporting contexts (ops-health, staging checklist) keep
 * requested-enable inheritance because there it only makes the
 * outcome stricter.
 */

const KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
  'CLPA_TRUST_PROXY_HEADERS',
  'CLPA_TRUSTED_PROXY_HOPS',
] as const;

const mutableEnv = process.env as Record<string, string | undefined>;

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev = new Map<string, string | undefined>();
  for (const key of KEYS) {
    prev.set(key, mutableEnv[key]);
    const value = vars[key];
    if (value === undefined) delete mutableEnv[key];
    else mutableEnv[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of prev) {
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
  }
}

const ENABLED_PROCESS = {
  NODE_ENV: 'production',
  CLPA_COMMERCIAL_MODE: 'live',
  CLPA_PAYMENTS_ENABLED: 'true',
  CLPA_EXTERNAL_AI_ENABLED: 'true',
  CLPA_OWNER_LIVE_APPROVAL: 'true',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
} as const;

describe('inheritance direction: grant decisions never inherit enablement', () => {
  it('resolveCommercialMode: partial env does not enable; explicit/no-arg does', () => {
    withEnv({ ...ENABLED_PROCESS }, () => {
      assert.deepEqual(resolveCommercialMode({}), {
        mode: 'preview',
        paymentsEnabled: false,
        externalAiEnabled: false,
      });
      // Approval alone, enable alone, mode+payments without approval:
      // the omitted gate is never supplied by process.env.
      assert.equal(
        resolveCommercialMode({ CLPA_OWNER_LIVE_APPROVAL: 'true' }).externalAiEnabled,
        false
      );
      assert.equal(
        resolveCommercialMode({ CLPA_EXTERNAL_AI_ENABLED: 'true' }).externalAiEnabled,
        false
      );
      assert.equal(
        resolveCommercialMode({
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
        }).paymentsEnabled,
        false
      );
      // Fully explicit declaration still enables.
      assert.deepEqual(
        resolveCommercialMode({
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_EXTERNAL_AI_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        }),
        { mode: 'live', paymentsEnabled: true, externalAiEnabled: true }
      );
      // No env argument: process.env itself is the declaration.
      assert.deepEqual(resolveCommercialMode(), {
        mode: 'live',
        paymentsEnabled: true,
        externalAiEnabled: true,
      });
    });
  });

  it('resolveCommercialMode: restrictive mode off still inherits', () => {
    withEnv({ CLPA_COMMERCIAL_MODE: 'off' }, () => {
      assert.equal(resolveCommercialMode({}).mode, 'off');
      assert.equal(
        resolveCommercialMode({ CLPA_COMMERCIAL_MODE: 'sandbox' }).mode,
        'sandbox'
      );
    });
    withEnv({ CLPA_COMMERCIAL_MODE: 'sandbox' }, () => {
      assert.equal(resolveCommercialMode({}).mode, 'preview');
    });
  });

  it('resolveFeatureFlags: partial env not effective; kill switch in process restricts', () => {
    withEnv({ ...ENABLED_PROCESS }, () => {
      const partial = resolveFeatureFlags({});
      assert.equal(partial.externalAi.requested, false);
      assert.equal(partial.externalAi.effective, false);
      assert.equal(partial.payments.requested, false);
      assert.equal(partial.payments.effective, false);
      assert.equal(
        resolveFeatureFlags({ CLPA_OWNER_LIVE_APPROVAL: 'true' }).externalAi.effective,
        false
      );
      // Explicit enable + approval, kill explicitly off: effective.
      assert.equal(
        resolveFeatureFlags({
          CLPA_EXTERNAL_AI_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
          CLPA_KILL_EXTERNAL_AI: 'false',
        }).externalAi.effective,
        true
      );
      // No env argument: process.env itself is the declaration.
      assert.equal(resolveFeatureFlags().externalAi.effective, true);
      assert.equal(resolveFeatureFlags().payments.effective, true);
    });
    // Kill switch armed in process.env restricts a partial env that
    // explicitly enables, and an empty partial env alike.
    withEnv(
      { ...ENABLED_PROCESS, CLPA_KILL_EXTERNAL_AI: 'true', CLPA_KILL_UPLOADS: 'bogus' },
      () => {
        const explicit = resolveFeatureFlags({
          CLPA_EXTERNAL_AI_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        });
        assert.equal(explicit.externalAi.killed, true);
        assert.equal(explicit.externalAi.effective, false);
        assert.equal(isKillSwitchActive('uploads', {}), true);
        assert.equal(resolveFeatureFlags({}).uploads.effective, false);
      }
    );
  });

  it('selectPaymentProvider: sandbox never inherited; kill switch restricts explicit sandbox', () => {
    withEnv({ CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: 'false' }, () => {
      assert.equal(selectPaymentProvider({}).kind, 'disabled');
      assert.equal(
        selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox' }).kind,
        'sandbox'
      );
      assert.equal(selectPaymentProvider().kind, 'sandbox');
    });
    withEnv({ CLPA_KILL_PAYMENTS: 'true' }, () => {
      assert.equal(
        selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox' }).kind,
        'disabled'
      );
    });
  });

  it('extractClientIp: proxy trust/hops never inherited into partial env', () => {
    const req = (headers: Record<string, string>) =>
      new Request('https://example.test/', { headers });
    withEnv(
      { CLPA_TRUST_PROXY_HEADERS: 'true', CLPA_TRUSTED_PROXY_HOPS: '3' },
      () => {
        assert.equal(
          extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' }), {}),
          'unknown'
        );
        // Explicit trust without hops: default 1 hop, process hops=3
        // is not inherited (2 entries would be unknown at 3 hops).
        assert.equal(
          extractClientIp(req({ 'x-forwarded-for': '198.51.100.1, 203.0.113.9' }), {
            CLPA_TRUST_PROXY_HEADERS: 'true',
          }),
          '203.0.113.9'
        );
        // No env argument: process.env itself is the declaration.
        assert.equal(
          extractClientIp(req({ 'x-forwarded-for': '203.0.113.9' })),
          'unknown' // hops=3, single entry: trusted suffix incomplete
        );
        assert.equal(
          extractClientIp(
            req({ 'x-forwarded-for': '198.51.100.1, 192.0.2.1, 203.0.113.9' })
          ),
          '198.51.100.1'
        );
      }
    );
  });

  it('Gemini AI gate: no-arg process declaration works; kill switch blocks', () => {
    withEnv({ ...ENABLED_PROCESS }, () => {
      assert.doesNotThrow(() => assertExternalAiEnabled());
    });
    withEnv({ ...ENABLED_PROCESS, CLPA_KILL_EXTERNAL_AI: 'true' }, () => {
      assert.throws(() => assertExternalAiEnabled());
    });
    withEnv({ CLPA_EXTERNAL_AI_ENABLED: 'true' }, () => {
      assert.throws(() => assertExternalAiEnabled());
    });
  });
});

describe('inheritance direction: reporting contexts stay stricter', () => {
  it('ops-health: env:{} still reports requested-blocked from process.env', () => {
    withEnv({ ...ENABLED_PROCESS }, () => {
      const health = evaluateOpsHealth({}, new Date('2026-12-26T00:00:00.000Z'));
      assert.equal(health.servingReady, false);
      assert.equal(health.gates.payments, 'requested-blocked');
      assert.equal(health.gates.externalAi, 'requested-blocked');
    });
  });

  it('staging checklist: omitted gates inherit requested state for reporting, flags do not enable', () => {
    const stagingBase: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      CLPA_DEPLOYMENT_ENV: 'staging',
      APP_URL: 'https://staging.example.invalid',
      NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
      NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
      CLPA_HTTPS_PRODUCTION: 'true',
      CLPA_OWNER_UID: 'owner-uid-not-echoed',
      CLPA_OBSERVABILITY_PROVIDER: 'off',
      CLPA_KILL_EXTERNAL_AI: 'false',
      CLPA_KILL_PAYMENTS: 'false',
      CLPA_KILL_UPLOADS: 'false',
      CLPA_KILL_SEARCH: 'false',
    };
    withEnv({ ...ENABLED_PROCESS }, () => {
      // Commercial gates omitted: reporting inheritance fails the
      // staging checks, while grant flags stay not-effective.
      const omitted = evaluateStagingReadiness(
        stagingBase,
        new Date('2026-12-26T00:00:00.000Z')
      );
      assert.equal(
        omitted.checklist.find((c) => c.id === 'payments-off-in-staging')?.status,
        'fail'
      );
      assert.equal(
        omitted.checklist.find((c) => c.id === 'external-ai-off-in-staging')?.status,
        'fail'
      );
      assert.equal(omitted.flags.payments.effective, false);
      assert.equal(omitted.flags.externalAi.effective, false);
      // Explicit off declaration wins over the live process.
      const explicit = evaluateStagingReadiness(
        {
          ...stagingBase,
          CLPA_COMMERCIAL_MODE: 'preview',
          CLPA_PAYMENTS_ENABLED: 'false',
          CLPA_EXTERNAL_AI_ENABLED: 'false',
          CLPA_OWNER_LIVE_APPROVAL: 'false',
        },
        new Date('2026-12-26T00:00:00.000Z')
      );
      assert.equal(
        explicit.checklist.find((c) => c.id === 'payments-off-in-staging')?.status,
        'pass'
      );
      assert.equal(
        explicit.checklist.find((c) => c.id === 'external-ai-off-in-staging')?.status,
        'pass'
      );
    });
  });
});

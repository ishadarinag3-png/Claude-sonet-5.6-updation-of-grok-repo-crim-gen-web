import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACADEMY_IDENTITY,
  assertCriminalAcademyIsolation,
  containsCivilAcademyIdentifier,
  findPublicEnvSecretViolations,
  validateRuntimeEnvironment,
} from '../../lib/env';
import {
  SEED_PLANS,
  cheapestPlanForFeature,
  getSeedPlan,
  resolveCommercialMode,
  validatePlanConfig,
  type PlanConfig,
} from '../../lib/commercial/plans';
import {
  PaymentDisabledError,
  SandboxProvider,
  selectPaymentProvider,
} from '../../lib/commercial/payment-provider';
import {
  alertOnAiEmptyProviderResponse,
  alertOnAiRouteProviderFailure,
  classifyAiProviderFailure,
  formatGeminiError,
  getGeminiBetaImageClient,
  getGeminiClient,
  requireAiProviderText,
} from '../../lib/gemini';
import { CorpusEmbeddingsTimeoutError } from '../../lib/corpus-embeddings.server';

const firebaseCfg = {
  projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
  firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
};

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    prev.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of prev) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const asEnv = (v: unknown) => v as Record<string, string | undefined>;

describe('env.ts fail-closed residuals', () => {
  it('env:{} cannot mask production validation; explicit undefined declarations win', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
        RESEARCH_TOKEN_SECRET: undefined,
        GEMINI_API_KEY: undefined,
      },
      () => {
        const masked = validateRuntimeEnvironment(firebaseCfg, {});
        assert.equal(masked.ok, false);
        assert.ok(masked.errors.some((e) => e.includes('RESEARCH_TOKEN_SECRET')));
        const declared = validateRuntimeEnvironment(firebaseCfg, {
          NODE_ENV: undefined,
          CLPA_EXTERNAL_AI_ENABLED: undefined,
          CLPA_PAYMENTS_ENABLED: undefined,
          CLPA_OWNER_LIVE_APPROVAL: undefined,
          CLPA_COMMERCIAL_MODE: undefined,
          RESEARCH_TOKEN_SECRET: undefined,
          GEMINI_API_KEY: undefined,
        });
        assert.equal(declared.ok, true);
      }
    );
  });

  it('non-record env / firebase config and non-string values fail closed, never throw', () => {
    for (const bad of [null, 'production', 42, []]) {
      const report = validateRuntimeEnvironment(firebaseCfg, asEnv(bad));
      assert.equal(report.ok, false);
    }
    const badCfg = validateRuntimeEnvironment(null as never, { NODE_ENV: 'development' });
    assert.equal(badCfg.ok, false);
    assert.equal(badCfg.isolationVerified, false);
    const nonString = validateRuntimeEnvironment(
      firebaseCfg,
      asEnv({
        NODE_ENV: 123,
        GEMINI_API_KEY: 123,
        NEXT_PUBLIC_ACADEMY_ID: 123,
        RESEARCH_TOKEN_SECRET: { length: 99 },
        CLPA_EXTERNAL_AI_ENABLED: true,
      })
    );
    assert.equal(nonString.ok, false);
    assert.equal(nonString.geminiKeyConfigured, false);
    assert.throws(() => assertCriminalAcademyIsolation(null as never, {}), /Isolation Guard/);
    assert.throws(
      () => assertCriminalAcademyIsolation(firebaseCfg, asEnv(null)),
      /Isolation Guard/
    );
    assert.throws(
      () =>
        assertCriminalAcademyIsolation(
          { ...firebaseCfg, appId: 'civil-law-practice-app' },
          { NODE_ENV: 'development' }
        ),
      /Isolation Guard/
    );
    assert.equal(containsCivilAcademyIdentifier(123 as never), true);
    assert.equal(containsCivilAcademyIdentifier(undefined), false);
  });

  it('truthy-string / non-strict enable, payment and approval flags and bogus mode are errors', () => {
    for (const value of ['yes', '1', 'on', 'TRUE', ' true ']) {
      for (const key of [
        'CLPA_EXTERNAL_AI_ENABLED',
        'CLPA_PAYMENTS_ENABLED',
        'CLPA_OWNER_LIVE_APPROVAL',
      ]) {
        const report = validateRuntimeEnvironment(firebaseCfg, {
          NODE_ENV: 'production',
          [key]: value,
        });
        assert.equal(report.ok, false, `${key}=${value}`);
        assert.ok(report.errors.some((e) => e.includes(key)));
        assert.ok(!report.errors.join('\n').includes(`"${value}"`));
      }
    }
    const bogusMode = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_COMMERCIAL_MODE: 'live-ish',
    });
    assert.equal(bogusMode.ok, false);
    assert.ok(bogusMode.errors.some((e) => e.includes('CLPA_COMMERCIAL_MODE')));
    const strictOff = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'production',
      CLPA_EXTERNAL_AI_ENABLED: 'false',
      CLPA_PAYMENTS_ENABLED: 'false',
      CLPA_OWNER_LIVE_APPROVAL: 'false',
      CLPA_COMMERCIAL_MODE: 'preview',
    });
    assert.equal(strictOff.ok, true);
  });

  it('secret-looking NEXT_PUBLIC values are caught incl. allowlisted names and provider shapes', () => {
    const violations = findPublicEnvSecretViolations({
      NEXT_PUBLIC_ACADEMY_ID: 'sk-' + 'a'.repeat(32),
      NEXT_PUBLIC_ACADEMY_JURISDICTION: 'AIza' + 'b'.repeat(35),
      NEXT_PUBLIC_GEMINI_KEY: 'plain-value',
      NEXT_PUBLIC_ApiKey: 'plain-value',
      NEXT_PUBLIC_AUTH_BEARER: 'plain-value',
      NEXT_PUBLIC_CONFIG: 'sk_live_' + 'c'.repeat(24),
      NEXT_PUBLIC_CONFIG2: 'rzp_live_' + 'd'.repeat(14),
      NEXT_PUBLIC_CONFIG3: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart',
      NEXT_PUBLIC_CONFIG4: 'AKIA' + 'E'.repeat(16),
      NEXT_PUBLIC_CONFIG5: 'xoxb-' + '1'.repeat(20),
      NEXT_PUBLIC_FINE: 'Criminal Law Practice Academy',
    });
    assert.equal(violations.length, 10);
    assert.ok(!violations.join('\n').includes('sk-'));
    assert.deepEqual(
      findPublicEnvSecretViolations({
        NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
        NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
      }),
      []
    );
    assert.ok(findPublicEnvSecretViolations(asEnv(null)).length > 0);
    assert.ok(
      findPublicEnvSecretViolations(asEnv({ NEXT_PUBLIC_THING: 123 })).length > 0
    );
  });

  it('secret-shaped jurisdiction / academy id values are never echoed in the report', () => {
    const secret = 'sk-' + 'z'.repeat(32);
    const report = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'development',
      NEXT_PUBLIC_ACADEMY_ID: secret,
      NEXT_PUBLIC_ACADEMY_JURISDICTION: secret,
    });
    assert.equal(report.ok, false);
    assert.equal(report.jurisdiction, ACADEMY_IDENTITY.jurisdiction);
    assert.ok(!JSON.stringify(report).includes(secret));
  });

  it('APP_URL must be http(s) without embedded credentials', () => {
    for (const appUrl of [
      'javascript:alert(1)',
      'ftp://example.invalid',
      'https://user:pass@example.invalid',
    ]) {
      const report = validateRuntimeEnvironment(firebaseCfg, {
        NODE_ENV: 'development',
        APP_URL: appUrl,
      });
      assert.equal(report.ok, false, appUrl);
      assert.ok(!report.errors.join('\n').includes('pass'));
    }
    const good = validateRuntimeEnvironment(firebaseCfg, {
      NODE_ENV: 'development',
      APP_URL: 'https://example.invalid',
    });
    assert.equal(good.ok, true);
  });
});

describe('plans.ts fail-closed residuals', () => {
  // Updated for inheritance direction: this test previously locked
  // wrong-direction behaviour (env:{} inheriting live mode + enable
  // flags + approval from process.env into a grant decision). A
  // partial env must never become enabled by ambient process state;
  // explicit declaration (or no env argument = process.env) still works.
  it('resolveCommercialMode env:{} never inherits enabling process keys; explicit wins', () => {
    withEnv(
      {
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      () => {
        assert.deepEqual(resolveCommercialMode({}), {
          mode: 'preview',
          paymentsEnabled: false,
          externalAiEnabled: false,
        });
        assert.deepEqual(
          resolveCommercialMode({ CLPA_OWNER_LIVE_APPROVAL: 'true' }),
          { mode: 'preview', paymentsEnabled: false, externalAiEnabled: false }
        );
        // No env argument: process.env itself is the declaration.
        assert.deepEqual(resolveCommercialMode(), {
          mode: 'live',
          paymentsEnabled: true,
          externalAiEnabled: true,
        });
        assert.deepEqual(
          resolveCommercialMode({
            CLPA_COMMERCIAL_MODE: undefined,
            CLPA_PAYMENTS_ENABLED: undefined,
            CLPA_EXTERNAL_AI_ENABLED: undefined,
            CLPA_OWNER_LIVE_APPROVAL: undefined,
          }),
          { mode: 'preview', paymentsEnabled: false, externalAiEnabled: false }
        );
      }
    );
  });

  it('resolveCommercialMode malformed declarations never throw and never enable', () => {
    for (const bad of [null, 'live', 42, []]) {
      const r = resolveCommercialMode(asEnv(bad));
      assert.equal(r.paymentsEnabled, false);
      assert.equal(r.externalAiEnabled, false);
      assert.notEqual(r.mode, 'live');
      assert.notEqual(r.mode, 'sandbox');
    }
    const nonString = resolveCommercialMode(
      asEnv({
        CLPA_COMMERCIAL_MODE: 123,
        CLPA_PAYMENTS_ENABLED: true,
        CLPA_EXTERNAL_AI_ENABLED: true,
        CLPA_OWNER_LIVE_APPROVAL: true,
      })
    );
    assert.deepEqual(nonString, {
      mode: 'preview',
      paymentsEnabled: false,
      externalAiEnabled: false,
    });
    for (const value of ['yes', '1', 'TRUE', ' true ']) {
      const r = resolveCommercialMode({
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: value,
        CLPA_EXTERNAL_AI_ENABLED: value,
        CLPA_OWNER_LIVE_APPROVAL: value,
      });
      assert.equal(r.paymentsEnabled, false, value);
      assert.equal(r.externalAiEnabled, false, value);
    }
  });

  it('validatePlanConfig rejects malformed plan/price/quota declarations without throwing', () => {
    for (const plan of SEED_PLANS) assert.deepEqual(validatePlanConfig(plan), []);
    const base = structuredClone(SEED_PLANS[1]) as PlanConfig;
    const cases: Array<[string, unknown]> = [
      ['null plan', null],
      ['bogus id', { ...base, id: 'gold' }],
      ['bogus status', { ...base, status: 'live' }],
      ['bogus visibility', { ...base, visibility: 'secret' }],
      ['trialDays negative', { ...base, trialDays: -1 }],
      ['trialDays NaN', { ...base, trialDays: NaN }],
      ['trialDays string', { ...base, trialDays: '7' }],
      ['missing locale', { ...base, name: { en: 'Student', hi: 'x' } }],
      ['empty locale', { ...base, tagline: { ...base.tagline, pa: '  ' } }],
      ['prices not array', { ...base, prices: '149' }],
      ['empty prices', { ...base, prices: [] }],
      ['currency USD', { ...base, prices: [{ ...base.prices[0], currency: 'USD' }] }],
      ['interval week', { ...base, prices: [{ ...base.prices[0], interval: 'week' }] }],
      ['taxInclusive string', { ...base, prices: [{ ...base.prices[0], taxInclusive: 'yes' }] }],
      ['amount NaN', { ...base, prices: [{ ...base.prices[0], amountPaise: NaN }] }],
      ['amount string', { ...base, prices: [{ ...base.prices[0], amountPaise: '14900' }] }],
      ['amount float', { ...base, prices: [{ ...base.prices[0], amountPaise: 149.5 }] }],
      ['amount negative', { ...base, prices: [{ ...base.prices[0], amountPaise: -100 }] }],
      [
        'duplicate interval',
        { ...base, prices: [base.prices[0], { ...base.prices[0], amountPaise: 1 }] },
      ],
      ['features not array', { ...base, features: 'ai.tutor' }],
      ['quotas null', { ...base, quotas: null }],
      ['quota missing', { ...base, quotas: { aiCreditsPerMonth: 1 } }],
      ['quota NaN', { ...base, quotas: { ...base.quotas, exportsPerMonth: NaN } }],
      ['quota extra', { ...base, quotas: { ...base.quotas, bonus: 5 } }],
    ];
    for (const [label, plan] of cases) {
      const errors = validatePlanConfig(plan as PlanConfig);
      assert.ok(errors.length > 0, label);
    }
    assert.equal(getSeedPlan(123 as never), undefined);
    assert.equal(cheapestPlanForFeature('bogus.feature' as never), undefined);
  });
});

describe('payment-provider.ts fail-closed residuals', () => {
  // Updated for inheritance direction: env:{} previously inherited
  // sandbox mode from process.env (wrong-direction grant). Sandbox
  // selection now requires explicit declaration or no env argument.
  it('selectPaymentProvider: non-string mode, no sandbox inheritance, explicit undefined', () => {
    assert.equal(
      selectPaymentProvider(asEnv({ CLPA_COMMERCIAL_MODE: 123 })).kind,
      'disabled'
    );
    assert.equal(selectPaymentProvider(asEnv(null)).kind, 'disabled');
    withEnv(
      { CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: undefined },
      () => {
        assert.equal(selectPaymentProvider({}).kind, 'disabled');
        assert.equal(
          selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox' }).kind,
          'sandbox'
        );
        assert.equal(selectPaymentProvider().kind, 'sandbox');
        assert.equal(
          selectPaymentProvider({ CLPA_COMMERCIAL_MODE: undefined }).kind,
          'disabled'
        );
      }
    );
  });

  it('sandbox webhook secret must be a non-blank string', async () => {
    for (const secret of ['   ', 123, {}, '']) {
      const provider = new SandboxProvider(secret as never);
      await assert.rejects(
        () => provider.verifyWebhook('{}', 'sha256=' + 'a'.repeat(64)),
        (e: unknown) =>
          e instanceof PaymentDisabledError && /not configured/.test(e.message)
      );
    }
    const selected = selectPaymentProvider(
      asEnv({ CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_SANDBOX_WEBHOOK_SECRET: '   ' })
    );
    assert.equal(selected.kind, 'sandbox');
    await assert.rejects(
      () => selected.verifyWebhook('{}', 'sha256=' + 'a'.repeat(64)),
      PaymentDisabledError
    );
  });

  it('sandbox inputs are validated: uid, cancel flag, refund ids, webhook shapes', async () => {
    const provider = new SandboxProvider('test-secret');
    for (const input of [null, {}, { uid: '', planId: 'student' }, { uid: 123, planId: 'student' }, { uid: '  ', planId: 'student' }]) {
      await assert.rejects(
        () => provider.createCheckout(input as never),
        PaymentDisabledError
      );
      await assert.rejects(
        () => provider.createSubscription(input as never),
        PaymentDisabledError
      );
    }
    const sub = await provider.createSubscription({ uid: 'u1', planId: 'student' });
    await assert.rejects(
      () => provider.cancelSubscription(sub.id, 'false' as never),
      PaymentDisabledError
    );
    assert.equal(provider.completeCheckout(sub.id).state.status, 'active');
    await assert.rejects(() => provider.refund('', 100, 'x'), PaymentDisabledError);
    await assert.rejects(
      () => provider.refund(123 as never, 100, 'x'),
      PaymentDisabledError
    );
    await assert.rejects(
      () => provider.refund('p1', 100, 123 as never),
      PaymentDisabledError
    );
    await assert.rejects(
      () => provider.verifyWebhook(123 as never, 'sha256=' + 'a'.repeat(64)),
      PaymentDisabledError
    );
    await assert.rejects(
      () => provider.verifyWebhook('{}', 123 as never),
      PaymentDisabledError
    );
  });

  it('returned subscription is a copy; caller mutation cannot corrupt provider state', async () => {
    const provider = new SandboxProvider();
    const sub = await provider.createSubscription({ uid: 'u1', planId: 'student' });
    sub.state.status = 'active';
    sub.state.cancelAtPeriodEnd = true;
    const completed = provider.completeCheckout(sub.id);
    assert.equal(completed.state.status, 'active');
    assert.equal(completed.state.cancelAtPeriodEnd, false);
  });

  it('malformed seed price (NaN / float / wrong currency) creates no checkout', async () => {
    const student = SEED_PLANS.find((p) => p.id === 'student')!;
    const original = { ...student.prices[0] };
    const provider = new SandboxProvider();
    try {
      for (const patch of [
        { amountPaise: NaN },
        { amountPaise: 149.5 },
        { amountPaise: '14900' as never },
        { currency: 'USD' as never },
      ]) {
        Object.assign(student.prices[0], original, patch);
        await assert.rejects(
          () => provider.createCheckout({ uid: 'u1', planId: 'student' }),
          PaymentDisabledError
        );
      }
    } finally {
      Object.assign(student.prices[0], original);
    }
    const ok = await provider.createCheckout({ uid: 'u1', planId: 'student' });
    assert.equal(ok.amountPaise, 14900);
  });
});

describe('gemini.ts fail-closed residuals', () => {
  it('blank / placeholder API key constructs no client even with strict enable + approval', () => {
    for (const key of ['   ', 'MY_GEMINI_API_KEY', 'my_gemini_api_key']) {
      withEnv(
        {
          CLPA_EXTERNAL_AI_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
          CLPA_KILL_EXTERNAL_AI: undefined,
          GEMINI_API_KEY: key,
        },
        () => {
          assert.throws(() => getGeminiClient(), /GEMINI_API_KEY is not configured/);
          assert.throws(() => getGeminiBetaImageClient(), /GEMINI_API_KEY is not configured/);
        }
      );
    }
  });

  it('format/classify never throw on malformed errors and never print NaN', () => {
    const evil = {
      get message(): string {
        throw new Error('boom');
      },
    };
    assert.equal(formatGeminiError(evil).status, 500);
    assert.equal(formatGeminiError(Symbol('x')).status, 500);
    assert.equal(formatGeminiError(null).status, 500);
    const timeout = formatGeminiError(new CorpusEmbeddingsTimeoutError(NaN));
    assert.equal(timeout.status, 504);
    assert.ok(!timeout.message.includes('NaN'));
    assert.equal(classifyAiProviderFailure(evil), 'provider_unavailable');
    assert.equal(classifyAiProviderFailure(Symbol('x')), 'provider_unavailable');
  });

  it('alert / require-text helpers fail closed on malformed input without throwing', async () => {
    assert.equal(
      await alertOnAiRouteProviderFailure(new Error('x'), null as never),
      null
    );
    assert.equal(
      await alertOnAiRouteProviderFailure(new Error('RESOURCE_EXHAUSTED'), {
        operation: 'op',
        method: 'POST',
        pathname: '/x',
        status: '500' as never,
      }),
      null
    );
    assert.equal(await alertOnAiEmptyProviderResponse(null as never), null);
    const result = await requireAiProviderText(null as never);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 502);
    const blank = await requireAiProviderText({
      text: 123 as never,
      operation: 'op',
      method: 'POST',
      pathname: '/x',
      error: 'empty',
    });
    assert.equal(blank.ok, false);
  });
});

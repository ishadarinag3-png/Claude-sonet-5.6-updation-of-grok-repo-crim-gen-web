import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_FEATURE_CREDIT_COSTS,
  FEATURE_KEYS,
  creditCostForFeature,
  isFeatureKey,
} from '../../lib/commercial/features';
import {
  FREE_PLAN,
  SEED_PLANS,
  cheapestPlanForFeature,
  getSeedPlan,
  resolveCommercialMode,
  validatePlanConfig,
  type PlanConfig,
} from '../../lib/commercial/plans';
import { PRICING_COPY, pickPricingCopy } from '../../lib/commercial/pricing-copy';
import {
  DisabledProvider,
  PaymentDisabledError,
  SandboxProvider,
  selectPaymentProvider,
} from '../../lib/commercial/payment-provider';
import {
  EntitlementError,
  hasFeature,
  requireEntitlement,
  resolveEntitlement,
  type EntitlementSnapshot,
  type SubscriptionRecord,
} from '../../lib/commercial/entitlements';

const OWNER = 'owner@example.com';
const NOW = new Date('2026-12-24T00:00:00.000Z');
const user = { uid: 'user-1', email: 'student@example.com', emailVerified: true };

function sub(over: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    ...over,
  };
}

function flipping<T>(first: T, rest: T) {
  let calls = 0;
  return {
    get value() {
      calls += 1;
      return calls === 1 ? first : rest;
    },
    calls: () => calls,
  };
}

describe('plans2: shared constants are frozen', () => {
  it('feature catalogue and credit costs cannot be mutated', () => {
    assert.ok(Object.isFrozen(FEATURE_KEYS));
    assert.ok(Object.isFrozen(AI_FEATURE_CREDIT_COSTS));
    try { (FEATURE_KEYS as unknown as string[]).push('bogus.feature'); } catch { /* frozen */ }
    try { (AI_FEATURE_CREDIT_COSTS as Record<string, number>)['ai.tutor'] = 0; } catch { /* frozen */ }
    assert.equal(isFeatureKey('bogus.feature'), false);
    assert.equal(creditCostForFeature('ai.tutor'), 1);
  });

  it('seed plans are deep-frozen, including nested prices/quotas/features/text', () => {
    assert.ok(Object.isFrozen(SEED_PLANS));
    for (const plan of SEED_PLANS) {
      assert.ok(Object.isFrozen(plan), plan.id);
      assert.ok(Object.isFrozen(plan.name), plan.id);
      assert.ok(Object.isFrozen(plan.tagline), plan.id);
      assert.ok(Object.isFrozen(plan.prices), plan.id);
      assert.ok(Object.isFrozen(plan.prices[0]), plan.id);
      assert.ok(Object.isFrozen(plan.features), plan.id);
      assert.ok(Object.isFrozen(plan.quotas), plan.id);
    }
    try { (FREE_PLAN.quotas as unknown as Record<string, number>).aiCreditsPerMonth = 9999; } catch { /* frozen */ }
    try { (FREE_PLAN.features as string[]).push('ai.deep_research'); } catch { /* frozen */ }
    assert.equal(FREE_PLAN.quotas.aiCreditsPerMonth, 0);
    assert.ok(!FREE_PLAN.features.includes('ai.deep_research'));
  });

  it('pricing copy is deep-frozen', () => {
    assert.ok(Object.isFrozen(PRICING_COPY));
    assert.ok(Object.isFrozen(PRICING_COPY.banner));
    try { (PRICING_COPY.banner as Record<string, string>).en = 'Payments live!'; } catch { /* frozen */ }
    assert.match(PRICING_COPY.banner.en, /payments are not enabled/);
  });
});

describe('plans2: features / pricing copy declarations', () => {
  it('bogus feature credit cost fails closed, never 0 or a prototype value', () => {
    for (const bogus of ['bogus', '__proto__', 'constructor', '', null, undefined, 1, {}]) {
      assert.equal(
        creditCostForFeature(bogus as never),
        Number.MAX_SAFE_INTEGER,
        String(bogus)
      );
    }
    assert.equal(creditCostForFeature('drafting.studio'), 0);
    assert.equal(creditCostForFeature('ai.deep_research'), 10);
  });

  it('pickPricingCopy: bogus language, malformed/throwing/flipping copy', () => {
    assert.equal(pickPricingCopy(PRICING_COPY.heading, 'fr' as never), PRICING_COPY.heading.en);
    assert.equal(pickPricingCopy(PRICING_COPY.heading, '__proto__' as never), PRICING_COPY.heading.en);
    assert.equal(pickPricingCopy(null as never, 'en'), '');
    assert.equal(pickPricingCopy({ en: 1, pa: 'x', hi: 'y' } as never, 'en'), '');
    const throwing = {};
    Object.defineProperty(throwing, 'en', { get() { throw new Error('boom'); } });
    assert.equal(pickPricingCopy(throwing as never, 'en'), '');
    const flip = flipping('EN', 'HACKED');
    const copy = { pa: 'PA', hi: 'HI' } as Record<string, string>;
    Object.defineProperty(copy, 'en', { get: () => flip.value });
    assert.equal(pickPricingCopy(copy as never, 'bilingual'), 'EN · PA');
    assert.equal(flip.calls(), 1);
  });
});

describe('plans2: validatePlanConfig getters and malformed numbers', () => {
  it('snapshots flipping getters once; throwing getters are errors, not throws', () => {
    const base = structuredClone(SEED_PLANS[1]) as PlanConfig;
    const flip = flipping('student', 'institutional');
    Object.defineProperty(base, 'id', { get: () => flip.value });
    assert.deepEqual(validatePlanConfig(base), []);
    assert.equal(flip.calls(), 1);

    const throwing = structuredClone(SEED_PLANS[1]) as PlanConfig;
    Object.defineProperty(throwing, 'prices', { get() { throw new Error('boom'); } });
    const errors = validatePlanConfig(throwing);
    assert.ok(errors.length > 0);
  });

  it('unsafe integers for version/amount/quota/seats/trial are malformed', () => {
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    for (const mutate of [
      (p: PlanConfig) => { p.version = unsafe; },
      (p: PlanConfig) => { p.prices[0].amountPaise = unsafe; },
      (p: PlanConfig) => { p.quotas.aiCreditsPerMonth = unsafe; },
      (p: PlanConfig) => { p.seatsIncluded = unsafe; },
      (p: PlanConfig) => { p.trialDays = unsafe; },
    ]) {
      const plan = structuredClone(SEED_PLANS[1]) as PlanConfig;
      mutate(plan);
      assert.ok(validatePlanConfig(plan).length > 0);
    }
  });
});

describe('plans2: commercial mode env getters', () => {
  it('throwing/flipping/unrelated getters never enable or throw', () => {
    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'CLPA_COMMERCIAL_MODE', {
      get() { throw new Error('boom'); },
    });
    assert.deepEqual(resolveCommercialMode(throwing as never), {
      mode: 'off', paymentsEnabled: false, externalAiEnabled: false,
    });

    const flip = flipping('live', 'off');
    const env: Record<string, unknown> = {
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
    };
    Object.defineProperty(env, 'CLPA_COMMERCIAL_MODE', { get: () => flip.value });
    const resolved = resolveCommercialMode(env as never);
    assert.equal(flip.calls(), 1);
    assert.equal(resolved.mode, 'live');

    const unrelated: Record<string, unknown> = { CLPA_COMMERCIAL_MODE: 'sandbox' };
    Object.defineProperty(unrelated, 'UNRELATED', { get() { throw new Error('boom'); } });
    assert.equal(resolveCommercialMode(unrelated as never).mode, 'sandbox');
  });

  it('truthy flags and bogus provider declarations never enable live payments', () => {
    for (const flag of ['yes', '1', 'TRUE', ' true ', true, 1]) {
      const r = resolveCommercialMode({
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: flag as never,
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      });
      assert.equal(r.paymentsEnabled, false, String(flag));
    }
    const provider = selectPaymentProvider({
      CLPA_COMMERCIAL_MODE: 'live',
      CLPA_PAYMENTS_ENABLED: 'true',
      CLPA_OWNER_LIVE_APPROVAL: 'true',
      CLPA_PAYMENT_PROVIDER: 'razorpay',
    } as never);
    assert.ok(provider instanceof DisabledProvider);
    assert.equal(provider.kind, 'disabled');
  });
});

describe('plans2: payment provider input snapshot and immutability', () => {
  it('flipping uid/planId getters produce one consistent sandbox session', async () => {
    const uid = flipping('user-1', 'victim');
    const planId = flipping('student', 'institutional');
    const input = {};
    Object.defineProperty(input, 'uid', { get: () => uid.value });
    Object.defineProperty(input, 'planId', { get: () => planId.value });
    const session = await new SandboxProvider().createCheckout(input as never);
    assert.equal(session.uid, 'user-1');
    assert.equal(session.planId, 'student');
    assert.equal(session.amountPaise, 14900);
    assert.equal(session.provider, 'sandbox');
    assert.equal(session.entitlementGranted, false);
  });

  it('throwing checkout getters reject with PaymentDisabledError', async () => {
    const input = {};
    Object.defineProperty(input, 'uid', { get() { throw new Error('boom'); } });
    Object.defineProperty(input, 'planId', { value: 'student' });
    await assert.rejects(
      () => new SandboxProvider().createCheckout(input as never),
      PaymentDisabledError
    );
  });

  it('provider kind and sandbox internals cannot be mutated or injected', async () => {
    const sandbox = new SandboxProvider();
    try { (sandbox as unknown as Record<string, unknown>).kind = 'live'; } catch { /* frozen */ }
    assert.equal(sandbox.kind, 'sandbox');
    assert.equal((sandbox as unknown as Record<string, unknown>).subscriptions, undefined);
    assert.equal((sandbox as unknown as Record<string, unknown>).counter, undefined);
    assert.equal((sandbox as unknown as Record<string, unknown>).webhookSecret, undefined);
    assert.throws(() => sandbox.completeCheckout('sandbox_sub_1'), PaymentDisabledError);
    const disabled = new DisabledProvider();
    try { (disabled as unknown as Record<string, unknown>).kind = 'sandbox'; } catch { /* frozen */ }
    assert.equal(disabled.kind, 'disabled');
    const err = new PaymentDisabledError();
    try { (err as unknown as Record<string, unknown>).code = 'OK'; } catch { /* frozen */ }
    assert.equal(err.code, 'PAYMENTS_DISABLED');
  });

  it('throwing alertOptions getters do not break construction or webhook refusal', async () => {
    const options = {};
    Object.defineProperty(options, 'alertDispatcher', { get() { throw new Error('boom'); } });
    const provider = new SandboxProvider(undefined, options as never);
    await assert.rejects(() => provider.verifyWebhook('{}', null), PaymentDisabledError);
  });

  it('selectPaymentProvider snapshots env; throwing getters select disabled', () => {
    const flip = flipping('sandbox', 'live');
    const env: Record<string, unknown> = {};
    Object.defineProperty(env, 'CLPA_COMMERCIAL_MODE', { get: () => flip.value });
    const provider = selectPaymentProvider(env as never);
    assert.ok(provider instanceof SandboxProvider);
    assert.equal(flip.calls(), 1);

    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'CLPA_COMMERCIAL_MODE', {
      get() { throw new Error('boom'); },
    });
    assert.ok(selectPaymentProvider(throwing as never) instanceof DisabledProvider);

    const secretThrowing: Record<string, unknown> = { CLPA_COMMERCIAL_MODE: 'sandbox' };
    Object.defineProperty(secretThrowing, 'CLPA_SANDBOX_WEBHOOK_SECRET', {
      get() { throw new Error('boom'); },
    });
    assert.ok(selectPaymentProvider(secretThrowing as never) instanceof DisabledProvider);
  });
});

describe('plans2: entitlement declarations', () => {
  it('blank owner/caller emails never grant owner bypass', () => {
    for (const email of ['', '   ']) {
      const snap = resolveEntitlement(
        { uid: 'u', email, emailVerified: true },
        { ownerEmail: email, now: NOW }
      );
      assert.equal(snap.source, 'free-default');
      assert.equal(snap.isOwner, false);
    }
    const noAt = resolveEntitlement(
      { uid: 'u', email: 'owner', emailVerified: true },
      { ownerEmail: 'owner', now: NOW }
    );
    assert.equal(noAt.isOwner, false);
  });

  it('flipping/throwing caller and options getters fail closed without throwing', () => {
    const flip = flipping(true, false);
    const caller = { uid: 'owner-uid', email: OWNER };
    Object.defineProperty(caller, 'emailVerified', { get: () => flip.value });
    const snap = resolveEntitlement(caller as never, { ownerEmail: OWNER, now: NOW });
    assert.equal(flip.calls(), 1);
    assert.equal(snap.source, 'owner');

    const throwing = { uid: 'u', emailVerified: true };
    Object.defineProperty(throwing, 'email', { get() { throw new Error('boom'); } });
    const denied = resolveEntitlement(throwing as never, { ownerEmail: OWNER, now: NOW });
    assert.equal(denied.planId, 'free');
    assert.equal(denied.isOwner, false);

    const badOptions = {};
    Object.defineProperty(badOptions, 'ownerEmail', { get() { throw new Error('boom'); } });
    const denied2 = resolveEntitlement(user, badOptions as never);
    assert.equal(denied2.planId, 'free');
  });

  it('mismatched/draft/bogus plan from getPlan falls back to free', () => {
    const institutional = structuredClone(getSeedPlan('institutional')!) as PlanConfig;
    const mismatch = resolveEntitlement(user, {
      ownerEmail: OWNER, subscription: sub(), now: NOW,
      getPlan: () => institutional,
    });
    assert.equal(mismatch.planId, 'free');

    const draft = structuredClone(getSeedPlan('advocate')!) as PlanConfig;
    draft.status = 'draft';
    assert.equal(
      resolveEntitlement(user, {
        ownerEmail: OWNER, subscription: sub(), now: NOW, getPlan: () => draft,
      }).planId,
      'free'
    );

    const bogus = structuredClone(getSeedPlan('advocate')!) as PlanConfig;
    (bogus.features as string[]).push('bogus.feature');
    (bogus.quotas as unknown as Record<string, unknown>).aiCreditsPerMonth = 'lots';
    assert.equal(
      resolveEntitlement(user, {
        ownerEmail: OWNER, subscription: sub(), now: NOW, getPlan: () => bogus,
      }).planId,
      'free'
    );

    assert.equal(
      resolveEntitlement(user, {
        ownerEmail: OWNER, subscription: sub(), now: NOW,
        getPlan: () => { throw new Error('boom'); },
      }).planId,
      'free'
    );
  });

  it('malformed subscription declarations fall back to free / null org', () => {
    const nonIso = resolveEntitlement(user, {
      ownerEmail: OWNER, now: NOW,
      subscription: sub({ currentPeriodEnd: 'Jan 1 2027' }),
    });
    assert.equal(nonIso.planId, 'free');

    const badOrg = resolveEntitlement(user, {
      ownerEmail: OWNER, now: NOW,
      subscription: sub({ orgId: { evil: true } as never }),
    });
    assert.equal(badOrg.planId, 'advocate');
    assert.equal(badOrg.orgId, null);
  });

  it('hasFeature/requireEntitlement reject bogus, throwing and fractional declarations', () => {
    const base = resolveEntitlement(user, {
      ownerEmail: OWNER, subscription: sub(), now: NOW,
    });
    assert.equal(hasFeature({ ...base, features: ['bogus'] as never }, 'bogus' as never), false);
    const throwing = { ...base };
    Object.defineProperty(throwing, 'features', { get() { throw new Error('boom'); } });
    assert.equal(hasFeature(throwing, 'ai.tutor'), false);

    assert.throws(
      () => requireEntitlement(null as never, 'ai.tutor'),
      (e: unknown) => e instanceof EntitlementError && e.code === 'ENTITLEMENT_REQUIRED'
    );
    assert.throws(
      () => requireEntitlement(
        { ...base, quotas: { ...base.quotas, aiCreditsPerMonth: 10.5 } },
        'ai.tutor', 1
      ),
      (e: unknown) => e instanceof EntitlementError && e.code === 'INSUFFICIENT_CREDITS'
    );
    const flip = flipping({ ...base.quotas }, { ...base.quotas, aiCreditsPerMonth: 0 });
    const snap = { ...base } as EntitlementSnapshot;
    Object.defineProperty(snap, 'quotas', { get: () => flip.value });
    assert.equal(requireEntitlement(snap, 'ai.tutor', 1).planId, 'advocate');
    assert.equal(flip.calls(), 1);
  });

  it('bogus plan/feature lookups stay undefined', () => {
    assert.equal(getSeedPlan('__proto__'), undefined);
    assert.equal(cheapestPlanForFeature('bogus' as never), undefined);
  });
});

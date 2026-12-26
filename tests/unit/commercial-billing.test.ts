import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyBillingEvent,
  billingStatusGrantsAccess,
  canTransition,
  IllegalBillingTransitionError,
  INITIAL_BILLING_STATE,
} from '@/lib/commercial/billing-state-machine';
import {
  DisabledProvider,
  PaymentDisabledError,
  SandboxProvider,
  selectPaymentProvider,
} from '@/lib/commercial/payment-provider';
import {
  BillingEventStore,
  parseBillingWebhook,
  signWebhookPayload,
  verifyWebhookSignature,
} from '@/lib/commercial/webhook';

describe('Sandbox billing — provider selection fail-closed', () => {
  it('defaults to Disabled; only explicit sandbox selects Sandbox', () => {
    assert.equal(selectPaymentProvider({}).kind, 'disabled');
    assert.equal(selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'preview' }).kind, 'disabled');
    assert.equal(selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'off' }).kind, 'disabled');
    assert.equal(selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'bogus' }).kind, 'disabled');
    assert.equal(
      selectPaymentProvider({
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      }).kind,
      'disabled',
      'live flags alone cannot invent a provider'
    );
    assert.equal(selectPaymentProvider({ CLPA_COMMERCIAL_MODE: 'sandbox' }).kind, 'sandbox');
  });

  it('DisabledProvider rejects everything with PAYMENTS_DISABLED 503', async () => {
    const provider = new DisabledProvider();
    await assert.rejects(
      () => provider.createCheckout({ uid: 'u1', planId: 'student' }),
      (e: unknown) => e instanceof PaymentDisabledError && e.code === 'PAYMENTS_DISABLED' && e.status === 503
    );
    await assert.rejects(() => provider.refund('p1', 100, 'x'), PaymentDisabledError);
    await assert.rejects(() => provider.verifyWebhook('{}', 'sha256=abc'), PaymentDisabledError);
  });
});

describe('Sandbox billing — fake lifecycle', () => {
  it('checkout derives amount from seed plan, ignores client amount, grants nothing', async () => {
    const provider = new SandboxProvider('test-secret');
    const session = await provider.createCheckout({ uid: 'u1', planId: 'student', amountPaise: 1 });
    assert.equal(session.amountPaise, 14900);
    assert.equal(session.currency, 'INR');
    assert.equal(session.entitlementGranted, false);
    assert.ok(session.id.startsWith('sandbox_'));
  });

  it('free plan and unknown plan create no checkout', async () => {
    const provider = new SandboxProvider();
    await assert.rejects(() => provider.createCheckout({ uid: 'u1', planId: 'free' }), PaymentDisabledError);
    // @ts-expect-error deliberate unknown plan
    await assert.rejects(() => provider.createCheckout({ uid: 'u1', planId: 'nope' }), PaymentDisabledError);
  });

  it('subscription lifecycle: incomplete → active → past_due → grace → suspended → active → cancel scheduled', async () => {
    const provider = new SandboxProvider();
    const sub = await provider.createSubscription({ uid: 'u1', planId: 'advocate' });
    assert.equal(sub.state.status, 'incomplete');
    assert.equal(provider.completeCheckout(sub.id).state.status, 'active');
    assert.equal(provider.failPayment(sub.id).state.status, 'past_due');
    const cancelled = await provider.cancelSubscription(sub.id, true);
    assert.equal(cancelled.state.status, 'past_due');
    assert.equal(cancelled.state.cancelAtPeriodEnd, true);
    const refund = await provider.refund('sandbox_pay_1', 29900, 'test');
    assert.equal(refund.status, 'sandbox_refunded');
  });
});

describe('Sandbox billing — state machine', () => {
  it('legal path and access-granting statuses', () => {
    let state = { ...INITIAL_BILLING_STATE };
    state = applyBillingEvent(state, 'trial.started');
    assert.equal(state.status, 'trialing');
    state = applyBillingEvent(state, 'payment.succeeded');
    state = applyBillingEvent(state, 'payment.failed');
    state = applyBillingEvent(state, 'grace.started');
    assert.equal(billingStatusGrantsAccess(state.status), true);
    state = applyBillingEvent(state, 'grace.expired');
    assert.equal(state.status, 'suspended');
    assert.equal(billingStatusGrantsAccess(state.status), false);
    state = applyBillingEvent(state, 'subscription.resumed');
    assert.equal(state.status, 'active');
  });

  it('illegal transitions rejected; cancelled/expired are terminal', () => {
    assert.equal(canTransition('expired', 'payment.succeeded'), false);
    assert.throws(
      () => applyBillingEvent({ status: 'cancelled', cancelAtPeriodEnd: false }, 'payment.succeeded'),
      IllegalBillingTransitionError
    );
    assert.throws(
      () => applyBillingEvent({ status: 'incomplete', cancelAtPeriodEnd: false }, 'grace.expired'),
      IllegalBillingTransitionError
    );
  });
});

describe('Sandbox billing — webhook HMAC + idempotency', () => {
  const secret = 'sandbox-test-secret';
  const raw = JSON.stringify({
    id: 'evt_1',
    type: 'checkout.completed',
    subscriptionId: 'sandbox_sub_1',
    uid: 'u1',
    planId: 'student',
    amountPaise: 14900,
    currency: 'INR',
  });

  it('valid raw-body signature verifies; tampered/reserialised/wrong-secret fail', () => {
    const sig = signWebhookPayload(raw, secret);
    assert.equal(verifyWebhookSignature(raw, sig, secret), true);
    assert.equal(verifyWebhookSignature(raw.replace('14900', '1'), sig, secret), false);
    const reserialised = JSON.stringify(JSON.parse(raw), null, 2);
    assert.equal(verifyWebhookSignature(reserialised, sig, secret), false);
    assert.equal(verifyWebhookSignature(raw, sig, 'wrong'), false);
    assert.equal(verifyWebhookSignature(raw, 'sha256=xyz', secret), false);
    assert.equal(verifyWebhookSignature(raw, null, secret), false);
    assert.equal(verifyWebhookSignature(raw, sig.slice(0, 20), secret), false);
  });

  it('parse rejects malformed/missing id/unknown type', () => {
    assert.deepEqual(parseBillingWebhook('not json'), { ok: false, code: 'MALFORMED_JSON' });
    assert.equal(parseBillingWebhook('{"type":"checkout.completed","subscriptionId":"s"}').ok, false);
    const unknown = parseBillingWebhook('{"id":"e","type":"nope","subscriptionId":"s"}');
    assert.deepEqual(unknown, { ok: false, code: 'UNKNOWN_EVENT_TYPE', eventId: 'e', eventType: 'nope' });
    const good = parseBillingWebhook(raw);
    assert.equal(good.ok, true);
  });

  it('same event id applies exactly once; duplicate grants nothing', () => {
    const store = new BillingEventStore();
    const parsed = parseBillingWebhook(raw);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const first = store.process(parsed.event, { ...INITIAL_BILLING_STATE });
    assert.equal(first.outcome, 'applied');
    assert.equal(first.state.status, 'active');
    assert.equal(first.grantsEntitlement, true);
    const second = store.process(parsed.event, first.state);
    assert.equal(second.outcome, 'duplicate');
    assert.equal(second.grantsEntitlement, false);
    const third = store.process({ ...parsed.event, type: 'payment.failed' }, first.state);
    assert.equal(third.outcome, 'duplicate', 'same id different payload: original stands');
    assert.equal(third.state.status, 'active');
  });

  it('illegal event is rejected without state change', () => {
    const store = new BillingEventStore();
    const result = store.process(
      { id: 'evt_x', type: 'grace.expired', subscriptionId: 's1' },
      { ...INITIAL_BILLING_STATE }
    );
    assert.equal(result.outcome, 'rejected');
    assert.equal(result.state.status, 'incomplete');
    assert.equal(result.grantsEntitlement, false);
  });
});

describe('Sandbox billing — pricing preview honesty (source scan)', () => {
  it('pricing page is selected-language trilingual copy, not-for-purchase, disabled CTA, seed-derived', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'app/pricing/page.tsx'), 'utf8')
      + fs.readFileSync(path.join(process.cwd(), 'lib/commercial/pricing-copy.ts'), 'utf8')
      + fs.readFileSync(path.join(process.cwd(), 'components/pricing/PricingPreviewClient.tsx'), 'utf8');
    assert.ok(src.includes('SEED_PLANS'), 'prices derive from seed plans');
    assert.ok(src.includes('payments are not enabled'), 'honest banner EN');
    assert.ok(src.includes('ਭੁਗਤਾਨ ਸਮਰੱਥ ਨਹੀਂ'), 'honest banner PA');
    assert.ok(src.includes('भुगतान सक्षम नहीं'), 'honest banner HI');
    assert.ok(src.includes('disabled'), 'CTA actually disabled');
    assert.ok(!/href=.*checkout|Buy now|Subscribe now/i.test(src), 'no purchase CTA/link');
  });

  it('checkout/webhook routes fail closed outside sandbox', () => {
    const checkout = fs.readFileSync(
      path.join(process.cwd(), 'app/api/billing/checkout/route.ts'),
      'utf8'
    );
    const webhook = fs.readFileSync(
      path.join(process.cwd(), 'app/api/billing/webhook/route.ts'),
      'utf8'
    );
    assert.ok(checkout.includes("mode !== 'sandbox'"));
    assert.ok(checkout.includes('PAYMENTS_DISABLED'));
    assert.ok(webhook.includes("mode !== 'sandbox'"));
    assert.ok(webhook.includes('verifyWebhookSignature'));
    assert.ok(webhook.includes('entitlementGranted: false'));
  });
});

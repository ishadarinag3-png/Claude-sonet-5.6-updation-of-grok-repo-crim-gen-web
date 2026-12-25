import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EntitlementError,
  requireEntitlement,
  resolveEntitlement,
  type SubscriptionRecord,
} from '@/lib/commercial/entitlements';
import { InMemoryEntitlementQuotaStore } from '@/lib/commercial/durable-store.server';
import {
  UsageLedgerError,
  createUsageAccount,
  reserveCredits,
  summarizeUsage,
} from '@/lib/commercial/usage-ledger';
import {
  BillingEventStore,
  BillingEventStoreCapacityError,
  parseBillingWebhook,
} from '@/lib/commercial/webhook';
import { INITIAL_BILLING_STATE } from '@/lib/commercial/billing-state-machine';
import { POST as webhookPost } from '@/app/api/billing/webhook/route';
import { POST as checkoutPost } from '@/app/api/billing/checkout/route';

const OWNER = 'babbushergill73@gmail.com';
const NOW = new Date('2026-12-25T00:00:00.000Z');
const user = { uid: 'user-1', email: 'student@example.com', emailVerified: true };

function sub(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('audit 2026-12-25 security regressions', () => {
  it('future-dated or version-mismatched subscription does not grant paid plan', () => {
    for (const subscription of [
      sub({ currentPeriodStart: '2026-12-26T00:00:00.000Z' }),
      sub({ currentPeriodStart: 'not-a-date' }),
      sub({ currentPeriodStart: '2027-01-02T00:00:00.000Z' }),
      sub({ planVersion: 999 }),
      sub({ planVersion: 0 }),
    ]) {
      const snap = resolveEntitlement(user, { ownerEmail: OWNER, subscription, now: NOW });
      assert.equal(snap.planId, 'free');
      assert.equal(snap.source, 'free-fallback');
    }
  });

  it('NaN, negative and fractional quota costs fail closed', () => {
    const snap = resolveEntitlement(user, { ownerEmail: OWNER, subscription: sub(), now: NOW });
    for (const cost of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => requireEntitlement(snap, 'ai.analyze_doc', cost),
        (err: unknown) => err instanceof EntitlementError && err.code === 'INSUFFICIENT_CREDITS'
      );
    }
  });

  it('existing usage account cannot be given a NaN allowance to bypass credits', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    await store.reserveUsage({
      uid: 'user-1', period: '2026-12', allowance: 1,
      idempotencyKey: 'k1', feature: 'ai.tutor', cost: 1, now: NOW,
    });
    await assert.rejects(
      () => store.reserveUsage({
        uid: 'user-1', period: '2026-12', allowance: Number.NaN,
        idempotencyKey: 'k2', feature: 'ai.tutor', cost: 100, now: NOW,
      }),
      (err: unknown) => err instanceof UsageLedgerError
    );
    await assert.rejects(
      () => store.summarizeUsage('user-1', '2026-12', Number.NaN, NOW),
      (err: unknown) => err instanceof UsageLedgerError
    );
  });

  it('reservation TTL is bounded and prototype-named keys are ordinary keys', () => {
    const account = createUsageAccount('user-1', '2026-12', 10);
    for (const ttlMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 31 * 60_000]) {
      assert.throws(
        () => reserveCredits(account, {
          idempotencyKey: `ttl-${String(ttlMs)}`, feature: 'ai.tutor', cost: 1, ttlMs, now: NOW,
        }),
        (err: unknown) => err instanceof UsageLedgerError
      );
    }
    const result = reserveCredits(account, {
      idempotencyKey: '__proto__', feature: 'ai.tutor', cost: 2, now: NOW,
    });
    assert.equal(Object.hasOwn(result.account.reservations, '__proto__'), true);
    assert.equal(summarizeUsage(result.account, NOW).reserved, 2);
  });

  it('webhook identifiers are bounded and event store capacity fails closed', () => {
    const long = 'x'.repeat(201);
    assert.equal(parseBillingWebhook(JSON.stringify({
      id: long, type: 'checkout.completed', subscriptionId: 's1',
    })).ok, false);
    assert.equal(parseBillingWebhook(JSON.stringify({
      id: 'e1', type: 'checkout.completed', subscriptionId: long,
    })).ok, false);
    const store = new BillingEventStore(1);
    store.process(
      { id: 'e1', type: 'checkout.completed', subscriptionId: 's1' },
      { ...INITIAL_BILLING_STATE }
    );
    assert.throws(
      () => store.process(
        { id: 'e2', type: 'checkout.completed', subscriptionId: 's2' },
        { ...INITIAL_BILLING_STATE }
      ),
      (err: unknown) => err instanceof BillingEventStoreCapacityError
    );
    // Duplicate of a seen event still acks as duplicate at capacity.
    assert.equal(store.process(
      { id: 'e1', type: 'checkout.completed', subscriptionId: 's1' },
      { ...INITIAL_BILLING_STATE }
    ).outcome, 'duplicate');
  });

  it('sandbox webhook rejects oversized body before signature processing', async () => {
    const priorMode = process.env.CLPA_COMMERCIAL_MODE;
    const priorSecret = process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
    process.env.CLPA_COMMERCIAL_MODE = 'sandbox';
    process.env.CLPA_SANDBOX_WEBHOOK_SECRET = 'test-secret';
    try {
      const res = await webhookPost(new Request('http://localhost/api/billing/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-clpa-signature': 'sha256=bad' },
        body: 'x'.repeat(64 * 1024 + 1),
      }));
      assert.equal(res.status, 413);
    } finally {
      if (priorMode === undefined) delete process.env.CLPA_COMMERCIAL_MODE;
      else process.env.CLPA_COMMERCIAL_MODE = priorMode;
      if (priorSecret === undefined) delete process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
      else process.env.CLPA_SANDBOX_WEBHOOK_SECRET = priorSecret;
    }
  });
  it('sandbox checkout requires a verified caller, not a supplied uid', async () => {
    const priorMode = process.env.CLPA_COMMERCIAL_MODE;
    process.env.CLPA_COMMERCIAL_MODE = 'sandbox';
    try {
      const res = await checkoutPost(new Request('http://localhost/api/billing/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uid: 'someone-else', planId: 'advocate' }),
      }));
      assert.equal(res.status, 401);
    } finally {
      if (priorMode === undefined) delete process.env.CLPA_COMMERCIAL_MODE;
      else process.env.CLPA_COMMERCIAL_MODE = priorMode;
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEntitlement, type SubscriptionRecord } from '../../lib/commercial/entitlements';
import {
  PREVIEW_LIFECYCLE_POLICY,
  evaluateOrgSeats,
  planMigrationDecision,
} from '../../lib/commercial/subscription-lifecycle';
import { getSeedPlan } from '../../lib/commercial/plans';
import { BillingEventStore } from '../../lib/commercial/webhook';
import { INITIAL_BILLING_STATE } from '../../lib/commercial/billing-state-machine';

const NOW = new Date('2026-12-25T00:00:00.000Z');
const caller = { uid: 'u1', email: 'a@example.com', emailVerified: true };
function sub(over: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    uid: 'u1', planId: 'advocate', planVersion: 1, status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z', ...over,
  };
}
const resolve = (s: SubscriptionRecord, policy?: object) =>
  resolveEntitlement(caller, { ownerEmail: 'owner@example.com', subscription: s, now: NOW, lifecyclePolicy: policy } as never);

describe('preview lifecycle policy caps', () => {
  it('policy is explicitly preview, not owner-approved live policy', () => {
    assert.equal(PREVIEW_LIFECYCLE_POLICY.mode, 'preview');
    assert.equal(PREVIEW_LIFECYCLE_POLICY.ownerApproved, false);
  });
  it('past_due grace is capped even if record claims years', () => {
    const snap = resolve(sub({ status: 'past_due', graceEndsAt: '2030-01-01T00:00:00.000Z' }));
    assert.equal(snap.planId, 'advocate');
    const cap = Date.parse('2027-01-01T00:00:00.000Z') + PREVIEW_LIFECYCLE_POLICY.pastDueGraceDays * 864e5;
    assert.equal(Date.parse(snap.validUntil!), cap);
  });
  it('past_due beyond cap falls back to free; configurable cap honoured', () => {
    const s = sub({ status: 'past_due', currentPeriodEnd: '2026-12-10T00:00:00.000Z', graceEndsAt: '2030-01-01T00:00:00.000Z' });
    assert.equal(resolve(s).planId, 'free');
    assert.equal(resolve(s, { pastDueGraceDays: 30 }).planId, 'advocate');
    assert.equal(resolve(s, { pastDueGraceDays: Number.NaN }).planId, 'free');
  });
  it('trial length capped from period start', () => {
    const s = sub({ status: 'trialing', currentPeriodStart: '2026-11-01T00:00:00.000Z', currentPeriodEnd: '2027-12-01T00:00:00.000Z' });
    assert.equal(resolve(s).planId, 'free'); // beyond preview trial cap
    assert.equal(resolve(s, { trialDays: 90 }).planId, 'advocate');
  });
});

describe('plan migration / version', () => {
  const advocate = getSeedPlan('advocate')!; const chamber = getSeedPlan('chamber')!;
  const student = getSeedPlan('student')!;
  it('upgrade applies immediately, downgrade at period end', () => {
    assert.equal(planMigrationDecision(sub(), chamber, NOW).effective, 'immediate');
    const down = planMigrationDecision(sub(), student, NOW);
    assert.equal(down.effective, 'period-end');
    assert.equal(down.effectiveAt, '2027-01-01T00:00:00.000Z');
  });
  it('new version of same plan grandfathers until period end; archived target rejected', () => {
    const v2 = { ...advocate, version: 2 };
    assert.equal(planMigrationDecision(sub(), v2, NOW).effective, 'period-end');
    assert.equal(planMigrationDecision(sub(), { ...chamber, status: 'archived' as const }, NOW).effective, 'rejected');
    assert.equal(planMigrationDecision(sub(), advocate, NOW).effective, 'none');
  });
});

describe('org seats', () => {
  const chamber = getSeedPlan('chamber')!;
  it('seats bounded by plan included + preview extra cap; invalid counts fail closed', () => {
    assert.equal(evaluateOrgSeats(chamber, sub({ planId: 'chamber', orgId: 'o1', seats: 6 }), 6).allowed, true);
    assert.equal(evaluateOrgSeats(chamber, sub({ planId: 'chamber', orgId: 'o1', seats: 6 }), 7).allowed, false);
    assert.equal(evaluateOrgSeats(chamber, sub({ planId: 'chamber', orgId: 'o1', seats: 9999 }), 7).seatLimit,
      chamber.seatsIncluded + PREVIEW_LIFECYCLE_POLICY.maxExtraOrgSeats);
    assert.equal(evaluateOrgSeats(chamber, sub({ planId: 'chamber', seats: Number.NaN }), 1).allowed, false);
    assert.equal(evaluateOrgSeats(chamber, sub({ planId: 'chamber', orgId: 'o1' }), 0).allowed, false);
  });
});

describe('webhook replay / out-of-order', () => {
  it('stale event does not resurrect; cancel does not grant', () => {
    const store = new BillingEventStore();
    const ev = (id: string, type: never, createdAt: string) =>
      ({ id, type, subscriptionId: 's1', uid: 'u1', createdAt });
    let r = store.process(ev('e2', 'checkout.completed' as never, '2026-12-25T02:00:00Z'), INITIAL_BILLING_STATE);
    assert.equal(r.outcome, 'applied'); assert.equal(r.grantsEntitlement, true);
    r = store.process(ev('e1', 'subscription.cancelled' as never, '2026-12-25T01:00:00Z'), r.state);
    assert.equal(r.outcome, 'stale'); assert.equal(r.state.status, 'active'); assert.equal(r.grantsEntitlement, false);
    r = store.process(ev('e3', 'subscription.cancelled' as never, '2026-12-25T03:00:00Z'), r.state);
    assert.equal(r.outcome, 'applied'); assert.equal(r.grantsEntitlement, false);
    // replay of applied id with different payload still duplicate, no grant
    r = store.process(ev('e2', 'payment.succeeded' as never, '2026-12-25T04:00:00Z'), r.state);
    assert.equal(r.outcome, 'duplicate'); assert.equal(r.grantsEntitlement, false);
  });
  it('malformed createdAt cannot bypass ordering once a timestamped event applied', () => {
    const store = new BillingEventStore();
    let r = store.process({ id: 'a', type: 'checkout.completed', subscriptionId: 's1', createdAt: '2026-12-25T02:00:00Z' }, INITIAL_BILLING_STATE);
    r = store.process({ id: 'b', type: 'subscription.cancelled', subscriptionId: 's1', createdAt: 'not-a-date' }, r.state);
    assert.equal(r.outcome, 'stale'); assert.equal(r.state.status, 'active');
  });
});

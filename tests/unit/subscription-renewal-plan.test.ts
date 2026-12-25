import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  planSubscriptionRenewal,
  planSubscriptionRenewals,
  RENEWAL_PLAN_POLICY,
  type RenewalPlanInput,
} from '@/lib/commercial/subscription-renewal-plan';

const PERIOD_START = '2026-12-01T00:00:00.000Z';
const PERIOD_END = '2027-01-01T00:00:00.000Z';
const DAY = 86_400_000;
const at = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString();

function input(overrides: Partial<RenewalPlanInput> = {}): RenewalPlanInput {
  return {
    subscription: {
      uid: 'user-1',
      planId: 'advocate',
      planVersion: 1,
      status: 'active',
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
    },
    now: at(PERIOD_END, -10),
    ...overrides,
  };
}
const sub = (o: Record<string, unknown>) =>
  ({ ...input().subscription, ...o }) as RenewalPlanInput['subscription'];

describe('subscription renewal planner (sandbox dry-run only)', () => {
  it('policy is preview, owner-unapproved, payments off', () => {
    assert.equal(RENEWAL_PLAN_POLICY.mode, 'preview');
    assert.equal(RENEWAL_PLAN_POLICY.ownerApproved, false);
    assert.equal(RENEWAL_PLAN_POLICY.paymentsOff, true);
    assert.equal(RENEWAL_PLAN_POLICY.chargeAttempted, false);
  });

  it('active before period end: no action, next action at period end', () => {
    const d = planSubscriptionRenewal(input());
    assert.equal(d.action, 'none');
    assert.equal(d.nextActionAt, PERIOD_END);
    assert.equal(d.dueAt, PERIOD_END);
    assert.equal(d.chargeAttempted, false);
    assert.equal(d.dryRun, true);
    assert.equal(d.provider, 'off');
    assert.equal(d.live, false);
  });

  it('renewal lead window: due before period end when lead days set', () => {
    const d = planSubscriptionRenewal(input({ now: at(PERIOD_END, -2), renewalLeadDays: 3 }));
    assert.equal(d.action, 'renewal-due');
    assert.equal(d.dueAt, at(PERIOD_END, -3));
  });

  it('active at period end: renewal due, grace cap is period end + 7d preview', () => {
    const d = planSubscriptionRenewal(input({ now: PERIOD_END }));
    assert.equal(d.action, 'renewal-due');
    assert.equal(d.graceEndsAt, at(PERIOD_END, 7));
    assert.equal(d.expiresAt, at(PERIOD_END, 7));
    assert.equal(d.dunningStep, null);
  });

  it('active unpaid past grace cap: expiry planned, never charged', () => {
    const d = planSubscriptionRenewal(input({ now: at(PERIOD_END, 7) }));
    assert.equal(d.action, 'expire');
    assert.equal(d.accessUntil, at(PERIOD_END, 7));
    assert.equal(d.chargeAttempted, false);
  });

  it('cancel-at-period-end: no renewal, expiry at period end', () => {
    const before = planSubscriptionRenewal(
      input({ subscription: sub({ cancelAtPeriodEnd: true }) })
    );
    assert.equal(before.action, 'none');
    assert.equal(before.expiresAt, PERIOD_END);
    const after = planSubscriptionRenewal(
      input({ subscription: sub({ cancelAtPeriodEnd: true }), now: PERIOD_END })
    );
    assert.equal(after.action, 'expire');
    assert.equal(after.graceEndsAt, null);
  });

  it('past_due inside grace: grace action with deterministic dunning step', () => {
    const d = planSubscriptionRenewal(
      input({ subscription: sub({ status: 'past_due' }), now: at(PERIOD_END, 3) })
    );
    assert.equal(d.action, 'grace-period');
    assert.equal(d.dunningStep, 2); // offsets [1,3,5]: day 3 is step 2
    assert.equal(d.dunningStepKey, 'dunning-2');
    assert.equal(d.nextActionAt, at(PERIOD_END, 5));
    assert.equal(d.accessUntil, at(PERIOD_END, 7));
  });

  it('past_due claimed grace beyond cap is capped; at cap expiry is planned', () => {
    const s = sub({ status: 'past_due', graceEndsAt: at(PERIOD_END, 60) });
    const inside = planSubscriptionRenewal(input({ subscription: s, now: at(PERIOD_END, 6) }));
    assert.equal(inside.graceEndsAt, at(PERIOD_END, 7));
    assert.equal(inside.action, 'grace-period');
    assert.equal(inside.dunningStep, 3);
    const atCap = planSubscriptionRenewal(input({ subscription: s, now: at(PERIOD_END, 7) }));
    assert.equal(atCap.action, 'expire');
  });

  it('past_due with earlier claimed grace end expires at the earlier instant', () => {
    const s = sub({ status: 'past_due', graceEndsAt: at(PERIOD_END, 2) });
    const d = planSubscriptionRenewal(input({ subscription: s, now: at(PERIOD_END, 2) }));
    assert.equal(d.action, 'expire');
    assert.equal(d.accessUntil, at(PERIOD_END, 2));
  });

  it('grace billing status and suspended status follow the same timeline', () => {
    const grace = planSubscriptionRenewal(
      input({
        subscription: sub({ status: 'past_due', billingStatus: 'grace' }),
        now: at(PERIOD_END, 1),
      })
    );
    assert.equal(grace.action, 'grace-period');
    assert.equal(grace.dunningStep, 1);
    const suspended = planSubscriptionRenewal(
      input({
        subscription: sub({ status: 'past_due', billingStatus: 'suspended' }),
        now: at(PERIOD_END, 8),
      })
    );
    assert.equal(suspended.action, 'expire');
  });

  it('trialing renewal is due at the earlier of period end and trial cap', () => {
    // Preview trial cap is 30 days from period start (2026-12-31), before period end.
    const d = planSubscriptionRenewal(
      input({ subscription: sub({ status: 'trialing' }), now: at(PERIOD_START, 30) })
    );
    assert.equal(d.action, 'renewal-due');
    assert.equal(d.dueAt, at(PERIOD_START, 30));
  });

  it('terminal, paused and incomplete states plan no charge or renewal', () => {
    for (const status of ['cancelled', 'expired'] as const) {
      const d = planSubscriptionRenewal(input({ subscription: sub({ status }), now: PERIOD_END }));
      assert.equal(d.action, 'already-terminal');
      assert.equal(d.nextActionAt, null);
    }
    assert.equal(
      planSubscriptionRenewal(input({ subscription: sub({ status: 'paused' }), now: PERIOD_END }))
        .action,
      'none'
    );
    assert.equal(
      planSubscriptionRenewal(
        input({ subscription: sub({ status: 'active', billingStatus: 'incomplete' }) })
      ).action,
      'none'
    );
  });

  it('live and unknown modes are refused, sandbox stays dry-run', () => {
    const live = planSubscriptionRenewal(input({ mode: 'live', now: PERIOD_END }));
    assert.equal(live.action, 'refused');
    assert.ok(live.reasons.includes('live-mode-refused'));
    assert.equal(live.chargeAttempted, false);
    const bogus = planSubscriptionRenewal(
      input({ mode: 'production' as RenewalPlanInput['mode'] })
    );
    assert.equal(bogus.action, 'refused');
    const sandbox = planSubscriptionRenewal(input({ mode: 'sandbox', now: PERIOD_END }));
    assert.equal(sandbox.action, 'renewal-due');
    assert.equal(sandbox.dryRun, true);
    assert.equal(sandbox.chargeAttempted, false);
  });

  it('invalid dates, ranges and states fail closed as refused', () => {
    const cases: RenewalPlanInput[] = [
      input({ now: 'not-a-date' }),
      input({ subscription: sub({ currentPeriodEnd: '2027-13-01T00:00:00.000Z' }) }),
      input({ subscription: sub({ currentPeriodEnd: PERIOD_START }) }),
      input({ subscription: sub({ status: 'weird' }) }),
      input({ subscription: sub({ billingStatus: 'weird' }) }),
      input({ subscription: sub({ uid: '' }) }),
      input({ subscription: sub({ planVersion: 0 }) }),
      input({ subscription: sub({ status: 'past_due', graceEndsAt: 'junk' }) }),
      input({ renewalLeadDays: -1 }),
      input({ dunningScheduleDays: [3, 1] }),
      input({ dunningScheduleDays: [1, 1] }),
      input({ dunningScheduleDays: [999] }),
    ];
    for (const c of cases) {
      const d = planSubscriptionRenewal(c);
      assert.equal(d.action, 'refused', JSON.stringify(c));
      assert.equal(d.chargeAttempted, false);
      assert.ok(d.reasons.length > 0);
    }
  });

  it('plan keys are idempotent and step-sensitive', () => {
    const a = planSubscriptionRenewal(
      input({ subscription: sub({ status: 'past_due' }), now: at(PERIOD_END, 3) })
    );
    const b = planSubscriptionRenewal(
      input({ subscription: sub({ status: 'past_due' }), now: at(PERIOD_END, 4) })
    );
    assert.equal(a.planKey, b.planKey); // same step window, same key
    const c = planSubscriptionRenewal(
      input({ subscription: sub({ status: 'past_due' }), now: at(PERIOD_END, 5) })
    );
    assert.notEqual(a.planKey, c.planKey);
    assert.ok(a.planKey.startsWith('renewal-plan:v1:'));
  });

  it('batch planning is order-independent and dedupes identical plan keys', () => {
    const due = input({ now: PERIOD_END });
    const other = input({
      subscription: sub({ uid: 'user-2' }),
      now: at(PERIOD_END, -1),
    });
    const forward = planSubscriptionRenewals([due, other, due]);
    const reverse = planSubscriptionRenewals([other, due]);
    assert.equal(forward.length, 2);
    assert.deepEqual(
      forward.map((d) => d.planKey),
      reverse.map((d) => d.planKey)
    );
    assert.ok(forward.every((d) => d.chargeAttempted === false && d.dryRun));
  });

  it('custom dunning schedule and grace override are honoured deterministically', () => {
    const d = planSubscriptionRenewal(
      input({
        subscription: sub({ status: 'past_due' }),
        now: at(PERIOD_END, 2),
        dunningScheduleDays: [2, 4],
        policyOverrides: { pastDueGraceDays: 14 },
      })
    );
    assert.equal(d.dunningStep, 1);
    assert.equal(d.nextActionAt, at(PERIOD_END, 4));
    assert.equal(d.graceEndsAt, at(PERIOD_END, 14));
  });
});

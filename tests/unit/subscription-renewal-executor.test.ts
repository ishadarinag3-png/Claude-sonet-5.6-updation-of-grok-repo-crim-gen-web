import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planSubscriptionRenewal } from '@/lib/commercial/subscription-renewal-plan';
import {
  applyRenewalPlanDecision,
  applyRenewalPlanDecisions,
  createSandboxRenewalState,
  planAndExecuteSandboxRenewal,
  RENEWAL_EXECUTOR_POLICY,
  type SandboxRenewalState,
} from '@/lib/commercial/subscription-renewal-executor';

const START = '2026-12-01T00:00:00.000Z';
const END = '2027-01-01T00:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.parse(END) + days * DAY).toISOString();

function state(overrides: Record<string, unknown> = {}): SandboxRenewalState {
  return createSandboxRenewalState([
    {
      uid: 'user-1',
      planId: 'advocate',
      planVersion: 1,
      status: 'active',
      billingStatus: 'active',
      currentPeriodStart: START,
      currentPeriodEnd: END,
      ...overrides,
    } as never,
  ]);
}

describe('sandbox renewal executor (dry-run only)', () => {
  it('policy: preview, payments off, never charges', () => {
    assert.equal(RENEWAL_EXECUTOR_POLICY.ownerApproved, false);
    assert.equal(RENEWAL_EXECUTOR_POLICY.paymentsOff, true);
    assert.equal(RENEWAL_EXECUTOR_POLICY.chargeAttempted, false);
    assert.equal(RENEWAL_EXECUTOR_POLICY.dryRunOnly, true);
  });

  it('grace-period: past_due moves to grace via billing machine, records dunning', () => {
    const s = state({ status: 'past_due', billingStatus: 'past_due' });
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(3),
    });
    assert.equal(r.outcome, 'applied');
    assert.equal(r.decision.action, 'grace-period');
    assert.equal(r.chargeAttempted, false);
    assert.equal(r.dryRun, true);
    assert.equal(r.live, false);
    const sub = r.state.subscriptions['user-1'];
    assert.equal(sub.billingStatus, 'grace');
    assert.equal(sub.status, 'past_due');
    assert.equal(sub.graceEndsAt, at(7));
    assert.equal(sub.dunningStep, 2);
    assert.equal(sub.lastPlanKey, r.decision.planKey);
    // input state untouched
    assert.equal(s.subscriptions['user-1'].billingStatus, 'past_due');
    assert.deepEqual(s.appliedPlanKeys, []);
  });

  it('expire after grace: status and billing status become expired', () => {
    const s = state({ status: 'past_due', billingStatus: 'grace' });
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(7),
    });
    assert.equal(r.outcome, 'applied');
    assert.equal(r.decision.action, 'expire');
    assert.equal(r.state.subscriptions['user-1'].status, 'expired');
    assert.equal(r.state.subscriptions['user-1'].billingStatus, 'expired');
    assert.equal(r.previousStatus, 'grace');
    assert.equal(r.nextStatus, 'expired');
  });

  it('cancel-at-period-end expiry applies from active', () => {
    const s = state({ cancelAtPeriodEnd: true });
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(0),
    });
    assert.equal(r.decision.action, 'expire');
    assert.equal(r.state.subscriptions['user-1'].status, 'expired');
  });

  it('renewal-due records due/dunning without charging or changing status', () => {
    const s = state();
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(1),
    });
    assert.equal(r.decision.action, 'renewal-due');
    const sub = r.state.subscriptions['user-1'];
    assert.equal(sub.status, 'active');
    assert.equal(sub.renewalDueAt, END);
    assert.equal(sub.dunningStep, 1);
    assert.equal(r.chargeAttempted, false);
  });

  it('none and already-terminal are recorded no-ops', () => {
    const s = state();
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(-10),
    });
    assert.equal(r.decision.action, 'none');
    assert.equal(r.outcome, 'applied');
    assert.equal(r.state.subscriptions['user-1'].status, 'active');
    assert.equal(r.state.subscriptions['user-1'].nextActionAt, END);

    const t = state({ status: 'cancelled', billingStatus: 'cancelled' });
    const rt = planAndExecuteSandboxRenewal(t, {
      subscription: t.subscriptions['user-1'],
      now: at(1),
    });
    assert.equal(rt.decision.action, 'already-terminal');
    assert.equal(rt.state.subscriptions['user-1'].status, 'cancelled');
  });

  it('replay by plan key is an idempotent no-op returning same state', () => {
    const s = state({ status: 'past_due', billingStatus: 'past_due' });
    const decision = planSubscriptionRenewal({
      subscription: s.subscriptions['user-1'],
      now: at(3),
    });
    const first = applyRenewalPlanDecision(s, decision);
    const replay = applyRenewalPlanDecision(first.state, decision);
    assert.equal(first.outcome, 'applied');
    assert.equal(replay.outcome, 'already-applied');
    assert.equal(replay.state, first.state);
    assert.equal(replay.chargeAttempted, false);
  });

  it('live mode refused, state unchanged', () => {
    const s = state();
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: at(1),
      mode: 'live',
    });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    const decision = planSubscriptionRenewal({
      subscription: s.subscriptions['user-1'],
      now: at(1),
    });
    const r2 = applyRenewalPlanDecision(s, decision, { mode: 'live' as never });
    assert.equal(r2.outcome, 'refused');
    assert.ok(r2.reasons.includes('live-mode-refused'));
    assert.equal(r2.state, s);
  });

  it('tampered decision markers fail closed', () => {
    const s = state();
    const decision = planSubscriptionRenewal({
      subscription: s.subscriptions['user-1'],
      now: at(8),
    });
    for (const tamper of [
      { chargeAttempted: true },
      { dryRun: false },
      { live: true },
      { provider: 'razorpay' },
    ]) {
      const r = applyRenewalPlanDecision(s, { ...decision, ...tamper } as never);
      assert.equal(r.outcome, 'refused', JSON.stringify(tamper));
      assert.equal(r.state, s);
    }
  });

  it('state mismatch fails closed: expire plan against already-cancelled sub', () => {
    const active = state();
    const decision = planSubscriptionRenewal({
      subscription: active.subscriptions['user-1'],
      now: at(8),
    });
    assert.equal(decision.action, 'expire');
    const cancelled = state({ status: 'cancelled', billingStatus: 'cancelled' });
    const r = applyRenewalPlanDecision(cancelled, decision);
    assert.equal(r.outcome, 'refused');
    assert.ok(r.reasons.includes('state-mismatch'));
    assert.equal(r.state, cancelled);
  });

  it('unknown uid / plan-key uid mismatch refused', () => {
    const s = state();
    const decision = planSubscriptionRenewal({
      subscription: { ...s.subscriptions['user-1'], uid: 'other' },
      now: at(8),
    });
    const r = applyRenewalPlanDecision(s, decision);
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    const forged = { ...decision, uid: 'user-1' };
    const r2 = applyRenewalPlanDecision(s, forged);
    assert.equal(r2.outcome, 'refused');
    assert.ok(r2.reasons.includes('plan-key-mismatch'));
  });

  it('refused planner decision is not applied or recorded', () => {
    const s = state();
    const r = planAndExecuteSandboxRenewal(s, {
      subscription: s.subscriptions['user-1'],
      now: 'not-a-date',
    });
    assert.equal(r.decision.action, 'refused');
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    assert.deepEqual(r.state.appliedPlanKeys, []);
  });

  it('batch applies sequentially and dedupes replays', () => {
    const s = createSandboxRenewalState([
      { ...state().subscriptions['user-1'] },
      { ...state().subscriptions['user-1'], uid: 'user-2', status: 'past_due', billingStatus: 'past_due' },
    ]);
    const d1 = planSubscriptionRenewal({ subscription: s.subscriptions['user-1'], now: at(8) });
    const d2 = planSubscriptionRenewal({ subscription: s.subscriptions['user-2'], now: at(3) });
    const r = applyRenewalPlanDecisions(s, [d1, d2, d1]);
    assert.deepEqual(
      r.results.map((x) => x.outcome),
      ['applied', 'applied', 'already-applied']
    );
    assert.equal(r.state.subscriptions['user-1'].status, 'expired');
    assert.equal(r.state.subscriptions['user-2'].billingStatus, 'grace');
    assert.equal(r.chargeAttempted, false);
  });

  it('duplicate uid in initial state rejected', () => {
    const sub = state().subscriptions['user-1'];
    assert.throws(() => createSandboxRenewalState([sub, sub]));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSandboxRenewalState,
  type SandboxRenewalState,
  type SandboxRenewalSubscription,
} from '@/lib/commercial/subscription-renewal-executor';
import {
  runRenewalSchedulerDryRun,
  RENEWAL_SCHEDULER_POLICY,
  type RenewalSchedulerSummary,
} from '@/lib/commercial/subscription-renewal-scheduler';

const START = '2026-12-01T00:00:00.000Z';
const END = '2027-01-01T00:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.parse(END) + days * DAY).toISOString();

function sub(uid: string, overrides: Record<string, unknown> = {}): SandboxRenewalSubscription {
  return {
    uid,
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    billingStatus: 'active',
    currentPeriodStart: START,
    currentPeriodEnd: END,
    ...overrides,
  } as SandboxRenewalSubscription;
}

function batchState(): SandboxRenewalState {
  return createSandboxRenewalState([
    sub('user-due'),
    sub('user-grace', { status: 'past_due', billingStatus: 'past_due' }),
    sub('user-later', { currentPeriodEnd: at(30) }),
  ]);
}

describe('renewal scheduler dry-run (preview only)', () => {
  it('policy: preview, payments off, never charges, live refused', () => {
    assert.equal(RENEWAL_SCHEDULER_POLICY.ownerApproved, false);
    assert.equal(RENEWAL_SCHEDULER_POLICY.paymentsOff, true);
    assert.equal(RENEWAL_SCHEDULER_POLICY.chargeAttempted, false);
    assert.equal(RENEWAL_SCHEDULER_POLICY.dryRunOnly, true);
  });

  it('composes planner+executor over a batch with counts-only summary', () => {
    const s = batchState();
    const r = runRenewalSchedulerDryRun(s, Object.values(s.subscriptions), { now: at(3) });
    assert.equal(r.outcome, 'completed');
    assert.equal(r.dryRun, true);
    assert.equal(r.chargeAttempted, false);
    assert.equal(r.provider, 'off');
    assert.equal(r.live, false);
    assert.equal(r.summary.total, 3);
    assert.equal(r.summary.applied, 3);
    assert.equal(r.summary.replays, 0);
    assert.equal(r.summary.refused, 0);
    assert.equal(r.summary.partial, false);
    assert.equal(r.summary.byAction['renewal-due'], 1);
    assert.equal(r.summary.byAction['grace-period'], 1);
    assert.equal(r.summary.byAction['none'], 1);
    assert.equal(r.state.subscriptions['user-grace'].billingStatus, 'grace');
    assert.equal(r.state.appliedPlanKeys.length, 3);
    assert.ok(r.summary.nextRunAt);
    // summary is counts-only: no uid / PII anywhere in it
    const json = JSON.stringify(r.summary);
    for (const uid of ['user-due', 'user-grace', 'user-later']) assert.ok(!json.includes(uid));
    // input state untouched
    assert.deepEqual(s.appliedPlanKeys, []);
  });

  it('deterministic ordering and run key regardless of input order', () => {
    const s = batchState();
    const subs = Object.values(s.subscriptions);
    const a = runRenewalSchedulerDryRun(s, subs, { now: at(3) });
    const b = runRenewalSchedulerDryRun(s, [...subs].reverse(), { now: at(3) });
    assert.deepEqual(
      a.results.map((x) => x.decision.planKey),
      b.results.map((x) => x.decision.planKey)
    );
    assert.equal(a.summary.runKey, b.summary.runKey);
    assert.deepEqual(a.summary, b.summary);
  });

  it('idempotent replay across runs via applied plan keys in state', () => {
    const s = batchState();
    const subs = Object.values(s.subscriptions);
    const first = runRenewalSchedulerDryRun(s, subs, { now: at(3) });
    const second = runRenewalSchedulerDryRun(first.state, subs, { now: at(3) });
    assert.equal(second.outcome, 'completed');
    assert.equal(second.summary.applied, 0);
    assert.equal(second.summary.replays, 3);
    assert.equal(second.summary.refused, 0);
    assert.equal(second.state, first.state); // same reference, no-op
  });

  it('live and unknown modes refuse the whole batch, state unchanged', () => {
    const s = batchState();
    for (const mode of ['live', 'bogus'] as never[]) {
      const r = runRenewalSchedulerDryRun(s, Object.values(s.subscriptions), {
        now: at(3),
        mode,
      });
      assert.equal(r.outcome, 'refused');
      assert.equal(r.state, s);
      assert.equal(r.summary.applied, 0);
      assert.equal(r.summary.refused, 3);
      assert.equal(r.chargeAttempted, false);
      assert.deepEqual(r.results, []);
    }
  });

  it('duplicate uid in batch fails closed: whole run refused, nothing applied', () => {
    const s = batchState();
    const r = runRenewalSchedulerDryRun(s, [sub('user-due'), sub('user-due')], { now: at(3) });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    assert.equal(r.summary.applied, 0);
    assert.equal(r.summary.byRefusalReason['duplicate-uid-in-batch'], 2);
  });

  it('oversize batch fails closed before planning', () => {
    const s = batchState();
    const r = runRenewalSchedulerDryRun(s, Object.values(s.subscriptions), {
      now: at(3),
      maxBatchSize: 2,
    });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    assert.equal(r.summary.byRefusalReason['batch-too-large'], 3);
  });

  it('partial batch: per-item refusals counted, others applied, alert seam counts-only', () => {
    const s = batchState();
    const audits: RenewalSchedulerSummary[] = [];
    const alerts: unknown[] = [];
    const r = runRenewalSchedulerDryRun(
      s,
      [sub('user-due'), sub('user-ghost'), sub('user-bad', { status: 'weird' })],
      {
        now: at(3),
        onAuditSummary: (summary) => audits.push(summary),
        onAlert: (alert) => alerts.push(alert),
      }
    );
    assert.equal(r.outcome, 'partial');
    assert.equal(r.summary.applied, 1);
    assert.equal(r.summary.refused, 2);
    assert.equal(r.summary.partial, true);
    assert.equal(r.summary.byRefusalReason['unknown-subscription'], 1);
    assert.equal(r.summary.byRefusalReason['unknown-status'], 1);
    assert.equal(audits.length, 1);
    assert.deepEqual(audits[0], r.summary);
    assert.equal(alerts.length, 1);
    const alertJson = JSON.stringify(alerts[0]);
    for (const uid of ['user-due', 'user-ghost', 'user-bad']) assert.ok(!alertJson.includes(uid));
    assert.equal(r.auditDelivered, true);
    assert.equal(r.alertDelivered, true);
  });

  it('stale snapshot (differs from state) is refused per item, not applied', () => {
    const s = batchState();
    const stale = sub('user-due', { currentPeriodEnd: at(60) });
    const r = runRenewalSchedulerDryRun(s, [stale], { now: at(3) });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    assert.equal(r.summary.byRefusalReason['stale-snapshot'], 1);
  });

  it('empty batch is a valid no-op tick; no alert, audit still emitted', () => {
    const s = batchState();
    let alerts = 0;
    const r = runRenewalSchedulerDryRun(s, [], {
      now: at(3),
      onAlert: () => alerts++,
    });
    assert.equal(r.outcome, 'completed');
    assert.equal(r.state, s);
    assert.equal(r.summary.total, 0);
    assert.equal(r.summary.nextRunAt, null);
    assert.equal(alerts, 0);
    assert.equal(r.alertDelivered, null);
  });

  it('audit/alert callback failures are flagged, never thrown, outcome unchanged', () => {
    const s = batchState();
    const r = runRenewalSchedulerDryRun(s, [sub('user-ghost')], {
      now: at(3),
      onAuditSummary: () => {
        throw new Error('sink down');
      },
      onAlert: () => {
        throw new Error('sink down');
      },
    });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.auditDelivered, false);
    assert.equal(r.alertDelivered, false);
    assert.equal(r.chargeAttempted, false);
  });

  it('duplicate malformed items reconcile: totals = applied+replays+refused', () => {
    const s = batchState();
    const bad = sub('', { status: 'weird' });
    const r = runRenewalSchedulerDryRun(s, [bad, { ...bad }], { now: at(3) });
    assert.equal(r.summary.total, 2);
    assert.equal(r.summary.applied + r.summary.replays + r.summary.refused, 2);
    assert.equal(r.summary.byRefusalReason['duplicate-plan-key'], 1);
  });

  it('invalid now refuses every item via planner, nothing applied', () => {
    const s = batchState();
    const r = runRenewalSchedulerDryRun(s, Object.values(s.subscriptions), { now: 'not-a-date' });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.state, s);
    assert.equal(r.summary.refused, 3);
    assert.equal(r.summary.byRefusalReason['invalid-now'], 3);
  });
});

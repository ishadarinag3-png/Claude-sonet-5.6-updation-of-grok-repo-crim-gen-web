import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSandboxRenewalState,
  type SandboxRenewalState,
  type SandboxRenewalSubscription,
} from '@/lib/commercial/subscription-renewal-executor';
import {
  InMemoryRenewalTickCheckpointStore,
  RENEWAL_TICK_POLICY,
  renewalTickCheckpointKey,
  renewalTickIdempotencyKey,
  runRenewalSchedulerTick,
  type RenewalTickAuditRecord,
  type RenewalTickCheckpointStore,
} from '@/lib/commercial/subscription-renewal-tick.server';

const START = '2026-12-01T00:00:00.000Z';
const END = '2027-01-01T00:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.parse(END) + days * DAY).toISOString();
// Tick window containing at(3); a second window for a distinct tick.
const WINDOW = { start: at(3), end: at(4) };
const WINDOW2 = { start: at(4), end: at(5) };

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

function harness(store: RenewalTickCheckpointStore = new InMemoryRenewalTickCheckpointStore()) {
  const audits: RenewalTickAuditRecord[] = [];
  return {
    store,
    audits,
    deps: {
      checkpointStore: store,
      auditSink: (record: RenewalTickAuditRecord) => {
        audits.push(record);
      },
    },
  };
}

describe('renewal scheduler tick audit + checkpoint (dry-run only)', () => {
  it('policy: preview, payments off, never charges, owner approval outstanding', () => {
    assert.equal(RENEWAL_TICK_POLICY.ownerApproved, false);
    assert.equal(RENEWAL_TICK_POLICY.paymentsOff, true);
    assert.equal(RENEWAL_TICK_POLICY.dryRunOnly, true);
    assert.equal(RENEWAL_TICK_POLICY.chargeAttempted, false);
  });

  it('commits: runs tick, writes counts-only audit, persists CAS checkpoint', async () => {
    const s = batchState();
    const { store, audits, deps } = harness();
    const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
      now: at(3),
      window: WINDOW,
      ...deps,
    });
    assert.equal(r.outcome, 'committed');
    assert.equal(r.committed, true);
    assert.equal(r.replayed, false);
    assert.equal(r.auditWritten, true);
    assert.equal(r.checkpointWritten, true);
    assert.equal(r.dryRun, true);
    assert.equal(r.chargeAttempted, false);
    assert.equal(r.provider, 'off');
    assert.equal(r.live, false);
    assert.equal(r.paymentsEnabled, false);
    assert.equal(r.summary?.total, 3);
    assert.equal(r.summary?.applied, 3);
    assert.equal(r.state.appliedPlanKeys.length, 3);
    // input state untouched
    assert.deepEqual(s.appliedPlanKeys, []);

    assert.equal(audits.length, 1);
    const audit = audits[0];
    assert.equal(audit.kind, 'renewal-scheduler-tick');
    assert.equal(audit.idempotencyKey, r.idempotencyKey);
    assert.equal(audit.windowStart, WINDOW.start);
    assert.equal(audit.windowEnd, WINDOW.end);
    assert.equal(audit.summary.applied, 3);
    assert.equal(audit.dryRun, true);
    assert.equal(audit.chargeAttempted, false);
    assert.equal(audit.provider, 'off');
    assert.equal(audit.live, false);
    // counts-only: no uid / PII in audit or checkpoint payloads
    const stored = await store.read(renewalTickCheckpointKey(r.idempotencyKey));
    assert.ok(stored);
    for (const payload of [JSON.stringify(audit), JSON.stringify(stored)]) {
      for (const uid of ['user-due', 'user-grace', 'user-later']) {
        assert.ok(!payload.includes(uid), `payload leaked ${uid}`);
      }
    }
    const envelope = stored as Record<string, unknown>;
    assert.equal(envelope.version, 1);
    assert.equal(envelope.idempotencyKey, r.idempotencyKey);
    assert.equal(envelope.sandboxOnly, true);
    assert.equal(envelope.live, false);
    assert.equal(envelope.paymentsEnabled, false);
    assert.equal(envelope.provider, 'off');
  });

  it('idempotency key is deterministic per window+mode and differs across windows', () => {
    const a = renewalTickIdempotencyKey(WINDOW, 'dry-run');
    assert.equal(a, renewalTickIdempotencyKey({ ...WINDOW }, 'dry-run'));
    assert.notEqual(a, renewalTickIdempotencyKey(WINDOW2, 'dry-run'));
    assert.notEqual(a, renewalTickIdempotencyKey(WINDOW, 'sandbox'));
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  it('replayed tick is detected from checkpoint and does not double-apply', async () => {
    const s = batchState();
    const { audits, deps } = harness();
    const first = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
      now: at(3),
      window: WINDOW,
      ...deps,
    });
    assert.equal(first.committed, true);
    // Replay with the ORIGINAL pre-tick state/batch (e.g. scheduler retry):
    // must not re-apply; state returned unchanged, no second audit.
    const replay = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
      now: at(3),
      window: WINDOW,
      ...deps,
    });
    assert.equal(replay.outcome, 'replayed');
    assert.equal(replay.committed, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.state, s);
    assert.equal(replay.scheduler, null);
    assert.equal(replay.auditWritten, false);
    assert.equal(replay.checkpointWritten, false);
    assert.equal(replay.summary?.applied, 3);
    assert.equal(replay.idempotencyKey, first.idempotencyKey);
    assert.equal(audits.length, 1);
    // A different window is a new tick and runs.
    const next = await runRenewalSchedulerTick(first.state, Object.values(first.state.subscriptions), {
      now: at(4),
      window: WINDOW2,
      ...deps,
    });
    assert.equal(next.outcome, 'committed');
    assert.equal(audits.length, 2);
  });

  it('audit sink failure fails closed: not-committed, state withheld, no checkpoint', async () => {
    const s = batchState();
    const store = new InMemoryRenewalTickCheckpointStore();
    const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
      now: at(3),
      window: WINDOW,
      checkpointStore: store,
      auditSink: () => {
        throw new Error('sink down');
      },
    });
    assert.equal(r.outcome, 'not-committed');
    assert.equal(r.committed, false);
    assert.equal(r.reason, 'audit-sink-failed');
    assert.equal(r.state, s); // applied state withheld
    assert.equal(r.auditWritten, false);
    assert.equal(r.checkpointWritten, false);
    assert.equal(await store.read(renewalTickCheckpointKey(r.idempotencyKey)), null);
    // Retry with a healthy sink commits (no double-apply from the failure).
    const { deps } = harness(store);
    const retry = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
      now: at(3),
      window: WINDOW,
      ...deps,
    });
    assert.equal(retry.outcome, 'committed');
    assert.equal(retry.state.appliedPlanKeys.length, 3);
  });

  it('checkpoint CAS conflict/failure fails closed: not-committed, state withheld', async () => {
    const s = batchState();
    for (const behaviour of ['conflict', 'throw'] as const) {
      const audits: RenewalTickAuditRecord[] = [];
      const store: RenewalTickCheckpointStore = {
        kind: 'in-memory',
        durable: false,
        read: async () => null,
        compareAndSwap: async () => {
          if (behaviour === 'throw') throw new Error('store down');
          return false;
        },
      };
      const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
        now: at(3),
        window: WINDOW,
        checkpointStore: store,
        auditSink: (record) => {
          audits.push(record);
        },
      });
      assert.equal(r.outcome, 'not-committed');
      assert.equal(r.committed, false);
      assert.equal(r.reason, behaviour === 'throw' ? 'checkpoint-store-failed' : 'checkpoint-conflict');
      assert.equal(r.state, s);
      assert.equal(r.checkpointWritten, false);
      // Audit carries the idempotency key so a sink can dedupe the retry.
      assert.equal(audits.length, 1);
      assert.equal(audits[0].idempotencyKey, r.idempotencyKey);
    }
  });

  it('corrupt or live-marked checkpoint fails closed before running the tick', async () => {
    const s = batchState();
    const key = renewalTickIdempotencyKey(WINDOW, 'dry-run');
    for (const raw of [
      { garbage: true },
      {
        schemaVersion: 1,
        version: 1,
        idempotencyKey: key,
        windowStart: WINDOW.start,
        windowEnd: WINDOW.end,
        savedAt: at(3),
        mode: 'live',
        sandboxOnly: false,
        live: true,
        paymentsEnabled: true,
        provider: 'razorpay',
        checksum: '0'.repeat(64),
        summary: {},
      },
    ]) {
      const store = new InMemoryRenewalTickCheckpointStore();
      store.seedRawForTests(renewalTickCheckpointKey(key), raw);
      const { audits, deps } = harness(store);
      const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
        now: at(3),
        window: WINDOW,
        ...deps,
      });
      assert.equal(r.outcome, 'not-committed');
      assert.equal(r.reason, 'checkpoint-corrupt');
      assert.equal(r.state, s);
      assert.equal(r.scheduler, null);
      assert.equal(audits.length, 0);
    }
  });

  it('live and unknown modes are refused with no audit or checkpoint writes', async () => {
    const s = batchState();
    for (const mode of ['live', 'bogus'] as never[]) {
      const { store, audits, deps } = harness();
      const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), {
        now: at(3),
        window: WINDOW,
        mode,
        ...deps,
      });
      assert.equal(r.outcome, 'not-committed');
      assert.equal(r.reason, mode === 'live' ? 'live-mode-refused' : 'unknown-mode');
      assert.equal(r.state, s);
      assert.equal(r.scheduler, null);
      assert.equal(audits.length, 0);
      assert.equal(await store.read(renewalTickCheckpointKey(r.idempotencyKey)), null);
    }
  });

  it('invalid window or now outside window fails closed, nothing written', async () => {
    const s = batchState();
    const cases = [
      { now: at(3), window: { start: at(4), end: at(4) } },
      { now: at(3), window: { start: 'not-a-date', end: at(4) } },
      { now: at(5), window: WINDOW },
      { now: at(2), window: WINDOW },
      { now: 'not-a-date', window: WINDOW },
    ];
    for (const c of cases) {
      const { audits, deps } = harness();
      const r = await runRenewalSchedulerTick(s, Object.values(s.subscriptions), { ...c, ...deps });
      assert.equal(r.outcome, 'not-committed');
      assert.equal(r.reason, 'invalid-window');
      assert.equal(r.state, s);
      assert.equal(audits.length, 0);
    }
  });

  it('missing/mismatched deps fail closed; production refuses non-durable store', async () => {
    const s = batchState();
    const batch = Object.values(s.subscriptions);
    const noSink = await runRenewalSchedulerTick(s, batch, {
      now: at(3),
      window: WINDOW,
      checkpointStore: new InMemoryRenewalTickCheckpointStore(),
      auditSink: undefined as never,
    });
    assert.equal(noSink.reason, 'audit-sink-unavailable');
    assert.equal(noSink.state, s);

    const noStore = await runRenewalSchedulerTick(s, batch, {
      now: at(3),
      window: WINDOW,
      checkpointStore: undefined as never,
      auditSink: () => undefined,
    });
    assert.equal(noStore.reason, 'checkpoint-store-unavailable');

    const mismatched: RenewalTickCheckpointStore = {
      kind: 'durable',
      durable: false,
      read: async () => null,
      compareAndSwap: async () => true,
    };
    const bad = await runRenewalSchedulerTick(s, batch, {
      now: at(3),
      window: WINDOW,
      checkpointStore: mismatched,
      auditSink: () => undefined,
    });
    assert.equal(bad.reason, 'checkpoint-store-unavailable');

    const { deps } = harness();
    const prod = await runRenewalSchedulerTick(s, batch, {
      now: at(3),
      window: WINDOW,
      env: { NODE_ENV: 'production' },
      ...deps,
    });
    assert.equal(prod.outcome, 'not-committed');
    assert.equal(prod.reason, 'checkpoint-store-unavailable');
    assert.equal(prod.state, s);
  });

  it('scheduler-refused tick is audited but not checkpointed, retry stays possible', async () => {
    const s = batchState();
    const { store, audits, deps } = harness();
    // Duplicate uid refuses the whole batch in the scheduler.
    const r = await runRenewalSchedulerTick(s, [sub('user-due'), sub('user-due')], {
      now: at(3),
      window: WINDOW,
      ...deps,
    });
    assert.equal(r.outcome, 'not-committed');
    assert.equal(r.reason, 'scheduler-refused');
    assert.equal(r.state, s);
    assert.equal(r.auditWritten, true);
    assert.equal(r.checkpointWritten, false);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].summary.byRefusalReason['duplicate-uid-in-batch'], 2);
    assert.equal(await store.read(renewalTickCheckpointKey(r.idempotencyKey)), null);
  });

  it('partial tick commits checkpoint with refused counts visible', async () => {
    const s = batchState();
    const { audits, deps } = harness();
    // One stale snapshot (period differs from state) + the rest apply.
    const batch = [
      sub('user-due', { currentPeriodEnd: at(10) }),
      sub('user-grace', { status: 'past_due', billingStatus: 'past_due' }),
      sub('user-later', { currentPeriodEnd: at(30) }),
    ];
    const r = await runRenewalSchedulerTick(s, batch, { now: at(3), window: WINDOW, ...deps });
    assert.equal(r.outcome, 'committed');
    assert.equal(r.scheduler?.outcome, 'partial');
    assert.equal(r.summary?.refused, 1);
    assert.equal(r.summary?.partial, true);
    assert.equal(audits[0].summary.byRefusalReason['stale-snapshot'], 1);
  });
});

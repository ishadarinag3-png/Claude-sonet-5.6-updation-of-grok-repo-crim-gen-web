import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingCoordinatorError,
  createSandboxBillingCoordinator,
  type SandboxInvoiceTemplate,
} from '../../lib/commercial/billing-coordinator.server';
import {
  BillingStateError,
  InMemoryBillingStateStore,
  assertBillingStateStore,
  buildBillingStateEnvelope,
  parseBillingStateEnvelope,
  type BillingCoordinatorStatePayload,
  type BillingStateStore,
} from '../../lib/commercial/billing-state-persistence.server';
import {
  InMemoryInvoiceSequenceStore,
  createInvoiceSequenceAllocator,
  type InvoiceSequenceAllocator,
} from '../../lib/commercial/invoice-sequence.server';
import {
  createSandboxRenewalState,
  type SandboxRenewalState,
  type SandboxRenewalSubscription,
} from '../../lib/commercial/subscription-renewal-executor';
import {
  InMemoryRenewalTickCheckpointStore,
  renewalTickCheckpointKey,
  renewalTickIdempotencyKey,
  runRenewalSchedulerTick,
  type RenewalTickAuditRecord,
  type RenewalTickCheckpointStore,
  type RenewalTickOptions,
} from '../../lib/commercial/subscription-renewal-tick.server';

/**
 * Production fail-closed residuals for the renewal tick and the billing
 * coordinator (pattern of acedbf1 / cb609ed / 8151e4c): env:{} must not
 * bypass a production process env, bogus kind/durable declarations and
 * non-boolean flags refuse in every environment, malformed entry-point
 * inputs refuse instead of throwing TypeError or silently defaulting,
 * and declarations are re-checked / snapshotted per operation so a
 * post-construction mutation cannot smuggle a bogus store through.
 * Payments/external AI stay OFF; explicit test declarations and honest
 * durable stores keep working.
 */

const START = '2026-12-01T00:00:00.000Z';
const END = '2027-01-01T00:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.parse(END) + days * DAY).toISOString();
const WINDOW = { start: at(3), end: at(4) };
const SAVED = '2026-12-28T09:00:00.000Z';

async function withProcessEnv(
  vars: Record<string, string | undefined>,
  fn: () => void | Promise<void>,
): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const prior = new Map(Object.keys(vars).map((k) => [k, env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of prior) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
}

function sub(uid: string): SandboxRenewalSubscription {
  return {
    uid,
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    billingStatus: 'active',
    currentPeriodStart: START,
    currentPeriodEnd: END,
  } as SandboxRenewalSubscription;
}

function batchState(): SandboxRenewalState {
  return createSandboxRenewalState([sub('user-due')]);
}

function durableTickStore(
  inner = new InMemoryRenewalTickCheckpointStore(),
): RenewalTickCheckpointStore {
  return {
    kind: 'durable',
    durable: true,
    read: (key) => inner.read(key),
    compareAndSwap: (key, expected, next) => inner.compareAndSwap(key, expected, next),
  };
}

function bogusTickStore(kind: unknown, durable: unknown): {
  store: RenewalTickCheckpointStore;
  reads: () => number;
} {
  let reads = 0;
  const inner = new InMemoryRenewalTickCheckpointStore();
  return {
    reads: () => reads,
    store: {
      kind,
      durable,
      read: async (key: string) => {
        reads += 1;
        return inner.read(key);
      },
      compareAndSwap: (key: string, expected: number | null, next: never) =>
        inner.compareAndSwap(key, expected, next),
    } as unknown as RenewalTickCheckpointStore,
  };
}

async function tickWith(
  overrides: Partial<RenewalTickOptions>,
  state: SandboxRenewalState = batchState(),
): Promise<{ result: Awaited<ReturnType<typeof runRenewalSchedulerTick>>; audits: RenewalTickAuditRecord[]; state: SandboxRenewalState }> {
  const audits: RenewalTickAuditRecord[] = [];
  const result = await runRenewalSchedulerTick(state, Object.values(state.subscriptions), {
    now: at(3),
    window: WINDOW,
    checkpointStore: new InMemoryRenewalTickCheckpointStore(),
    auditSink: (record) => {
      audits.push(record);
    },
    ...overrides,
  });
  return { result, audits, state };
}

const BOGUS_DECLARATIONS: Array<[unknown, unknown]> = [
  ['bogus', false],
  ['bogus', true],
  ['memory', false],
  ['memory', true],
  ['in-memory', 'true'],
  ['in-memory', 1],
  ['in-memory', true],
  ['in-memory', undefined],
  ['durable', 'true'],
  ['durable', 1],
  ['durable', false],
  ['durable', undefined],
  [undefined, false],
  [undefined, true],
  [null, false],
];

describe('renewal tick production fail-closed residuals', () => {
  it('env:{} / omitted NODE_ENV does not bypass a production process env', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      for (const env of [{}, { NODE_ENV: undefined }, undefined]) {
        const { result, audits, state } = await tickWith({ env });
        assert.equal(result.outcome, 'not-committed', JSON.stringify(env));
        assert.equal(result.reason, 'checkpoint-store-unavailable');
        assert.equal(result.state, state);
        assert.equal(result.committed, false);
        assert.equal(audits.length, 0);
      }
      // An honest durable store still commits in production with env:{}.
      const durable = await tickWith({ env: {}, checkpointStore: durableTickStore() });
      assert.equal(durable.result.outcome, 'committed');
      assert.equal(durable.result.paymentsEnabled, false);
      assert.equal(durable.result.live, false);
      // An explicit non-production declaration still runs (test use).
      const explicit = await tickWith({ env: { NODE_ENV: 'test' } });
      assert.equal(explicit.result.outcome, 'committed');
    });
    await withProcessEnv({ NODE_ENV: 'test' }, async () => {
      const { result } = await tickWith({ env: {} });
      assert.equal(result.outcome, 'committed');
    });
  });

  it('malformed env declarations refuse even with a durable store', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const malformed = [
        42,
        'production',
        [],
        null,
        { NODE_ENV: 42 },
        { NODE_ENV: null },
        { NODE_ENV: ['production'] },
        { NODE_ENV: true },
      ];
      for (const env of malformed) {
        const { result, audits, state } = await tickWith({
          env: env as never,
          checkpointStore: durableTickStore(),
        });
        assert.equal(result.outcome, 'not-committed', JSON.stringify(env));
        assert.equal(result.reason, 'checkpoint-store-unavailable');
        assert.equal(result.state, state);
        assert.equal(audits.length, 0);
      }
    });
  });

  it('bogus kind/durable declarations refuse in every environment, before any read', async () => {
    for (const [kind, durable] of BOGUS_DECLARATIONS) {
      for (const env of [{ NODE_ENV: 'test' }, { NODE_ENV: 'production' }]) {
        const { store, reads } = bogusTickStore(kind, durable);
        const { result, audits, state } = await tickWith({ env, checkpointStore: store });
        assert.equal(
          result.outcome,
          'not-committed',
          `kind=${String(kind)} durable=${String(durable)} env=${env.NODE_ENV}`,
        );
        assert.equal(result.reason, 'checkpoint-store-unavailable');
        assert.equal(result.state, state);
        assert.equal(audits.length, 0);
        assert.equal(reads(), 0);
      }
    }
    // Truthy-string durable on an in-memory store must not pass production
    // via a production process env + env:{} either.
    await withProcessEnv({ NODE_ENV: 'production' }, async () => {
      const { store } = bogusTickStore('in-memory', 'true');
      const { result } = await tickWith({ env: {}, checkpointStore: store });
      assert.equal(result.outcome, 'not-committed');
    });
  });

  it('non-boolean compareAndSwap results and undefined reads fail closed', async () => {
    for (const swapped of ['yes', 'false', 1, undefined, null]) {
      const store: RenewalTickCheckpointStore = {
        kind: 'in-memory',
        durable: false,
        read: async () => null,
        compareAndSwap: async () => swapped as never,
      };
      const { result, state } = await tickWith({ env: { NODE_ENV: 'test' }, checkpointStore: store });
      assert.equal(result.outcome, 'not-committed', String(swapped));
      assert.equal(result.reason, 'checkpoint-store-failed');
      assert.equal(result.state, state);
      assert.equal(result.checkpointWritten, false);
      assert.equal(result.auditWritten, true);
    }
    const undefinedRead: RenewalTickCheckpointStore = {
      kind: 'durable',
      durable: true,
      read: async () => undefined as never,
      compareAndSwap: async () => true,
    };
    const { result, audits } = await tickWith({
      env: { NODE_ENV: 'production' },
      checkpointStore: undefinedRead,
    });
    assert.equal(result.outcome, 'not-committed');
    assert.equal(result.reason, 'checkpoint-store-failed');
    assert.equal(audits.length, 0);
  });

  it('malformed options/state/batch/policyOverrides refuse without writes', async () => {
    const state = batchState();
    for (const options of [null, [], 'x', 42]) {
      const result = await runRenewalSchedulerTick(
        state,
        Object.values(state.subscriptions),
        options as never,
      );
      assert.equal(result.outcome, 'not-committed', JSON.stringify(options));
      assert.equal(result.reason, 'invalid-input');
      assert.equal(result.state, state);
    }
    for (const batch of [null, 'x', {}, 42]) {
      const audits: RenewalTickAuditRecord[] = [];
      const result = await runRenewalSchedulerTick(state, batch as never, {
        now: at(3),
        window: WINDOW,
        env: { NODE_ENV: 'test' },
        checkpointStore: new InMemoryRenewalTickCheckpointStore(),
        auditSink: (record) => {
          audits.push(record);
        },
      });
      assert.equal(result.outcome, 'not-committed', JSON.stringify(batch));
      assert.equal(result.reason, 'invalid-input');
      assert.equal(result.state, state);
      assert.equal(audits.length, 0);
    }
    for (const badState of [null, 'x', [], {}]) {
      const audits: RenewalTickAuditRecord[] = [];
      const result = await runRenewalSchedulerTick(badState as never, [], {
        now: at(3),
        window: WINDOW,
        env: { NODE_ENV: 'test' },
        checkpointStore: new InMemoryRenewalTickCheckpointStore(),
        auditSink: (record) => {
          audits.push(record);
        },
      });
      assert.equal(result.outcome, 'not-committed', JSON.stringify(badState));
      assert.equal(result.reason, 'invalid-input');
      assert.equal(audits.length, 0);
    }
    for (const policyOverrides of [
      'x',
      null,
      [],
      { trialDays: '30' },
      { trialDays: 999 },
      { pastDueGraceDays: -1 },
      { maxExtraOrgSeats: 1.5 },
      { ownerApproved: true },
    ]) {
      const { result, audits } = await tickWith({
        env: { NODE_ENV: 'test' },
        policyOverrides: policyOverrides as never,
      });
      assert.equal(result.outcome, 'not-committed', JSON.stringify(policyOverrides));
      assert.equal(result.reason, 'invalid-input');
      assert.equal(audits.length, 0);
    }
    // Well-formed overrides still commit.
    const ok = await tickWith({
      env: { NODE_ENV: 'test' },
      policyOverrides: { trialDays: 14 },
    });
    assert.equal(ok.result.outcome, 'committed');
  });

  it('idempotency/checkpoint key helpers refuse bogus mode and malformed keys', () => {
    for (const mode of ['live', 'bogus', 42, null, undefined]) {
      assert.throws(() => renewalTickIdempotencyKey(WINDOW, mode as never));
    }
    assert.throws(() => renewalTickIdempotencyKey({ start: 'x', end: 'y' }, 'dry-run'));
    assert.throws(() => renewalTickIdempotencyKey(null as never, 'dry-run'));
    for (const key of ['', 'bogus', 'z'.repeat(64), 42, null, undefined]) {
      assert.throws(() => renewalTickCheckpointKey(key as never));
    }
    const key = renewalTickIdempotencyKey(WINDOW, 'dry-run');
    assert.equal(renewalTickCheckpointKey(key), `renewal-tick:v1:${key}`);
  });
});

// --- Billing coordinator residuals ---

function template(): SandboxInvoiceTemplate {
  return {
    supplierStateCode: '03',
    placeOfSupplyStateCode: '03',
    buyerLabel: 'Sandbox Buyer',
    createdAt: '2026-12-25T10:00:00.000Z',
    issuedAt: '2026-12-25T11:00:00.000Z',
    paidAt: '2026-12-26T09:00:00.000Z',
    lines: [
      { description: 'Advocate plan (sandbox)', quantity: 1, unitPricePaise: 99900, gstRateBps: 1800 },
    ],
  };
}

function inMemoryAllocator(): InvoiceSequenceAllocator {
  return createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), {
    env: { NODE_ENV: 'test' },
  });
}

function expectCoordinatorCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof BillingCoordinatorError, String(err));
    assert.equal((err as BillingCoordinatorError).code, code);
    return true;
  });
}

async function expectCoordinatorReject(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof BillingCoordinatorError, String(err));
    assert.equal((err as BillingCoordinatorError).code, code);
    return true;
  });
}

describe('billing coordinator production fail-closed residuals', () => {
  it('allocator declaration mutated after construction refuses per operation', async () => {
    const mutations: Array<(a: Record<string, unknown>) => void> = [
      (a) => { a.kind = 'bogus'; },
      (a) => { a.kind = 'memory'; a.durable = true; },
      (a) => { a.durable = 'yes'; },
      (a) => { a.kind = 'durable'; },
      (a) => { delete a.allocate; },
      (a) => { a.markVoid = 'x'; },
    ];
    for (const mutate of mutations) {
      const allocator = inMemoryAllocator() as unknown as Record<string, unknown>;
      const coordinator = createSandboxBillingCoordinator({
        env: { NODE_ENV: 'test' },
        sequenceAllocator: allocator as unknown as InvoiceSequenceAllocator,
      });
      mutate(allocator);
      expectCoordinatorCode(() => coordinator.snapshot('missing'), 'INVALID_INPUT');
      expectCoordinatorCode(
        () => coordinator.lifecycleCaps({ periodStartMs: 0, periodEndMs: 1 }),
        'INVALID_INPUT',
      );
      await expectCoordinatorReject(
        coordinator.handleBillingEvent(
          {
            id: 'evt_1',
            type: 'checkout.completed',
            subscriptionId: 'sandbox_sub_1',
            createdAt: '2026-12-26T09:00:00.000Z',
          },
          template(),
        ),
        'INVALID_INPUT',
      );
    }
  });

  it('lifecycle overrides are snapshotted; later mutation cannot widen caps', () => {
    const overrides: Record<string, unknown> = { trialDays: 14, ownerApproved: true };
    const coordinator = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: inMemoryAllocator(),
      lifecycleOverrides: overrides as never,
    });
    overrides.trialDays = 90;
    overrides.pastDueGraceDays = 90;
    const caps = coordinator.lifecycleCaps({ periodStartMs: 0, periodEndMs: 0 });
    assert.equal(caps.policy.trialDays, 14);
    assert.equal(caps.policy.pastDueGraceDays, 7);
    assert.equal(caps.policy.ownerApproved, false);
    assert.equal(caps.paymentsEnabled, false);
  });

  it('lifecycleCaps refuses malformed input instead of returning NaN caps', () => {
    const coordinator = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: inMemoryAllocator(),
    });
    for (const input of [
      null,
      'x',
      {},
      { periodStartMs: Number.NaN, periodEndMs: 1 },
      { periodStartMs: 0, periodEndMs: Number.POSITIVE_INFINITY },
      { periodStartMs: '0', periodEndMs: 1 },
      { periodStartMs: 0 },
    ]) {
      expectCoordinatorCode(() => coordinator.lifecycleCaps(input as never), 'INVALID_INPUT');
    }
    const caps = coordinator.lifecycleCaps({ periodStartMs: 0, periodEndMs: DAY });
    assert.ok(Number.isFinite(caps.trialAccessEndsAt));
    assert.ok(Number.isFinite(caps.pastDueGraceCapAt));
  });

  it('malformed operation inputs refuse typed, with no allocation', async () => {
    const allocator = inMemoryAllocator();
    const coordinator = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: allocator,
    });
    const applied = await coordinator.handleBillingEvent(
      {
        id: 'evt_1',
        type: 'checkout.completed',
        subscriptionId: 'sandbox_sub_1',
        createdAt: '2026-12-26T09:00:00.000Z',
      },
      template(),
    );
    assert.equal(applied.outcome, 'applied');

    await expectCoordinatorReject(coordinator.transitionInvoice(null as never), 'INVALID_INPUT');
    await expectCoordinatorReject(coordinator.transitionRefund(null as never), 'INVALID_INPUT');
    await expectCoordinatorReject(
      coordinator.issueInvoice({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'issue-1',
        invoice: undefined as never,
      }),
      'INVALID_INPUT',
    );
    await expectCoordinatorReject(
      coordinator.issueInvoice({
        subscriptionId: 'sandbox_sub_1',
        idempotencyKey: 'issue-2',
        invoice: null as never,
      }),
      'INVALID_INPUT',
    );
    await expectCoordinatorReject(
      coordinator.handleBillingEvent(
        {
          id: 'evt_2',
          type: 'payment.succeeded',
          subscriptionId: 'sandbox_sub_1',
          createdAt: '2026-12-26T10:00:00.000Z',
        },
        null as never,
      ),
      'INVALID_INPUT',
    );
    await expectCoordinatorReject(coordinator.requestRefund(null as never), 'INVALID_INPUT');
    expectCoordinatorCode(() => coordinator.snapshot(42 as never), 'INVALID_INPUT');
    expectCoordinatorCode(() => coordinator.snapshot('' as never), 'INVALID_INPUT');

    const gaps = await allocator.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(gaps.allocatedCount, 1);
    assert.equal(gaps.hasGaps, false);
  });

  it('malformed allocator allocation result refuses typed', async () => {
    for (const allocation of [null, 'x', {}, { sequence: '1' }, { sequence: 0 }, { sequence: 1.5 }]) {
      const allocator = {
        kind: 'in-memory',
        durable: false,
        allocate: async () => allocation,
        markIssued: async () => undefined,
        markVoid: async () => undefined,
        gapReport: async () => {
          throw new Error('unused');
        },
      } as unknown as InvoiceSequenceAllocator;
      const coordinator = createSandboxBillingCoordinator({
        env: { NODE_ENV: 'test' },
        sequenceAllocator: allocator,
      });
      await expectCoordinatorReject(
        coordinator.handleBillingEvent(
          {
            id: 'evt_1',
            type: 'checkout.completed',
            subscriptionId: 'sandbox_sub_1',
            createdAt: '2026-12-26T09:00:00.000Z',
          },
          template(),
        ),
        'INVALID_INPUT',
      );
      // Event not consumed as applied: no subscription invoice recorded.
      assert.equal(coordinator.snapshot('sandbox_sub_1')?.invoices.length ?? 0, 0);
    }
  });

  it('save/restore snapshot the store declaration; flipping durable refuses', async () => {
    const coordinator = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: inMemoryAllocator(),
    });
    // durable reads true during validation, then a truthy string: the
    // result must never carry a non-boolean durable flag.
    let reads = 0;
    const inner = new InMemoryBillingStateStore();
    const flipping: BillingStateStore = {
      kind: 'durable',
      get durable() {
        reads += 1;
        return (reads <= 1 ? true : 'yes') as never;
      },
      read: (key) => inner.read(key),
      compareAndSwap: (key, expected, next) => inner.compareAndSwap(key, expected, next),
    };
    await assert.rejects(
      coordinator.saveState(flipping, { key: 'k', expectedVersion: null, savedAt: SAVED }),
      (err: unknown) =>
        err instanceof BillingStateError && err.code === 'STATE_STORE_UNAVAILABLE',
    );
    // Nothing was written under the key.
    assert.equal(await inner.read('k'), null);
  });
});

describe('billing state persistence declaration snapshot residuals', () => {
  const EMPTY_PAYLOAD: BillingCoordinatorStatePayload = {
    subscriptions: [],
    eventInvoices: [],
    issuedByKey: [],
    refundRequests: [],
    nextRefundSequence: 1,
    eventStore: { seen: [], lastAppliedAt: [], quarantineLog: [] },
    refundLedger: { refunds: [] },
  };

  it('assertBillingStateStore snapshots NODE_ENV and kind/durable once', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, () => {
      let envReads = 0;
      const env = {
        get NODE_ENV() {
          envReads += 1;
          return envReads === 1 ? 'production' : 'test';
        },
      };
      assert.throws(
        () => assertBillingStateStore(new InMemoryBillingStateStore(), { env }),
        (err: unknown) =>
          err instanceof BillingStateError && err.code === 'STATE_STORE_UNAVAILABLE',
      );
      let durableReads = 0;
      const flipping = {
        kind: 'durable',
        get durable() {
          durableReads += 1;
          return durableReads === 1 ? true : 'yes';
        },
        read: async () => null,
        compareAndSwap: async () => true,
      } as unknown as BillingStateStore;
      // One snapshot: the declaration validated is the declaration used.
      assertBillingStateStore(flipping, { env: { NODE_ENV: 'production' } });
      assert.equal(durableReads, 1);
    });
  });

  it('envelope build/parse snapshot mode once; a flipping getter cannot mint live', () => {
    let buildReads = 0;
    const input = {
      payload: EMPTY_PAYLOAD,
      version: 1,
      savedAt: SAVED,
      get mode() {
        buildReads += 1;
        return (buildReads <= 2 ? 'dry-run' : 'live') as never;
      },
    };
    const envelope = buildBillingStateEnvelope(input);
    assert.equal(envelope.mode, 'dry-run');
    assert.equal(envelope.sandboxOnly, true);
    assert.equal(envelope.paymentsEnabled, false);

    let parseReads = 0;
    const raw = {
      ...envelope,
      get mode() {
        parseReads += 1;
        return (parseReads <= 2 ? 'dry-run' : 'live') as never;
      },
    };
    const parsed = parseBillingStateEnvelope(raw);
    assert.equal(parsed.mode, 'dry-run');
    assert.equal(parsed.sandboxOnly, true);
    assert.equal(parsed.paymentsEnabled, false);
  });
});

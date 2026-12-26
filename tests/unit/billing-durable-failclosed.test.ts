import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingCoordinatorError,
  createSandboxBillingCoordinator,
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
  InvoiceSequenceError,
  createInvoiceSequenceAllocator,
  resolveInvoiceSequenceAllocator,
  type InvoiceSequenceAllocator,
  type InvoiceSequenceStore,
} from '../../lib/commercial/invoice-sequence.server';

/**
 * Production fail-closed residuals for the billing stack, following the
 * session (9509931/cb417d3) and consent (57c9b78) pattern: an env object
 * without NODE_ENV must never resolve as non-production (or mask live
 * commercial-mode declarations) when process.env says otherwise,
 * malformed env/options/mode declarations refuse instead of silently
 * defaulting, bogus kind/durable declarations refuse in every
 * environment, and no in-memory store/allocator is accepted in
 * production. Payments stay OFF; sandbox-only guards are unchanged.
 * Explicit non-production declarations and durable stores keep working.
 */

const AT = '2026-12-26T09:00:00.000Z';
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

function durableSequenceStore(
  inner = new InMemoryInvoiceSequenceStore(),
): InvoiceSequenceStore {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function durableStateStore(inner = new InMemoryBillingStateStore()): BillingStateStore {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
}

function bogusStore(kind: unknown, durable: unknown): never {
  const inner = new InMemoryInvoiceSequenceStore();
  return {
    kind,
    durable,
    read: (k: string) => inner.read(k),
    compareAndSwap: (k: string, e: number | null, n: never) =>
      inner.compareAndSwap(k, e, n),
  } as never;
}

const MALFORMED_ENVS = [
  'production',
  42,
  null,
  [],
  { NODE_ENV: 42 },
  { NODE_ENV: null },
] as unknown[];

const BOGUS_DECLARATIONS: Array<[unknown, unknown]> = [
  ['bogus', true],
  ['durable', 'yes'],
  ['in-memory', true],
  ['durable', false],
  ['in-memory', 'yes'],
  [undefined, true],
  ['durable', undefined],
  [undefined, undefined],
];

function assertSequenceUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'STORE_UNAVAILABLE',
  );
}

function assertBillingStateCode(fn: () => unknown, code: string): void {
  assert.throws(
    fn,
    (err: unknown) => err instanceof BillingStateError && err.code === code,
  );
}

async function assertRejectsCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(
    promise,
    (err: unknown) =>
      (err instanceof BillingStateError || err instanceof InvoiceSequenceError) &&
      err.code === code,
  );
}

describe('invoice sequence production fail-closed residuals', () => {
  it('env:{} does not bypass a production process env', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, () => {
      assertSequenceUnavailable(() =>
        createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), { env: {} }),
      );
      assertSequenceUnavailable(() => resolveInvoiceSequenceAllocator({ env: {} }));
      assertSequenceUnavailable(() =>
        resolveInvoiceSequenceAllocator({
          env: {},
          store: new InMemoryInvoiceSequenceStore(),
        }),
      );
      const durable = createInvoiceSequenceAllocator(durableSequenceStore(), { env: {} });
      assert.equal(durable.kind, 'durable');
      assert.equal(durable.durable, true);
      // Explicit non-production declaration still works (pattern parity).
      const dev = createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), {
        env: { NODE_ENV: 'development' },
      });
      assert.equal(dev.kind, 'in-memory');
      assert.equal(dev.durable, false);
    });
    await withProcessEnv({ NODE_ENV: 'test' }, () => {
      const alloc = resolveInvoiceSequenceAllocator({ env: {} });
      assert.equal(alloc.kind, 'in-memory');
      assert.equal(alloc.durable, false);
    });
  });

  it('malformed env/options refuse instead of masking production', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, () => {
      for (const env of MALFORMED_ENVS) {
        assertSequenceUnavailable(() =>
          createInvoiceSequenceAllocator(durableSequenceStore(), { env: env as never }),
        );
        assertSequenceUnavailable(() =>
          resolveInvoiceSequenceAllocator({ env: env as never, store: durableSequenceStore() }),
        );
      }
      for (const options of [null, [], 'x', 42]) {
        assertSequenceUnavailable(() =>
          createInvoiceSequenceAllocator(durableSequenceStore(), options as never),
        );
        assertSequenceUnavailable(() => resolveInvoiceSequenceAllocator(options as never));
      }
    });
  });

  it('bogus kind/durable declarations refuse in every environment', () => {
    for (const [kind, durable] of BOGUS_DECLARATIONS) {
      for (const env of [{ NODE_ENV: 'test' }, { NODE_ENV: 'production' }]) {
        assertSequenceUnavailable(() =>
          createInvoiceSequenceAllocator(bogusStore(kind, durable), { env }),
        );
        assertSequenceUnavailable(() =>
          resolveInvoiceSequenceAllocator({ env, store: bogusStore(kind, durable) }),
        );
      }
    }
  });

  it('resolve refuses a malformed injected store instead of minting in-memory', () => {
    for (const store of [null, 'bogus', {}, []]) {
      assertSequenceUnavailable(() =>
        resolveInvoiceSequenceAllocator({
          env: { NODE_ENV: 'test' },
          store: store as never,
        }),
      );
    }
  });

  it('non-boolean CAS result and undefined read fail closed, allocating nothing', async () => {
    const inner = new InMemoryInvoiceSequenceStore();
    const lyingCas: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: (k) => inner.read(k),
      compareAndSwap: async () => 'yes' as never,
    };
    await assertRejectsCode(
      createInvoiceSequenceAllocator(lyingCas, { env: { NODE_ENV: 'test' } }).allocate({
        series: 'invoice',
        financialYear: '2026-27',
        allocatedAt: AT,
      }),
      'STORE_UNAVAILABLE',
    );
    const undefinedRead: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: async () => undefined as never,
      compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
    };
    await assertRejectsCode(
      createInvoiceSequenceAllocator(undefinedRead, { env: { NODE_ENV: 'test' } }).allocate({
        series: 'invoice',
        financialYear: '2026-27',
        allocatedAt: AT,
      }),
      'STORE_UNAVAILABLE',
    );
    const report = await createInvoiceSequenceAllocator(inner, {
      env: { NODE_ENV: 'test' },
    }).gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(report.highestAllocated, 0);
  });
});

const EMPTY_PAYLOAD: BillingCoordinatorStatePayload = {
  subscriptions: [],
  eventInvoices: [],
  issuedByKey: [],
  refundRequests: [],
  nextRefundSequence: 1,
  eventStore: { seen: [], lastAppliedAt: [], quarantineLog: [] },
  refundLedger: { refunds: [] },
};

describe('billing state persistence production fail-closed residuals', () => {
  it('assertBillingStateStore: env:{} does not bypass production', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, () => {
      assertBillingStateCode(
        () => assertBillingStateStore(new InMemoryBillingStateStore(), { env: {} }),
        'STATE_STORE_UNAVAILABLE',
      );
      assertBillingStateCode(
        () => assertBillingStateStore(new InMemoryBillingStateStore()),
        'STATE_STORE_UNAVAILABLE',
      );
      assertBillingStateStore(durableStateStore(), { env: {} });
      assertBillingStateStore(new InMemoryBillingStateStore(), {
        env: { NODE_ENV: 'development' },
      });
    });
    await withProcessEnv({ NODE_ENV: 'test' }, () => {
      assertBillingStateStore(new InMemoryBillingStateStore(), { env: {} });
    });
  });

  it('assertBillingStateStore refuses malformed env/options and bogus declarations', () => {
    for (const env of MALFORMED_ENVS) {
      assertBillingStateCode(
        () => assertBillingStateStore(durableStateStore(), { env: env as never }),
        'STATE_STORE_UNAVAILABLE',
      );
    }
    for (const options of [null, [], 'x']) {
      assertBillingStateCode(
        () => assertBillingStateStore(durableStateStore(), options as never),
        'STATE_STORE_UNAVAILABLE',
      );
    }
    for (const [kind, durable] of BOGUS_DECLARATIONS) {
      for (const env of [{ NODE_ENV: 'test' }, { NODE_ENV: 'production' }]) {
        assertBillingStateCode(
          () => assertBillingStateStore(bogusStore(kind, durable), { env }),
          'STATE_STORE_UNAVAILABLE',
        );
      }
    }
    assertBillingStateCode(
      () => assertBillingStateStore(null as never, { env: { NODE_ENV: 'test' } }),
      'STATE_STORE_UNAVAILABLE',
    );
  });

  it('buildBillingStateEnvelope validates mode/version/savedAt/payload fail-closed', () => {
    const valid = buildBillingStateEnvelope({
      payload: EMPTY_PAYLOAD,
      version: 1,
      savedAt: SAVED,
      mode: 'sandbox',
    });
    assert.equal(valid.sandboxOnly, true);
    assert.equal(valid.liveIssuance, false);
    assert.equal(valid.paymentsEnabled, false);
    assert.equal(parseBillingStateEnvelope(valid).version, 1);

    assertBillingStateCode(
      () =>
        buildBillingStateEnvelope({
          payload: EMPTY_PAYLOAD,
          version: 1,
          savedAt: SAVED,
          mode: 'live' as never,
        }),
      'LIVE_MODE_REFUSED',
    );
    for (const mode of ['bogus', 'LIVE', 42, null, undefined]) {
      assertBillingStateCode(
        () =>
          buildBillingStateEnvelope({
            payload: EMPTY_PAYLOAD,
            version: 1,
            savedAt: SAVED,
            mode: mode as never,
          }),
        'INVALID_INPUT',
      );
    }
    for (const version of [0, -1, 1.5, '1', Number.NaN]) {
      assertBillingStateCode(
        () =>
          buildBillingStateEnvelope({
            payload: EMPTY_PAYLOAD,
            version: version as never,
            savedAt: SAVED,
            mode: 'dry-run',
          }),
        'INVALID_INPUT',
      );
    }
    for (const savedAt of ['not-a-date', '', 42, null]) {
      assertBillingStateCode(
        () =>
          buildBillingStateEnvelope({
            payload: EMPTY_PAYLOAD,
            version: 1,
            savedAt: savedAt as never,
            mode: 'dry-run',
          }),
        'INVALID_INPUT',
      );
    }
    assertBillingStateCode(
      () => buildBillingStateEnvelope(null as never),
      'INVALID_INPUT',
    );
    for (const payload of [null, [], 'x', {}]) {
      assert.throws(
        () =>
          buildBillingStateEnvelope({
            payload: payload as never,
            version: 1,
            savedAt: SAVED,
            mode: 'dry-run',
          }),
        BillingStateError,
      );
    }
  });

  it('parseBillingStateEnvelope refuses a non-timestamp savedAt', () => {
    const valid = buildBillingStateEnvelope({
      payload: EMPTY_PAYLOAD,
      version: 1,
      savedAt: SAVED,
      mode: 'dry-run',
    });
    assertBillingStateCode(
      () => parseBillingStateEnvelope({ ...valid, savedAt: 'not-a-date' }),
      'STATE_CORRUPT',
    );
  });
});

function inMemoryAllocator(): InvoiceSequenceAllocator {
  return createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), {
    env: { NODE_ENV: 'test' },
  });
}

function durableAllocator(): InvoiceSequenceAllocator {
  return createInvoiceSequenceAllocator(durableSequenceStore(), {
    env: { NODE_ENV: 'production' },
  });
}

describe('billing coordinator production fail-closed residuals', () => {
  it('env:{} does not bypass production or mask live commercial mode', async () => {
    await withProcessEnv({ NODE_ENV: 'production' }, () => {
      assertSequenceUnavailable(() => createSandboxBillingCoordinator({ env: {} }));
      assertSequenceUnavailable(() =>
        createSandboxBillingCoordinator({ env: {}, sequenceAllocator: inMemoryAllocator() }),
      );
      const prod = createSandboxBillingCoordinator({
        env: {},
        sequenceAllocator: durableAllocator(),
      });
      const caps = prod.lifecycleCaps({ periodStartMs: 0, periodEndMs: 86_400_000 });
      assert.equal(caps.sandboxOnly, true);
      assert.equal(caps.paymentsEnabled, false);
      assert.equal(caps.liveIssuance, false);
    });
    await withProcessEnv(
      {
        NODE_ENV: 'test',
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      () => {
        for (const env of [{}, { NODE_ENV: 'test' }]) {
          assert.throws(
            () => createSandboxBillingCoordinator({ env }),
            (err: unknown) =>
              err instanceof BillingCoordinatorError && err.code === 'LIVE_MODE_REFUSED',
          );
        }
        // A complete explicit sandbox declaration still constructs.
        const explicit = createSandboxBillingCoordinator({
          env: {
            NODE_ENV: 'test',
            CLPA_COMMERCIAL_MODE: 'sandbox',
            CLPA_PAYMENTS_ENABLED: 'false',
            CLPA_OWNER_LIVE_APPROVAL: 'false',
          },
        });
        assert.equal(
          explicit.lifecycleCaps({ periodStartMs: 0, periodEndMs: 1 }).paymentsEnabled,
          false,
        );
      },
    );
  });

  it('malformed options/env/mode refuse instead of silently defaulting', () => {
    for (const options of [null, [], 'x', 42]) {
      assert.throws(
        () => createSandboxBillingCoordinator(options as never),
        BillingCoordinatorError,
      );
    }
    for (const env of [...MALFORMED_ENVS, { CLPA_COMMERCIAL_MODE: 42 }, { CLPA_PAYMENTS_ENABLED: true }]) {
      assert.throws(
        () => createSandboxBillingCoordinator({ env: env as never }),
        (err: unknown) =>
          err instanceof BillingCoordinatorError && err.code === 'INVALID_INPUT',
      );
    }
    assert.throws(
      () => createSandboxBillingCoordinator({ env: { NODE_ENV: 'test' }, mode: 'live' }),
      (err: unknown) =>
        err instanceof BillingCoordinatorError && err.code === 'LIVE_MODE_REFUSED',
    );
    for (const mode of ['bogus', 'LIVE', 'Sandbox', 42, null]) {
      assert.throws(
        () =>
          createSandboxBillingCoordinator({
            env: { NODE_ENV: 'test' },
            mode: mode as never,
          }),
        (err: unknown) =>
          err instanceof BillingCoordinatorError && err.code === 'INVALID_INPUT',
      );
    }
  });

  it('injected allocator must declare durable in production; bogus declarations refuse', () => {
    assertSequenceUnavailable(() =>
      createSandboxBillingCoordinator({
        env: { NODE_ENV: 'production' },
        sequenceAllocator: inMemoryAllocator(),
      }),
    );
    const undeclared = {
      allocate: async () => { throw new Error('unused'); },
      markIssued: async () => { throw new Error('unused'); },
      markVoid: async () => { throw new Error('unused'); },
      gapReport: async () => { throw new Error('unused'); },
    } as unknown as InvoiceSequenceAllocator;
    assertSequenceUnavailable(() =>
      createSandboxBillingCoordinator({
        env: { NODE_ENV: 'production' },
        sequenceAllocator: undeclared,
      }),
    );
    const bogusDeclared = {
      ...undeclared,
      kind: 'durable',
      durable: 'yes',
    } as unknown as InvoiceSequenceAllocator;
    assert.throws(
      () =>
        createSandboxBillingCoordinator({
          env: { NODE_ENV: 'test' },
          sequenceAllocator: bogusDeclared,
        }),
      (err: unknown) =>
        err instanceof BillingCoordinatorError && err.code === 'INVALID_INPUT',
    );
    for (const sequenceAllocator of [null, {}, 'x']) {
      assert.throws(
        () =>
          createSandboxBillingCoordinator({
            env: { NODE_ENV: 'test' },
            sequenceAllocator: sequenceAllocator as never,
          }),
        BillingCoordinatorError,
      );
    }
    const prod = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'production' },
      sequenceAllocator: durableAllocator(),
    });
    assert.equal(prod.snapshot('missing'), null);
    const dev = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: inMemoryAllocator(),
    });
    assert.equal(dev.snapshot('missing'), null);
  });

  it('malformed injected eventStore/refundLedger/lifecycleOverrides refuse', () => {
    // {} is a valid empty lifecycle-overrides record, but not a valid
    // event store or refund ledger.
    const cases = {
      eventStore: [null, {}, 'x', []],
      refundLedger: [null, {}, 'x', []],
      lifecycleOverrides: [
        null,
        'x',
        [],
        { trialDays: '30' },
        { trialDays: -1 },
        { pastDueGraceDays: 1.5 },
        { maxExtraOrgSeats: 501 },
      ],
    } as const;
    for (const key of ['eventStore', 'refundLedger', 'lifecycleOverrides'] as const) {
      for (const value of cases[key]) {
        assert.throws(
          () =>
            createSandboxBillingCoordinator({
              env: { NODE_ENV: 'test' },
              [key]: value,
            } as never),
          (err: unknown) =>
            err instanceof BillingCoordinatorError && err.code === 'INVALID_INPUT',
        );
      }
    }
  });

  it('env flipping to production after construction refuses operations', () => {
    const env: Record<string, string | undefined> = { NODE_ENV: 'test' };
    const coordinator = createSandboxBillingCoordinator({
      env,
      sequenceAllocator: inMemoryAllocator(),
    });
    env.NODE_ENV = 'production';
    assertSequenceUnavailable(() => coordinator.snapshot('missing'));
    env.NODE_ENV = 42 as never;
    assert.throws(() => coordinator.snapshot('missing'), BillingCoordinatorError);
  });

  it('save/restore refuse bogus state-store declarations and store failures', async () => {
    const coordinator = createSandboxBillingCoordinator({
      env: { NODE_ENV: 'test' },
      sequenceAllocator: inMemoryAllocator(),
    });
    for (const [kind, durable] of BOGUS_DECLARATIONS) {
      await assertRejectsCode(
        coordinator.saveState(bogusStore(kind, durable), {
          key: 'k',
          expectedVersion: null,
          savedAt: SAVED,
        }),
        'STATE_STORE_UNAVAILABLE',
      );
    }
    const lyingCas: BillingStateStore = {
      kind: 'durable',
      durable: true,
      read: async () => null,
      compareAndSwap: async () => 'yes' as never,
    };
    await assertRejectsCode(
      coordinator.saveState(lyingCas, { key: 'k', expectedVersion: null, savedAt: SAVED }),
      'STATE_STORE_UNAVAILABLE',
    );
    const down: BillingStateStore = {
      kind: 'durable',
      durable: true,
      read: async () => { throw new Error('backend down'); },
      compareAndSwap: async () => { throw new Error('backend down'); },
    };
    await assertRejectsCode(
      coordinator.saveState(down, { key: 'k', expectedVersion: null, savedAt: SAVED }),
      'STATE_STORE_UNAVAILABLE',
    );
    await assertRejectsCode(coordinator.restoreState(down, { key: 'k' }), 'STATE_STORE_UNAVAILABLE');
    // Honest in-memory store outside production still round-trips.
    const store = new InMemoryBillingStateStore();
    const saved = await coordinator.saveState(store, {
      key: 'k',
      expectedVersion: null,
      savedAt: SAVED,
    });
    assert.equal(saved.durable, false);
    assert.equal(saved.paymentsEnabled, false);
  });
});

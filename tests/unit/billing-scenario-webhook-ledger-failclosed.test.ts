import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingScenarioError,
  runSandboxBillingScenario,
} from '../../lib/commercial/billing-scenario.server';
import {
  InMemoryBillingStateStore,
  type BillingStateStore,
} from '../../lib/commercial/billing-state-persistence.server';
import {
  InMemoryInvoiceSequenceStore,
  type InvoiceSequenceStore,
} from '../../lib/commercial/invoice-sequence.server';
import { DurableStoreUnavailableError } from '../../lib/commercial/durable-store.server';
import type {
  FirestoreDocumentReferenceLike,
  FirestoreTransactionClientLike,
  FirestoreTransactionLike,
} from '../../lib/commercial/firestore-durable-store.server';
import { FirestoreWebhookEventLedger } from '../../lib/commercial/webhook-ledger.server';

/**
 * Production/sandbox fail-closed residuals for the sandbox billing
 * scenario runner and the durable webhook ledger, following the billing
 * (956ba69) and consent (57c9b78) pattern:
 *
 * - The scenario must not default to env { NODE_ENV: 'test' } when the
 *   caller passes nothing: that minted sandbox state silently inside a
 *   production process. Omitted env keys resolve against process.env;
 *   an effective production environment refuses the harness before any
 *   write, while an explicit sandbox/test env declaration (the test
 *   use) still runs. Live declarations are never masked.
 * - Malformed scenario options/env/mode/end/refund/ids and bogus
 *   kind/durable store declarations refuse before any write.
 * - The webhook ledger gains the same env contract: env:{}/omitted
 *   keys resolve against process.env, malformed env/options/client/
 *   collection/dispatcher declarations refuse 503, bogus kind/durable
 *   client declarations refuse in every environment, live/payments
 *   declarations refuse (payments OFF), and env/client declarations
 *   are re-checked per operation.
 * - Replay/idempotency guards: malformed events/quarantine inputs and
 *   corrupt snapshots/results fail closed without recording, so a
 *   later valid delivery still applies exactly once; a same-id replay
 *   with a different amount/currency/createdAt/plan is a fingerprint
 *   mismatch and grants nothing.
 */

const LIVE_PROCESS_ENV = {
  CLPA_COMMERCIAL_MODE: 'live',
  CLPA_PAYMENTS_ENABLED: 'true',
  CLPA_OWNER_LIVE_APPROVAL: 'true',
  CLPA_EXTERNAL_AI_ENABLED: undefined,
} as const;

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

function durableStateStore(inner = new InMemoryBillingStateStore()): BillingStateStore {
  return {
    kind: 'durable',
    durable: true,
    read: (k) => inner.read(k),
    compareAndSwap: (k, e, n) => inner.compareAndSwap(k, e, n),
  };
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

async function assertScenarioRejects(
  options: unknown,
  code: string,
): Promise<void> {
  await assert.rejects(
    runSandboxBillingScenario(options as never),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, code, String(err));
      return true;
    },
  );
}

async function assertStoresUntouched(
  stateStore: InMemoryBillingStateStore,
  sequenceStore: InMemoryInvoiceSequenceStore,
): Promise<void> {
  assert.equal(await stateStore.read('sandbox-billing-scenario'), null);
  assert.equal(await sequenceStore.read('sandbox-sequence:invoice:2026-27'), null);
  assert.equal(await sequenceStore.read('sandbox-sequence:credit-note:2026-27'), null);
}

describe('billing scenario: no silent sandbox minting in production', () => {
  it('no env in a production process refuses before any write (in-memory defaults)', async () => {
    const stateStore = new InMemoryBillingStateStore();
    const sequenceStore = new InMemoryInvoiceSequenceStore();
    await withProcessEnv(
      { NODE_ENV: 'production', ...LIVE_PROCESS_ENV, CLPA_COMMERCIAL_MODE: undefined, CLPA_PAYMENTS_ENABLED: undefined, CLPA_OWNER_LIVE_APPROVAL: undefined },
      async () => {
        await assertScenarioRejects({ stateStore, sequenceStore }, 'PRODUCTION_REFUSED');
      },
    );
    await assertStoresUntouched(stateStore, sequenceStore);
  });

  it('no env / env:{} / NODE_ENV:undefined in production refuse even with durable stores', async () => {
    for (const env of [undefined, {}, { NODE_ENV: undefined }]) {
      const stateInner = new InMemoryBillingStateStore();
      const sequenceInner = new InMemoryInvoiceSequenceStore();
      await withProcessEnv(
        { NODE_ENV: 'production', CLPA_COMMERCIAL_MODE: undefined, CLPA_PAYMENTS_ENABLED: undefined, CLPA_OWNER_LIVE_APPROVAL: undefined },
        async () => {
          await assertScenarioRejects(
            {
              ...(env === undefined ? {} : { env }),
              stateStore: durableStateStore(stateInner),
              sequenceStore: durableSequenceStore(sequenceInner),
            },
            'PRODUCTION_REFUSED',
          );
        },
      );
      await assertStoresUntouched(stateInner, sequenceInner);
    }
  });

  it('explicit production env refuses the harness even with durable stores', async () => {
    const stateInner = new InMemoryBillingStateStore();
    const sequenceInner = new InMemoryInvoiceSequenceStore();
    await assertScenarioRejects(
      {
        env: { NODE_ENV: 'production' },
        stateStore: durableStateStore(stateInner),
        sequenceStore: durableSequenceStore(sequenceInner),
      },
      'PRODUCTION_REFUSED',
    );
    await assertStoresUntouched(stateInner, sequenceInner);
  });

  it('live declarations in process.env are never masked by omitted env', async () => {
    const stateStore = new InMemoryBillingStateStore();
    const sequenceStore = new InMemoryInvoiceSequenceStore();
    await withProcessEnv({ NODE_ENV: 'test', ...LIVE_PROCESS_ENV }, async () => {
      await assertScenarioRejects({ stateStore, sequenceStore }, 'LIVE_MODE_REFUSED');
      // Declaring only NODE_ENV must not mask the live CLPA_* keys.
      await assertScenarioRejects(
        { stateStore, sequenceStore, env: { NODE_ENV: 'test' } },
        'LIVE_MODE_REFUSED',
      );
      await assertScenarioRejects(
        { stateStore, sequenceStore, env: {} },
        'LIVE_MODE_REFUSED',
      );
    });
    await assertStoresUntouched(stateStore, sequenceStore);
  });

  it('explicit sandbox env declaration still runs inside a production/live process (test use)', async () => {
    await withProcessEnv({ NODE_ENV: 'production', ...LIVE_PROCESS_ENV }, async () => {
      const result = await runSandboxBillingScenario({
        env: {
          NODE_ENV: 'test',
          CLPA_COMMERCIAL_MODE: 'sandbox',
          CLPA_PAYMENTS_ENABLED: 'false',
          CLPA_OWNER_LIVE_APPROVAL: 'false',
          CLPA_EXTERNAL_AI_ENABLED: 'false',
        },
      });
      assert.equal(result.sandboxOnly, true);
      assert.equal(result.paymentsEnabled, false);
      assert.equal(result.finalStatus, 'cancelled');
    });
  });

  it('no env outside production still runs (process env is the declaration)', async () => {
    await withProcessEnv(
      { NODE_ENV: undefined, CLPA_COMMERCIAL_MODE: undefined, CLPA_PAYMENTS_ENABLED: undefined, CLPA_OWNER_LIVE_APPROVAL: undefined },
      async () => {
        const result = await runSandboxBillingScenario();
        assert.equal(result.finalStatus, 'cancelled');
        assert.equal(result.invoiceCount, 1);
      },
    );
  });
});

describe('billing scenario: malformed declarations refuse before any write', () => {
  it('malformed options/env refuse INVALID_INPUT, never TypeError/defaults', async () => {
    for (const options of [null, [], 'x', 42]) {
      await assertScenarioRejects(options, 'INVALID_INPUT');
    }
    for (const env of ['test', 42, null, [], { NODE_ENV: 42 }, { NODE_ENV: null }, { CLPA_COMMERCIAL_MODE: 42 }]) {
      const stateStore = new InMemoryBillingStateStore();
      const sequenceStore = new InMemoryInvoiceSequenceStore();
      await assertScenarioRejects({ stateStore, sequenceStore, env }, 'INVALID_INPUT');
      await assertStoresUntouched(stateStore, sequenceStore);
    }
  });

  it('bogus mode/end/refund/ids refuse INVALID_INPUT before any write', async () => {
    const cases: Array<Record<string, unknown>> = [
      { mode: 'bogus' },
      { mode: 'LIVE' },
      { mode: 42 },
      { end: 'bogus' },
      { end: 'CANCEL' },
      { end: null },
      { refundAmountPaise: 0 },
      { refundAmountPaise: -1 },
      { refundAmountPaise: 1.5 },
      { refundAmountPaise: Number.NaN },
      { refundAmountPaise: Number.POSITIVE_INFINITY },
      { refundAmountPaise: '10000' },
      { refundAmountPaise: 117883 },
      { refundAmountPaise: null },
      { stateKey: '' },
      { stateKey: null },
      { stateKey: 42 },
      { stateKey: 'x'.repeat(201) },
      { subscriptionId: '' },
      { subscriptionId: 42 },
      { subscriptionId: 'x'.repeat(201) },
    ];
    for (const extra of cases) {
      const stateStore = new InMemoryBillingStateStore();
      const sequenceStore = new InMemoryInvoiceSequenceStore();
      await assertScenarioRejects(
        { stateStore, sequenceStore, env: { NODE_ENV: 'test' }, ...extra },
        'INVALID_INPUT',
      );
      await assertStoresUntouched(stateStore, sequenceStore);
    }
  });

  it('bogus kind/durable state store refuses before the sequence is touched', async () => {
    for (const [kind, durable] of [
      ['bogus', true],
      ['durable', 'yes'],
      ['in-memory', true],
      ['durable', false],
      [undefined, undefined],
    ] as Array<[unknown, unknown]>) {
      const inner = new InMemoryBillingStateStore();
      const sequenceStore = new InMemoryInvoiceSequenceStore();
      const stateStore = {
        kind,
        durable,
        read: (k: string) => inner.read(k),
        compareAndSwap: (k: string, e: number | null, n: never) =>
          inner.compareAndSwap(k, e, n),
      };
      await assert.rejects(
        runSandboxBillingScenario({
          stateStore: stateStore as never,
          sequenceStore,
          env: { NODE_ENV: 'test' },
        }),
        (err: unknown) => typeof (err as { code?: string }).code === 'string',
      );
      await assertStoresUntouched(inner, sequenceStore);
    }
    // Structurally malformed stores likewise.
    for (const stateStore of [null, 'x', { kind: 'in-memory', durable: false }]) {
      const sequenceStore = new InMemoryInvoiceSequenceStore();
      await assert.rejects(
        runSandboxBillingScenario({
          stateStore: stateStore as never,
          sequenceStore,
          env: { NODE_ENV: 'test' },
        }),
      );
      assert.equal(await sequenceStore.read('sandbox-sequence:invoice:2026-27'), null);
    }
  });

  it('bogus kind/durable sequence store refuses before state is touched', async () => {
    for (const [kind, durable] of [
      ['bogus', true],
      ['durable', 'yes'],
      ['in-memory', true],
    ] as Array<[unknown, unknown]>) {
      const stateStore = new InMemoryBillingStateStore();
      const inner = new InMemoryInvoiceSequenceStore();
      const sequenceStore = {
        kind,
        durable,
        read: (k: string) => inner.read(k),
        compareAndSwap: (k: string, e: number | null, n: never) =>
          inner.compareAndSwap(k, e, n),
      };
      await assert.rejects(
        runSandboxBillingScenario({
          stateStore,
          sequenceStore: sequenceStore as never,
          env: { NODE_ENV: 'test' },
        }),
      );
      await assertStoresUntouched(stateStore, inner);
    }
  });

  it('declared env flipping to production mid-run refuses at the restart', async () => {
    const inner = new InMemoryBillingStateStore();
    const env: Record<string, string | undefined> = { NODE_ENV: 'test' };
    const stateStore: BillingStateStore = {
      kind: 'in-memory',
      durable: false,
      read: (k) => inner.read(k),
      compareAndSwap: (k, e, n) => {
        env.NODE_ENV = 'production';
        return inner.compareAndSwap(k, e, n);
      },
    };
    await assert.rejects(
      runSandboxBillingScenario({ stateStore, env }),
      (err: unknown) => typeof (err as { code?: string }).code === 'string',
    );
  });

  it('scenario errors are BillingScenarioError with a stable code', async () => {
    await assert.rejects(
      runSandboxBillingScenario({ end: 'bogus' } as never),
      (err: unknown) =>
        err instanceof BillingScenarioError && err.code === 'INVALID_INPUT',
    );
  });
});

/** Serialised, staged-write mock: the atomicity contract a real client owes. */
class MockFirestore implements FirestoreTransactionClientLike {
  readonly durable = true;
  docs = new Map<string, Record<string, unknown>>();
  private queue: Promise<unknown> = Promise.resolve();
  doc(path: string): FirestoreDocumentReferenceLike {
    return { path };
  }
  runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const staged = new Map<string, Record<string, unknown>>();
      const clone = <V,>(v: V): V => JSON.parse(JSON.stringify(v)) as V;
      const tx: FirestoreTransactionLike = {
        get: async (ref) => {
          const data = staged.get(ref.path) ?? this.docs.get(ref.path);
          return {
            exists: data !== undefined,
            data: () => (data === undefined ? undefined : clone(data)),
          };
        },
        set: (ref, data) => staged.set(ref.path, clone(data)),
      };
      const result = await fn(tx);
      for (const [p, d] of staged) this.docs.set(p, d);
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function assertLedgerUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof DurableStoreUnavailableError && err.status === 503,
  );
}

async function assertLedgerRejects(promise: Promise<unknown>): Promise<void> {
  await assert.rejects(
    promise,
    (err: unknown) =>
      err instanceof DurableStoreUnavailableError && err.status === 503,
  );
}

const EVENT = {
  id: 'evt_1',
  type: 'checkout.completed' as const,
  subscriptionId: 's1',
  createdAt: '2026-12-25T01:00:00Z',
};

describe('webhook ledger: malformed options/client/collections refuse 503', () => {
  it('malformed options and client shapes refuse, never TypeError', () => {
    for (const options of [null, [], 'x', 42, {}, { client: null }, { client: 'x' }]) {
      assertLedgerUnavailable(
        () => new FirestoreWebhookEventLedger(options as never),
      );
    }
    const backend = new MockFirestore();
    for (const client of [
      { durable: true },
      { durable: true, doc: backend.doc.bind(backend) },
      { durable: true, runTransaction: backend.runTransaction.bind(backend) },
      { durable: true, doc: 'x', runTransaction: backend.runTransaction.bind(backend) },
    ]) {
      assertLedgerUnavailable(
        () => new FirestoreWebhookEventLedger({ client: client as never }),
      );
    }
  });

  it('bogus kind/durable client declarations refuse in every environment', () => {
    for (const [kind, durable] of [
      ['bogus', true],
      ['in-memory', true],
      ['durable', 'yes'],
      ['durable', false],
      ['durable', undefined],
      ['in-memory', false],
      [undefined, 'yes'],
      [undefined, false],
    ] as Array<[unknown, unknown]>) {
      const client = new MockFirestore() as unknown as Record<string, unknown>;
      client.kind = kind;
      Object.defineProperty(client, 'durable', { value: durable, writable: true });
      assertLedgerUnavailable(
        () => new FirestoreWebhookEventLedger({ client: client as never }),
      );
    }
    // Exact durable declaration and the legacy no-kind durable client pass.
    const declared = new MockFirestore() as unknown as Record<string, unknown>;
    declared.kind = 'durable';
    const a = new FirestoreWebhookEventLedger({ client: declared as never });
    assert.equal(a.durable, true);
    assert.equal(a.kind, 'durable');
    const b = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    assert.equal(b.kind, 'durable');
  });

  it('non-string / malformed collection names refuse (no RegExp coercion)', () => {
    for (const name of [42, null, {}, '', 'a/b', 'has space', 'x'.repeat(101)]) {
      assertLedgerUnavailable(
        () =>
          new FirestoreWebhookEventLedger({
            client: new MockFirestore(),
            eventsCollection: name as never,
          }),
      );
      assertLedgerUnavailable(
        () =>
          new FirestoreWebhookEventLedger({
            client: new MockFirestore(),
            subscriptionsCollection: name as never,
          }),
      );
    }
  });

  it('malformed alert dispatcher refuses', () => {
    for (const alertDispatcher of [42, 'x', {}, { dispatch: 'x' }, []]) {
      assertLedgerUnavailable(
        () =>
          new FirestoreWebhookEventLedger({
            client: new MockFirestore(),
            alertDispatcher: alertDispatcher as never,
          }),
      );
    }
  });
});

describe('webhook ledger: env contract (env:{} never masks process.env)', () => {
  it('live declarations refuse construction: omitted env, env:{}, NODE_ENV-only', async () => {
    await withProcessEnv({ NODE_ENV: 'test', ...LIVE_PROCESS_ENV }, async () => {
      for (const env of [undefined, {}, { NODE_ENV: 'test' }, { NODE_ENV: undefined }]) {
        assertLedgerUnavailable(
          () =>
            new FirestoreWebhookEventLedger({
              client: new MockFirestore(),
              ...(env === undefined ? {} : { env }),
            }),
        );
      }
    });
  });

  it('explicit sandbox/off env declaration overrides a live process env', async () => {
    await withProcessEnv({ NODE_ENV: 'production', ...LIVE_PROCESS_ENV }, async () => {
      const ledger = new FirestoreWebhookEventLedger({
        client: new MockFirestore(),
        env: {
          NODE_ENV: 'test',
          CLPA_COMMERCIAL_MODE: 'sandbox',
          CLPA_PAYMENTS_ENABLED: 'false',
          CLPA_OWNER_LIVE_APPROVAL: 'false',
          CLPA_EXTERNAL_AI_ENABLED: 'false',
        },
      });
      const result = await ledger.process(EVENT);
      assert.equal(result.outcome, 'applied');
    });
  });

  it('production env with a durable client works; env:{} resolves production from process', async () => {
    const explicit = new FirestoreWebhookEventLedger({
      client: new MockFirestore(),
      env: { NODE_ENV: 'production' },
    });
    assert.equal((await explicit.process(EVENT)).outcome, 'applied');
    await withProcessEnv(
      { NODE_ENV: 'production', CLPA_COMMERCIAL_MODE: undefined, CLPA_PAYMENTS_ENABLED: undefined, CLPA_OWNER_LIVE_APPROVAL: undefined },
      async () => {
        const ledger = new FirestoreWebhookEventLedger({
          client: new MockFirestore(),
          env: {},
        });
        assert.equal((await ledger.process(EVENT)).outcome, 'applied');
      },
    );
  });

  it('malformed env declarations refuse 503', () => {
    for (const env of ['production', 42, null, [], { NODE_ENV: 42 }, { CLPA_COMMERCIAL_MODE: null }]) {
      assertLedgerUnavailable(
        () =>
          new FirestoreWebhookEventLedger({
            client: new MockFirestore(),
            env: env as never,
          }),
      );
    }
  });

  it('env flipping to live after construction refuses process/quarantine, writes nothing', async () => {
    const backend = new MockFirestore();
    const env: Record<string, string | undefined> = { NODE_ENV: 'test' };
    const ledger = new FirestoreWebhookEventLedger({ client: backend, env });
    env.CLPA_COMMERCIAL_MODE = 'live';
    env.CLPA_PAYMENTS_ENABLED = 'true';
    env.CLPA_OWNER_LIVE_APPROVAL = 'true';
    await assertLedgerRejects(ledger.process(EVENT));
    await assertLedgerRejects(ledger.quarantine('evt_u', 'provider.future_event'));
    assert.equal(backend.docs.size, 0);
  });

  it('process env flipping to live refuses an env:{} ledger', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend, env: {} });
    await withProcessEnv({ NODE_ENV: 'test', ...LIVE_PROCESS_ENV }, async () => {
      await assertLedgerRejects(ledger.process(EVENT));
    });
    assert.equal(backend.docs.size, 0);
  });

  it('client kind/durable mutated after construction refuses per operation', async () => {
    const backend = new MockFirestore() as unknown as Record<string, unknown> & MockFirestore;
    const ledger = new FirestoreWebhookEventLedger({ client: backend as never });
    backend.kind = 'in-memory';
    await assertLedgerRejects(ledger.process(EVENT));
    assert.equal(backend.docs.size, 0);
    delete backend.kind;
    Object.defineProperty(backend, 'durable', { value: false, writable: true });
    await assertLedgerRejects(ledger.process(EVENT));
    assert.equal(backend.docs.size, 0);
  });
});

describe('webhook ledger: replay/idempotency guards fail closed', () => {
  it('malformed events refuse 503, record nothing, later valid delivery applies once', async () => {
    const malformed: unknown[] = [
      null,
      [],
      'evt',
      {},
      { ...EVENT, id: 42 },
      { ...EVENT, id: '' },
      { ...EVENT, id: 'x'.repeat(201) },
      { ...EVENT, subscriptionId: 42 },
      { ...EVENT, subscriptionId: '' },
      { ...EVENT, subscriptionId: 'x'.repeat(201) },
      { ...EVENT, type: 'bogus.event' },
      { ...EVENT, type: 'checkout' },
      { ...EVENT, type: 42 },
      { ...EVENT, createdAt: 'not-a-date' },
      { ...EVENT, createdAt: 42 },
      { ...EVENT, amountPaise: -1 },
      { ...EVENT, amountPaise: 1.5 },
      { ...EVENT, amountPaise: '100' },
      { ...EVENT, uid: 42 },
      { ...EVENT, planId: 42 },
      { ...EVENT, currency: 42 },
    ];
    for (const event of malformed) {
      const backend = new MockFirestore();
      const ledger = new FirestoreWebhookEventLedger({ client: backend });
      await assertLedgerRejects(ledger.process(event as never));
      assert.equal(backend.docs.size, 0, JSON.stringify(event));
      const applied = await ledger.process(EVENT);
      assert.equal(applied.outcome, 'applied');
      assert.equal(applied.grantsEntitlement, true);
      const dup = await ledger.process(EVENT);
      assert.equal(dup.outcome, 'duplicate');
      assert.equal(dup.grantsEntitlement, false);
    }
  });

  it('same-id replay with different amount/currency/createdAt/plan is a fingerprint mismatch', async () => {
    for (const over of [
      { amountPaise: 1 },
      { currency: 'USD' },
      { createdAt: '2026-12-25T02:00:00Z' },
      { planId: 'chamber' },
      { uid: 'someone-else' },
    ]) {
      const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
      const first = await ledger.process({
        ...EVENT,
        uid: 'u1',
        planId: 'advocate',
        amountPaise: 99900,
        currency: 'INR',
      });
      assert.equal(first.outcome, 'applied');
      const replay = await ledger.process({
        ...EVENT,
        uid: 'u1',
        planId: 'advocate',
        amountPaise: 99900,
        currency: 'INR',
        ...over,
      });
      assert.equal(replay.outcome, 'duplicate', JSON.stringify(over));
      assert.equal(replay.fingerprintMismatch, true, JSON.stringify(over));
      assert.equal(replay.grantsEntitlement, false);
    }
    // Identical replay is not a mismatch.
    const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    await ledger.process({ ...EVENT, amountPaise: 99900, currency: 'INR' });
    const dup = await ledger.process({ ...EVENT, amountPaise: 99900, currency: 'INR' });
    assert.equal(dup.fingerprintMismatch, false);
  });

  it('duplicate returns the prior recorded state after later state moved on', async () => {
    const ledger = new FirestoreWebhookEventLedger({ client: new MockFirestore() });
    await ledger.process(EVENT);
    const cancelled = await ledger.process({
      id: 'evt_2',
      type: 'subscription.cancelled',
      subscriptionId: 's1',
      createdAt: '2026-12-25T02:00:00Z',
    });
    assert.equal(cancelled.state.status, 'cancelled');
    const replay = await ledger.process(EVENT);
    assert.equal(replay.outcome, 'duplicate');
    assert.equal(replay.state.status, 'active');
    assert.equal(replay.grantsEntitlement, false);
  });

  it('malformed quarantine inputs refuse 503 and record nothing', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend });
    for (const [eventId, eventType] of [
      [42, 'provider.future_event'],
      ['', 'provider.future_event'],
      ['x'.repeat(201), 'provider.future_event'],
      ['evt_u', 42],
      ['evt_u', null],
      ['evt_u', ''],
    ] as Array<[unknown, unknown]>) {
      await assertLedgerRejects(
        ledger.quarantine(eventId as never, eventType as never),
      );
    }
    assert.equal(backend.docs.size, 0);
    const q = await ledger.quarantine('evt_u', 'provider.future_event');
    assert.equal(q.outcome, 'quarantined');
    const dup = await ledger.quarantine('evt_u', 'provider.future_event');
    assert.equal(dup.outcome, 'duplicate');
    assert.equal(dup.priorOutcome, 'quarantined');
    const later = await ledger.process({ ...EVENT, id: 'evt_u' });
    assert.equal(later.outcome, 'duplicate');
    assert.equal(later.priorOutcome, 'quarantined');
    assert.equal(later.grantsEntitlement, false);
  });

  it('corrupt snapshot/ref/result shapes fail closed 503', async () => {
    const corruptClients: Array<Record<string, unknown>> = [
      // doc() returns malformed refs
      { durable: true, doc: () => null, runTransaction: async () => ({}) },
      { durable: true, doc: () => ({}), runTransaction: async () => ({}) },
      { durable: true, doc: () => ({ path: 42 }), runTransaction: async () => ({}) },
      // snapshot malformed
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({ get: async () => null, set: () => undefined }),
      },
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({ get: async () => ({ exists: 'yes', data: () => ({}) }), set: () => undefined }),
      },
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({ get: async () => ({ exists: true, data: 'x' }), set: () => undefined }),
      },
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({ get: async () => ({ exists: true, data: () => [] }), set: () => undefined }),
      },
      // transaction result malformed
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async () => null,
      },
      {
        durable: true,
        doc: (path: string) => ({ path }),
        runTransaction: async () => ({ outcome: 'bogus', state: { status: 'active', cancelAtPeriodEnd: false }, grantsEntitlement: true }),
      },
    ];
    for (const client of corruptClients) {
      const ledger = new FirestoreWebhookEventLedger({ client: client as never });
      await assertLedgerRejects(ledger.process(EVENT));
    }
  });

  it('corrupt stored records refuse: empty fingerprint, bad watermark', async () => {
    const backend = new MockFirestore();
    const ledger = new FirestoreWebhookEventLedger({ client: backend });
    await ledger.process(EVENT);
    for (const [path, data] of [...backend.docs]) {
      if (path.includes('evt_')) backend.docs.set(path, { ...data, fingerprint: '' });
    }
    await assertLedgerRejects(ledger.process(EVENT));

    const backend2 = new MockFirestore();
    const ledger2 = new FirestoreWebhookEventLedger({ client: backend2 });
    await ledger2.process(EVENT);
    for (const [path, data] of [...backend2.docs]) {
      if (path.includes('sub_')) backend2.docs.set(path, { ...data, lastAppliedAtMs: -5 });
    }
    await assertLedgerRejects(
      ledger2.process({
        id: 'evt_2',
        type: 'payment.failed',
        subscriptionId: 's1',
        createdAt: '2026-12-25T02:00:00Z',
      }),
    );
  });
});

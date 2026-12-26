import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemorySearchIndexAdapter,
  SearchIndexError,
  SearchIndexUnavailableError,
  resolveSearchIndexAdapter,
  searchPageCursorFingerprint,
  type SearchDocument,
} from '../../lib/search/search-index-adapter';
import {
  createDurableIndexApplyLedger,
  InMemoryIndexApplyLedgerStore,
  indexApplyLedgerKey,
  IndexApplyLedgerError,
  resolveDurableIndexApplyLedger,
} from '../../lib/search/index-apply-ledger.server';

// Production fail-closed residuals (pattern of b9757d4 / cb609ed):
// env:{} must not bypass the production check, and bogus
// kind/backend/durable declarations must never read as durable.
// Indexing stays OFF by default; Gate 0 open, Level A 0.

const FP = 'a'.repeat(64);
const key = (n: number) => n.toString(16).padStart(64, '0');
const guest = { kind: 'guest' } as const;

function doc(overrides: Partial<SearchDocument> = {}): SearchDocument {
  return {
    id: 'DOC-1',
    title: 'Synthetic bail principles (sample record)',
    court: 'supreme_court',
    decisionDate: '2025-01-15',
    citation: null,
    cnr: null,
    authenticationLevel: 'B',
    sourceLabel: 'Fixture sample — not a real judgment record',
    visibility: 'public',
    requiredFeature: null,
    text: 'Synthetic passage: bail is the rule.',
    ...overrides,
  };
}

function durableAdapter(overrides: Record<string, unknown> = {}) {
  return {
    backend: 'opensearch',
    durable: true,
    index: async () => ({ indexed: true, id: 'x', replaced: false }),
    indexMany: async () => [],
    delete: async () => ({ deleted: false, id: 'x' }),
    search: async () => ({ total: 0, limit: 20, offset: 0, results: [] }),
    health: async () => ({
      status: 'ok',
      backend: 'opensearch',
      durable: true,
      documentCount: 0,
    }),
    ...overrides,
  };
}

function durableStore(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'durable',
    durable: true,
    read: async () => null,
    compareAndSwap: async () => true,
    ...overrides,
  };
}

function withProcessNodeEnv<T>(value: string | undefined, fn: () => T): T {
  const env = process.env as Record<string, string | undefined>;
  const prior = env.NODE_ENV;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
  try {
    return fn();
  } finally {
    if (prior === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prior;
  }
}

const unavailable = (e: unknown) =>
  e instanceof SearchIndexUnavailableError && e.status === 503;
const ledgerUnavailable = (e: unknown) =>
  e instanceof IndexApplyLedgerError && e.code === 'STORE_UNAVAILABLE' && e.status === 503;

describe('search adapter resolver fail-closed residuals', () => {
  it('env:{} in a production process does not mint the in-memory adapter', () => {
    withProcessNodeEnv('production', () => {
      assert.throws(() => resolveSearchIndexAdapter({ env: {} }), unavailable);
      assert.throws(() => resolveSearchIndexAdapter({}), unavailable);
      assert.throws(
        () =>
          resolveSearchIndexAdapter({
            env: {},
            adapter: new InMemorySearchIndexAdapter() as never,
          }),
        unavailable,
      );
      // A genuine durable adapter is still accepted with env:{}.
      const adapter = durableAdapter();
      assert.equal(
        resolveSearchIndexAdapter({ env: {}, adapter: adapter as never }),
        adapter as never,
      );
    });
  });

  it('an explicit NODE_ENV declaration still wins over the process env', () => {
    withProcessNodeEnv('production', () => {
      const dev = resolveSearchIndexAdapter({ env: { NODE_ENV: 'test' } });
      assert.equal(dev.backend, 'in-memory-reference');
      assert.equal(dev.durable, false);
    });
    withProcessNodeEnv('test', () => {
      assert.equal(resolveSearchIndexAdapter({ env: {} }).durable, false);
      assert.throws(
        () => resolveSearchIndexAdapter({ env: { NODE_ENV: 'production' } }),
        unavailable,
      );
    });
  });

  it('bogus backend/durable declarations are refused, in production and out', () => {
    const bogus: unknown[] = [
      durableAdapter({ durable: 'yes' }),
      durableAdapter({ durable: 1 }),
      durableAdapter({ backend: 'volatile' }),
      durableAdapter({ backend: 'in-memory-reference', durable: true }),
      durableAdapter({ backend: 'opensearch', durable: false }),
      durableAdapter({ backend: undefined, durable: 'true' }),
      durableAdapter({ search: undefined }),
      durableAdapter({ index: 'nope' }),
      durableAdapter({ indexMany: undefined }),
      durableAdapter({ delete: undefined }),
      durableAdapter({ health: undefined }),
      durableAdapter({ searchPage: 'nope' }),
      null,
      'opensearch',
      [],
    ];
    for (const adapter of bogus) {
      assert.throws(
        () =>
          resolveSearchIndexAdapter({
            env: { NODE_ENV: 'production' },
            adapter: adapter as never,
          }),
        unavailable,
      );
      assert.throws(
        () =>
          resolveSearchIndexAdapter({
            env: { NODE_ENV: 'test' },
            adapter: adapter as never,
          }),
        unavailable,
      );
    }
    // Omitted backend with boolean durable:true (existing fakes) is kept.
    const omitted = durableAdapter({ backend: undefined });
    assert.equal(
      resolveSearchIndexAdapter({
        env: { NODE_ENV: 'production' },
        adapter: omitted as never,
      }),
      omitted as never,
    );
    // A consistent non-durable adapter is refused by this resolver as before.
    assert.throws(
      () =>
        resolveSearchIndexAdapter({
          env: { NODE_ENV: 'test' },
          adapter: new InMemorySearchIndexAdapter() as never,
        }),
      unavailable,
    );
  });

  it('malformed options/env/alertDispatcher fail closed with a typed 503', () => {
    for (const options of [null, 'x', [], 42]) {
      assert.throws(
        () => resolveSearchIndexAdapter(options as never),
        unavailable,
      );
    }
    for (const env of [null, 'production', [], { NODE_ENV: 123 }, { NODE_ENV: {} }, { CLPA_SEARCH_BACKEND: 123 }]) {
      assert.throws(
        () => resolveSearchIndexAdapter({ env: env as never }),
        unavailable,
      );
    }
    for (const alertDispatcher of ['x', {}, { dispatch: 'nope' }, 42]) {
      assert.throws(
        () =>
          resolveSearchIndexAdapter({
            env: { NODE_ENV: 'test' },
            alertDispatcher: alertDispatcher as never,
          }),
        unavailable,
      );
    }
  });
});

describe('in-memory search adapter entry points fail closed', () => {
  it('malformed constructor options cannot disable the capacity bound', () => {
    for (const options of [
      null,
      'x',
      { maxDocuments: Number.NaN },
      { maxDocuments: -1 },
      { maxDocuments: 1.5 },
      { maxDocuments: '5' },
      { now: 'x' },
    ]) {
      assert.throws(
        () => new InMemorySearchIndexAdapter(options as never),
        unavailable,
      );
    }
    assert.ok(new InMemorySearchIndexAdapter({ maxDocuments: 0 }));
  });

  it('indexMany validates the whole batch before mutating anything', async () => {
    const index = new InMemorySearchIndexAdapter();
    await assert.rejects(
      index.indexMany(null as never),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT',
    );
    await assert.rejects(
      index.indexMany([doc(), doc({ id: 'DOC-2', decisionDate: '15-01-2025' })]),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_DOCUMENT',
    );
    assert.equal((await index.search({ query: 'bail', principal: guest })).total, 0);

    const capped = new InMemorySearchIndexAdapter({ maxDocuments: 1 });
    await assert.rejects(
      capped.indexMany([doc(), doc({ id: 'DOC-2' })]),
      unavailable,
    );
    assert.equal((await capped.health()).documentCount, 0);
  });

  it('malformed search requests refuse with a typed error, never TypeError', async () => {
    const index = new InMemorySearchIndexAdapter();
    await index.index(doc());
    for (const request of [null, 'bail', [], { query: 42, principal: guest }]) {
      await assert.rejects(
        index.search(request as never),
        (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
      );
    }
    await assert.rejects(
      index.search({ query: 'bail', principal: guest, signal: 'x' as never }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
    );
    await assert.rejects(
      index.searchPage(
        { query: 'bail', principal: guest },
        { cursorSecret: 's'.repeat(32), nowMs: Number.NaN },
      ),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
    );
    await assert.rejects(
      index.searchPage(
        { query: 'bail', principal: guest },
        { cursorSecret: 's'.repeat(32), cursorTtlMs: Number.NaN },
      ),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
    );
    // A clock returning NaN must not silently disable the timeout bound.
    const nanClock = new InMemorySearchIndexAdapter({ now: () => Number.NaN });
    await assert.rejects(
      nanClock.search({ query: 'bail', principal: guest }),
      (e: unknown) => e instanceof SearchIndexError,
    );
    assert.throws(
      () => searchPageCursorFingerprint(null as never),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
    );
    assert.throws(
      () =>
        searchPageCursorFingerprint({
          query: 'bail',
          principal: guest,
          levels: 42 as never,
        }),
      (e: unknown) => e instanceof SearchIndexError && e.code === 'INVALID_QUERY',
    );
  });
});

describe('index apply ledger fail-closed residuals', () => {
  it('env:{} in a production process does not accept or mint in-memory state', () => {
    withProcessNodeEnv('production', () => {
      assert.throws(
        () => createDurableIndexApplyLedger(new InMemoryIndexApplyLedgerStore(), { env: {} }),
        ledgerUnavailable,
      );
      assert.throws(() => resolveDurableIndexApplyLedger({ env: {} }), ledgerUnavailable);
      assert.throws(
        () =>
          resolveDurableIndexApplyLedger({
            env: {},
            store: new InMemoryIndexApplyLedgerStore(),
          }),
        ledgerUnavailable,
      );
      assert.ok(
        createDurableIndexApplyLedger(durableStore() as never, { env: {} }),
      );
      assert.ok(
        resolveDurableIndexApplyLedger({ env: {}, store: durableStore() as never }),
      );
    });
  });

  it('an explicit NODE_ENV declaration still wins over the process env', () => {
    withProcessNodeEnv('production', () => {
      assert.ok(
        createDurableIndexApplyLedger(new InMemoryIndexApplyLedgerStore(), {
          env: { NODE_ENV: 'test' },
        }),
      );
      assert.ok(resolveDurableIndexApplyLedger({ env: { NODE_ENV: 'test' } }));
    });
    withProcessNodeEnv('test', () => {
      assert.ok(resolveDurableIndexApplyLedger({ env: {} }));
      assert.throws(
        () => resolveDurableIndexApplyLedger({ env: { NODE_ENV: 'production' } }),
        ledgerUnavailable,
      );
    });
  });

  it('bogus kind/durable declarations are refused, in production and out', () => {
    const bogus: unknown[] = [
      durableStore({ kind: 'volatile' }),
      durableStore({ durable: 'yes' }),
      durableStore({ durable: 1 }),
      durableStore({ kind: 'in-memory', durable: true }),
      durableStore({ kind: 'durable', durable: false }),
      durableStore({ kind: undefined, durable: 'true' }),
      durableStore({ read: undefined }),
      durableStore({ compareAndSwap: 'nope' }),
      null,
      'durable',
      [],
    ];
    for (const store of bogus) {
      assert.throws(
        () =>
          createDurableIndexApplyLedger(store as never, {
            env: { NODE_ENV: 'production' },
          }),
        ledgerUnavailable,
      );
      assert.throws(
        () =>
          createDurableIndexApplyLedger(store as never, {
            env: { NODE_ENV: 'test' },
          }),
        ledgerUnavailable,
      );
      assert.throws(
        () =>
          resolveDurableIndexApplyLedger({
            env: { NODE_ENV: 'test' },
            store: store as never,
          }),
        ledgerUnavailable,
      );
    }
    // Omitted kind with boolean durable:true (existing fakes) is kept,
    // and a consistent in-memory store still works outside production.
    assert.ok(
      createDurableIndexApplyLedger(durableStore({ kind: undefined }) as never, {
        env: { NODE_ENV: 'production' },
      }),
    );
    assert.ok(
      createDurableIndexApplyLedger(new InMemoryIndexApplyLedgerStore(), {
        env: { NODE_ENV: 'test' },
      }),
    );
  });

  it('malformed options/env fail closed with a typed 503', () => {
    for (const options of [null, 'x', [], 42]) {
      assert.throws(
        () => createDurableIndexApplyLedger(durableStore() as never, options as never),
        ledgerUnavailable,
      );
      assert.throws(
        () => resolveDurableIndexApplyLedger(options as never),
        ledgerUnavailable,
      );
    }
    for (const env of [null, 'production', [], { NODE_ENV: 123 }, { NODE_ENV: {} }]) {
      assert.throws(
        () =>
          createDurableIndexApplyLedger(durableStore() as never, {
            env: env as never,
          }),
        ledgerUnavailable,
      );
      assert.throws(
        () => resolveDurableIndexApplyLedger({ env: env as never }),
        ledgerUnavailable,
      );
    }
  });

  it('a non-boolean compareAndSwap result fails closed, recording nothing', async () => {
    for (const result of ['yes', 1, undefined, null]) {
      const api = createDurableIndexApplyLedger(
        durableStore({ compareAndSwap: async () => result }) as never,
        { env: { NODE_ENV: 'test' }, maxAttempts: 2 },
      );
      await assert.rejects(
        api.recordBatch({
          planFingerprint: FP,
          idempotencyKeys: [key(1)],
          checkpoint: { batchSize: 50, nextBatchIndex: 1, totalBatches: 1 },
        }),
        ledgerUnavailable,
      );
    }
  });

  it('the in-memory store refuses malformed CAS writes instead of forgetting keys', async () => {
    const store = new InMemoryIndexApplyLedgerStore();
    const ledgerKey = indexApplyLedgerKey(FP);
    const invalidInput = (e: unknown) =>
      e instanceof IndexApplyLedgerError && e.code === 'INVALID_INPUT';
    await assert.rejects(store.compareAndSwap(ledgerKey, null, null as never), invalidInput);
    await assert.rejects(
      store.compareAndSwap(ledgerKey, null, {
        version: 7,
        key: ledgerKey,
        planFingerprint: FP,
        appliedKeys: [],
        appliedCount: 0,
        checkpoint: null,
      }),
      invalidInput,
    );
    await assert.rejects(
      store.compareAndSwap(ledgerKey, null, {
        version: 1,
        key: 'index-apply-ledger:other',
        planFingerprint: FP,
        appliedKeys: [],
        appliedCount: 0,
        checkpoint: null,
      }),
      invalidInput,
    );
    await assert.rejects(store.read(42 as never), invalidInput);
    assert.throws(() => store.seedRawForTests(42 as never, {}), invalidInput);
    assert.equal(await store.read(ledgerKey), null);
  });
});

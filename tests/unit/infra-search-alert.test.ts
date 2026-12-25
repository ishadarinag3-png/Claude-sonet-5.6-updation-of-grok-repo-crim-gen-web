import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertOnApiServerError,
  alertOnSearchFailure,
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
  type SearchFailureReason,
} from '../../lib/ops-alerting.server';
import { withApiObservability } from '../../lib/api-observability.server';
import {
  InMemorySearchIndexAdapter,
  SearchIndexError,
  SearchIndexUnavailableError,
  resolveSearchIndexAdapter,
  type SearchIndexAdapter,
  type SearchPrincipal,
} from '../../lib/search/search-index-adapter';
import { handleSearchRequest } from '../../lib/search/search-route.server';
import {
  IndexIngestionError,
  planIndexIngestionWithAlerting,
  type IndexIngestionChunkRecord,
} from '../../lib/search/index-ingestion.server';

const SECRET_QUERY = 'secretqueryterm person@example.com';
const owner = async (): Promise<SearchPrincipal> => ({
  kind: 'authenticated',
  uid: 'owner-uid-secret',
  features: [],
  isOwner: true,
  judgmentSearchesPerDay: null,
});
const noLease = () => ({ release: () => {}, deferUntilSettled: () => {} });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

function post(query = SECRET_QUERY): Request {
  return new Request('http://localhost/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
}

function throwingAdapter(error: unknown): SearchIndexAdapter {
  return {
    backend: 'opensearch',
    durable: true,
    index: async () => {
      throw error;
    },
    indexMany: async () => {
      throw error;
    },
    delete: async () => {
      throw error;
    },
    search: async () => {
      throw error;
    },
    health: async () => ({
      status: 'unavailable',
      backend: 'opensearch',
      durable: true,
      documentCount: 0,
    }),
  };
}

function routeDeps(alertDispatcher: AlertDispatcher, adapter?: SearchIndexAdapter) {
  return {
    env: { NODE_ENV: 'test' },
    resolvePrincipal: owner,
    acquireLease: noLease,
    alertDispatcher,
    ...(adapter ? { adapter } : {}),
  };
}

describe('search failure alerting helper (provider OFF, fail-closed)', () => {
  it('records critical provider-off alert, reason/operation + error name/code only, deduped', async () => {
    const { sink, alertDispatcher } = harness();
    const error = new SearchIndexUnavailableError(
      `cluster down for query "${SECRET_QUERY}" uid=owner-uid-secret`
    );
    const first = await alertOnSearchFailure(
      { operation: 'adapter-resolve', reason: 'index_unavailable', error },
      alertDispatcher
    );
    assert.equal(first?.status, 'recorded');
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'search_index_failure');
    assert.equal(record.severity, 'critical');
    assert.deepEqual(record.routes, ['ops', 'owner']);
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
    assert.equal(record.dedupeKey, 'search-index:adapter-resolve:index_unavailable');
    assert.deepEqual(record.context, {
      operation: 'adapter-resolve',
      reason: 'index_unavailable',
    });
    const serialized = JSON.stringify(record);
    assert.doesNotMatch(serialized, /secretqueryterm|person@example\.com|owner-uid-secret/);
    assert.match(serialized, /SearchIndexUnavailableError/);
    assert.match(serialized, /SEARCH_INDEX_UNAVAILABLE/);

    const repeat = await alertOnSearchFailure(
      { operation: 'adapter-resolve', reason: 'index_unavailable', error },
      alertDispatcher
    );
    assert.equal(repeat?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
  });

  it('timeout is warning; unknown runtime reason is bucketed, never echoed; never throws', async () => {
    const { sink, alertDispatcher } = harness();
    await alertOnSearchFailure(
      { operation: 'search-route', reason: 'search_timeout' },
      alertDispatcher
    );
    assert.equal(sink.records[0].severity, 'warning');
    assert.deepEqual(sink.records[0].routes, ['ops']);

    await alertOnSearchFailure(
      {
        operation: 'search-route',
        reason: SECRET_QUERY as SearchFailureReason,
        error: `raw ${SECRET_QUERY}`,
      },
      alertDispatcher
    );
    assert.equal(
      (sink.records[1].context as { reason: string }).reason,
      'unknown_failure'
    );
    assert.doesNotMatch(JSON.stringify(sink.records[1]), /secretqueryterm|person@example/);

    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down');
      },
    };
    assert.equal(
      await alertOnSearchFailure(
        { operation: 'search-route', reason: 'unknown_failure' },
        throwing
      ),
      null
    );
  });

  it('claiming the generic api-error slot suppresses the generic 5xx alert (no double-alert)', async () => {
    const { sink, alertDispatcher } = harness();
    await alertOnSearchFailure(
      {
        operation: 'search-route',
        reason: 'index_unavailable',
        claimApiServerErrorSlot: { method: 'POST', pathname: '/api/search', status: 503 },
      },
      alertDispatcher
    );
    const generic = await alertOnApiServerError(
      { method: 'POST', pathname: '/api/search', status: 503 },
      alertDispatcher
    );
    assert.equal(generic?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'search_index_failure');
  });
});

describe('search index adapter resolver alerting', () => {
  it('production unconfigured resolver alerts once and still throws 503', async () => {
    const { sink, alertDispatcher } = harness();
    for (let i = 0; i < 2; i += 1) {
      assert.throws(
        () =>
          resolveSearchIndexAdapter({
            env: { NODE_ENV: 'production', CLPA_SEARCH_BACKEND: 'opensearch' },
            alertDispatcher,
          }),
        (e: unknown) => e instanceof SearchIndexUnavailableError && e.status === 503
      );
    }
    await tick();
    assert.equal(sink.records.length, 1);
    assert.equal(
      sink.records[0].dedupeKey,
      'search-index:adapter-resolve:index_unavailable'
    );
  });

  it('non-durable injected adapter alerts; alertDispatcher:null suppresses (caller owns it)', async () => {
    const { sink, alertDispatcher } = harness();
    assert.throws(
      () =>
        resolveSearchIndexAdapter({
          env: { NODE_ENV: 'test' },
          adapter: new InMemorySearchIndexAdapter(),
          alertDispatcher,
        }),
      SearchIndexUnavailableError
    );
    await tick();
    assert.equal(sink.records.length, 1);

    assert.throws(
      () =>
        resolveSearchIndexAdapter({
          env: { NODE_ENV: 'production' },
          alertDispatcher: null,
        }),
      SearchIndexUnavailableError
    );
    await tick();
    assert.equal(sink.records.length, 1);
  });
});

describe('search route failure alerting (semantics preserved)', () => {
  it('adapter unavailable: 503 code preserved, one critical alert, no query/PII, repeat deduped', async () => {
    const { sink, alertDispatcher } = harness();
    const adapter = throwingAdapter(
      new SearchIndexUnavailableError(`down for "${SECRET_QUERY}"`)
    );
    for (let i = 0; i < 2; i += 1) {
      const res = await handleSearchRequest(post(), routeDeps(alertDispatcher, adapter));
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.code, 'SEARCH_INDEX_UNAVAILABLE');
      assert.equal('results' in body, false);
    }
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'search_index_failure');
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(sink.records[0].context, {
      operation: 'search-route',
      reason: 'index_unavailable',
    });
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /secretqueryterm|person@example\.com|owner-uid-secret/
    );
  });

  it('unknown adapter failure: 503 SEARCH_FAILED preserved (error is not an empty result)', async () => {
    const { sink, alertDispatcher } = harness();
    const adapter = throwingAdapter(new Error(`boom "${SECRET_QUERY}" token=supersecret`));
    const res = await handleSearchRequest(post(), routeDeps(alertDispatcher, adapter));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.deepEqual(body, {
      ok: false,
      code: 'SEARCH_FAILED',
      error: 'Search is unavailable right now.',
    });
    assert.equal(sink.records.length, 1);
    assert.deepEqual(sink.records[0].context, {
      operation: 'search-route',
      reason: 'unknown_failure',
    });
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /secretqueryterm|person@example\.com|supersecret/
    );
  });

  it('adapter timeout: 504 preserved with warning search_timeout alert', async () => {
    const { sink, alertDispatcher } = harness();
    const adapter = throwingAdapter(
      new SearchIndexError('SEARCH_TIMEOUT', 'Search timed out; no partial results returned.')
    );
    const res = await handleSearchRequest(post(), routeDeps(alertDispatcher, adapter));
    assert.equal(res.status, 504);
    assert.equal((await res.json()).code, 'SEARCH_TIMEOUT');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'warning');
    assert.deepEqual(sink.records[0].context, {
      operation: 'search-route',
      reason: 'search_timeout',
    });
  });

  it('empty result and client errors do not alert', async () => {
    const { sink, alertDispatcher } = harness();
    const empty = await handleSearchRequest(
      post('quixotic'),
      routeDeps(alertDispatcher, new InMemorySearchIndexAdapter())
    );
    assert.equal(empty.status, 200);
    assert.equal((await empty.json()).total, 0);

    const invalid = await handleSearchRequest(
      post(),
      routeDeps(
        alertDispatcher,
        throwingAdapter(new SearchIndexError('INVALID_QUERY', 'bad query'))
      )
    );
    assert.equal(invalid.status, 400);

    const malformed = await handleSearchRequest(
      new Request('http://localhost/api/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not json',
      }),
      routeDeps(alertDispatcher)
    );
    assert.equal(malformed.status, 400);
    assert.equal(sink.records.length, 0);
  });

  it('throwing alert dispatcher never breaks or opens search', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('alerting down');
      },
    };
    const res = await handleSearchRequest(
      post(),
      routeDeps(throwing, throwingAdapter(new Error('adapter down')))
    );
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'SEARCH_FAILED');
  });

  it('through the observability wrapper: exactly one alert, not generic + specific', async () => {
    const { sink, alertDispatcher } = harness();
    const req = post();
    const res = await withApiObservability(
      req,
      () =>
        handleSearchRequest(req, {
          env: { NODE_ENV: 'production' },
          resolvePrincipal: owner,
          acquireLease: noLease,
          alertDispatcher,
        }),
      { alertDispatcher }
    );
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'SEARCH_INDEX_UNAVAILABLE');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'search_index_failure');
  });

  it('non-search 5xx on /api/search still gets the generic alert (no new blind spot)', async () => {
    const { sink, alertDispatcher } = harness();
    const req = post();
    const res = await withApiObservability(
      req,
      async () => new Response('{}', { status: 503 }),
      { alertDispatcher }
    );
    assert.equal(res.status, 503);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'generic');
  });
});

describe('index-ingestion planner hard-failure alerting', () => {
  const record = (chunkId: string): IndexIngestionChunkRecord => ({
    judgmentId: 'judgment-secret-id',
    chunkId,
    level: 'B',
    quarantine: false,
    privacyHoldout: false,
    textHash: 'texthash-secret-value',
    updatedAt: '2026-12-25T00:00:00Z',
  });

  it('duplicate chunkId still fails closed, alerts counts/reason only, leaks no ids/hashes', async () => {
    const { sink, alertDispatcher } = harness();
    await assert.rejects(
      planIndexIngestionWithAlerting(
        [record('chunk-secret-1'), record('chunk-secret-1')],
        [],
        { alertDispatcher }
      ),
      (e: unknown) => e instanceof IndexIngestionError && e.code === 'DUPLICATE_CHUNK_ID'
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'search_index_failure');
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(sink.records[0].context, {
      operation: 'ingestion-plan',
      reason: 'ingestion_plan_failed',
      batchSize: 2,
      manifestSize: 0,
    });
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /chunk-secret-1|judgment-secret-id|texthash-secret-value/
    );
    assert.match(JSON.stringify(sink.records[0]), /DUPLICATE_CHUNK_ID/);
  });

  it('valid plan is unchanged and silent', async () => {
    const { sink, alertDispatcher } = harness();
    const plan = await planIndexIngestionWithAlerting([record('c1')], [], {
      alertDispatcher,
    });
    assert.equal(plan.dryRun, true);
    assert.equal(plan.upserts.length, 1);
    assert.equal(sink.records.length, 0);
  });
});

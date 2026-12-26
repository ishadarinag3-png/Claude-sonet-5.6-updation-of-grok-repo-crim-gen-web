import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CorpusEmbeddingsIncompleteError,
  CorpusEmbeddingsTimeoutError,
  DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS,
  createCorpusEmbeddingCache,
  type CorpusDocInput,
} from '../../lib/corpus-embeddings.server';

// BUG-002/003 residual: the shared corpus-embedding computation behind
// /api/ai/semantic-search. Semantics under test:
// - concurrent first callers share ONE in-flight provider computation;
// - one caller's AbortSignal stops only that caller waiting — it never
//   cancels or poisons the shared computation for other callers, and a
//   successful shared result is still cached;
// - provider failures and incomplete results (count mismatch, empty or
//   non-finite vectors, inconsistent dimensions) are NOT cached; the
//   next call retries;
// - a complete successful result is cached (no further provider calls).

const DOCS: CorpusDocInput[] = [
  { id: 'a', type: 'Lesson', title: 'A', titlePa: 'ਅ', subtitle: 's1', href: '/a', text: 'alpha' },
  { id: 'b', type: 'Lesson', title: 'B', titlePa: 'ਬ', subtitle: 's2', href: '/b', text: 'beta' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('corpus embedding cache (BUG-002/003 residual)', () => {
  it('concurrent first callers share one in-flight computation', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache(DOCS, async (texts) => {
      calls += 1;
      assert.deepEqual(texts, ['alpha', 'beta']);
      await sleep(20);
      return [[1, 0], [0, 1]];
    });
    const [one, two, three] = await Promise.all([cache.get(), cache.get(), cache.get()]);
    assert.equal(calls, 1);
    assert.deepEqual(one.map((d) => d.vector), [[1, 0], [0, 1]]);
    assert.equal(one, two);
    assert.equal(two, three);
    // Complete result is cached: no further provider call.
    const again = await cache.get();
    assert.equal(calls, 1);
    assert.equal(again, one);
  });

  it('one caller aborting stops only that caller; shared work completes and caches', async () => {
    let calls = 0;
    let releaseEmbed!: (v: number[][]) => void;
    const cache = createCorpusEmbeddingCache(DOCS, () => {
      calls += 1;
      return new Promise<number[][]>((resolve) => { releaseEmbed = resolve; });
    });
    const controller = new AbortController();
    const abortedCaller = cache.get(controller.signal);
    const patientCaller = cache.get();
    controller.abort();
    await assert.rejects(abortedCaller, (err: unknown) =>
      err instanceof Error && err.name === 'AbortError');
    // Shared computation was not cancelled: completing it serves the
    // other caller and populates the cache.
    releaseEmbed([[1, 0], [0, 1]]);
    const docs = await patientCaller;
    assert.deepEqual(docs.map((d) => d.id), ['a', 'b']);
    assert.equal(calls, 1);
    assert.equal(await cache.get(), docs);
    assert.equal(calls, 1);
  });

  it('pre-aborted caller rejects without starting a computation', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache(DOCS, async () => {
      calls += 1;
      return [[1], [2]];
    });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(cache.get(controller.signal), (err: unknown) =>
      err instanceof Error && err.name === 'AbortError');
    assert.equal(calls, 0);
  });

  it('provider failure is not cached; next call retries', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache(DOCS, async () => {
      calls += 1;
      if (calls === 1) throw new Error('provider down');
      return [[1, 0], [0, 1]];
    });
    await assert.rejects(cache.get(), /provider down/);
    const docs = await cache.get();
    assert.equal(calls, 2);
    assert.deepEqual(docs.map((d) => d.vector), [[1, 0], [0, 1]]);
  });

  it('concurrent callers all see a shared failure, then retry succeeds', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache(DOCS, async () => {
      calls += 1;
      await sleep(10);
      if (calls === 1) throw new Error('provider down');
      return [[1], [2]];
    });
    const results = await Promise.allSettled([cache.get(), cache.get()]);
    assert.equal(calls, 1);
    assert.ok(results.every((r) => r.status === 'rejected'));
    await cache.get();
    assert.equal(calls, 2);
  });

  it('count mismatch is incomplete: rejected, not cached, retried', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache(DOCS, async () => {
      calls += 1;
      return calls === 1 ? [[1, 0]] : [[1, 0], [0, 1]];
    });
    await assert.rejects(cache.get(), CorpusEmbeddingsIncompleteError);
    const docs = await cache.get();
    assert.equal(calls, 2);
    assert.equal(docs.length, 2);
  });

  it('empty, missing, non-finite or ragged vectors are incomplete and not cached', async () => {
    const badResults: Array<Array<number[] | null | undefined>> = [
      [[1, 0], []],
      [[1, 0], undefined],
      [[1, 0], null],
      [[1, 0], [Number.NaN, 1]],
      [[1, 0], [1, 0, 0]],
    ];
    for (const bad of badResults) {
      let calls = 0;
      const cache = createCorpusEmbeddingCache(DOCS, async () => {
        calls += 1;
        return calls === 1 ? bad : [[1, 0], [0, 1]];
      });
      await assert.rejects(cache.get(), CorpusEmbeddingsIncompleteError);
      await cache.get();
      assert.equal(calls, 2);
    }
  });

  it('empty corpus resolves empty without a provider call', async () => {
    let calls = 0;
    const cache = createCorpusEmbeddingCache([], async () => {
      calls += 1;
      return [];
    });
    assert.deepEqual(await cache.get(), []);
    assert.equal(calls, 0);
  });
});

// Bounded shared-computation timeout: a hung provider call must not hold
// the in-flight slot forever (later callers would keep joining the hung
// computation). A fake scheduler drives the timeout deterministically —
// no real waits.
interface FakeTimer {
  callback: () => void;
  ms: number;
  cleared: boolean;
}

function fakeScheduler() {
  const timers: FakeTimer[] = [];
  return {
    timers,
    setTimeoutFn: (callback: () => void, ms: number) => {
      const timer: FakeTimer = { callback, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeoutFn: (handle: unknown) => {
      (handle as FakeTimer).cleared = true;
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('corpus embedding shared-computation timeout', () => {
  it('default timeout is 30s, aligned with the semantic-search route budget', async () => {
    assert.equal(DEFAULT_CORPUS_EMBEDDING_TIMEOUT_MS, 30_000);
    const scheduler = fakeScheduler();
    const cache = createCorpusEmbeddingCache(DOCS, async () => [[1], [2]], scheduler);
    await cache.get();
    assert.equal(scheduler.timers.length, 1);
    assert.equal(scheduler.timers[0].ms, 30_000);
    // Timer is cleared once the computation settles.
    assert.equal(scheduler.timers[0].cleared, true);
  });

  it('hung provider: waiters reject with typed timeout, internal signal aborts, next caller retries fresh', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    const signals: AbortSignal[] = [];
    const cache = createCorpusEmbeddingCache(
      DOCS,
      (_texts, signal) => {
        calls += 1;
        signals.push(signal);
        if (calls === 1) return new Promise<number[][]>(() => {}); // hangs
        return Promise.resolve([[1, 0], [0, 1]]);
      },
      { timeoutMs: 1_234, ...scheduler }
    );
    const waiterOne = cache.get();
    const waiterTwo = cache.get();
    assert.equal(calls, 1);
    assert.equal(scheduler.timers.length, 1);
    assert.equal(scheduler.timers[0].ms, 1_234);
    assert.equal(signals[0].aborted, false);

    scheduler.timers[0].callback();

    for (const waiter of [waiterOne, waiterTwo]) {
      await assert.rejects(waiter, (err: unknown) =>
        err instanceof CorpusEmbeddingsTimeoutError &&
        err.name === 'CorpusEmbeddingsTimeoutError' &&
        err.timeoutMs === 1_234);
    }
    // The provider call itself is aborted via the internal signal.
    assert.equal(signals[0].aborted, true);

    // Slot cleared: the next caller starts a fresh computation.
    const docs = await cache.get();
    assert.equal(calls, 2);
    assert.deepEqual(docs.map((d) => d.vector), [[1, 0], [0, 1]]);
    assert.equal(await cache.get(), docs);
    assert.equal(calls, 2);
  });

  it('late provider success after timeout neither caches nor displaces the retry', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    const releases: Array<(v: number[][]) => void> = [];
    const cache = createCorpusEmbeddingCache(
      DOCS,
      () => {
        calls += 1;
        return new Promise<number[][]>((resolve) => { releases.push(resolve); });
      },
      { timeoutMs: 500, ...scheduler }
    );
    const first = cache.get();
    scheduler.timers[0].callback();
    await assert.rejects(first, CorpusEmbeddingsTimeoutError);

    const retry = cache.get();
    assert.equal(calls, 2);
    // The hung first call finally resolves with different vectors: it
    // must not populate the cache or settle the retry.
    releases[0]([[9, 9], [9, 9]]);
    await tick();
    releases[1]([[1, 0], [0, 1]]);
    const docs = await retry;
    assert.deepEqual(docs.map((d) => d.vector), [[1, 0], [0, 1]]);
    assert.equal(await cache.get(), docs);
    assert.equal(calls, 2);
  });

  it('late provider rejection after timeout is handled and does not poison the cache', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    let rejectFirst!: (err: Error) => void;
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);
    try {
      const cache = createCorpusEmbeddingCache(
        DOCS,
        () => {
          calls += 1;
          if (calls === 1) {
            return new Promise<number[][]>((_resolve, reject) => { rejectFirst = reject; });
          }
          return Promise.resolve([[1, 0], [0, 1]]);
        },
        { timeoutMs: 500, ...scheduler }
      );
      const first = cache.get();
      scheduler.timers[0].callback();
      await assert.rejects(first, CorpusEmbeddingsTimeoutError);
      const docs = await cache.get();
      assert.equal(calls, 2);
      rejectFirst(new Error('late provider failure'));
      await tick();
      await tick();
      assert.deepEqual(unhandled, []);
      assert.equal(await cache.get(), docs);
      assert.equal(calls, 2);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
    }
  });

  it('caller abort still does not abort the shared computation; only the internal timeout does', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    const signals: AbortSignal[] = [];
    const cache = createCorpusEmbeddingCache(
      DOCS,
      (_texts, signal) => {
        calls += 1;
        signals.push(signal);
        return new Promise<number[][]>(() => {});
      },
      { timeoutMs: 500, ...scheduler }
    );
    const controller = new AbortController();
    const abortedCaller = cache.get(controller.signal);
    const patientCaller = cache.get();
    controller.abort();
    await assert.rejects(abortedCaller, (err: unknown) =>
      err instanceof Error && err.name === 'AbortError');
    assert.equal(signals[0].aborted, false);
    assert.equal(calls, 1);

    scheduler.timers[0].callback();
    await assert.rejects(patientCaller, CorpusEmbeddingsTimeoutError);
    assert.equal(signals[0].aborted, true);
  });

  it('pre-aborted caller starts no computation and schedules no timer', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    const cache = createCorpusEmbeddingCache(
      DOCS,
      async () => {
        calls += 1;
        return [[1], [2]];
      },
      { timeoutMs: 500, ...scheduler }
    );
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(cache.get(controller.signal), (err: unknown) =>
      err instanceof Error && err.name === 'AbortError');
    assert.equal(calls, 0);
    assert.equal(scheduler.timers.length, 0);
  });

  it('a stale timer callback after provider failure cannot abort or clear the retry', async () => {
    const scheduler = fakeScheduler();
    let calls = 0;
    const signals: AbortSignal[] = [];
    let releaseRetry!: (v: number[][]) => void;
    const cache = createCorpusEmbeddingCache(
      DOCS,
      (_texts, signal) => {
        calls += 1;
        signals.push(signal);
        if (calls === 1) return Promise.reject(new Error('provider down'));
        return new Promise<number[][]>((resolve) => { releaseRetry = resolve; });
      },
      { timeoutMs: 500, ...scheduler }
    );
    await assert.rejects(cache.get(), /provider down/);
    assert.equal(scheduler.timers[0].cleared, true);

    const retry = cache.get();
    assert.equal(calls, 2);
    // Even if the cleared first timer somehow fired late, it is inert.
    scheduler.timers[0].callback();
    assert.equal(signals[1].aborted, false);
    releaseRetry([[1, 0], [0, 1]]);
    assert.deepEqual((await retry).map((d) => d.id), ['a', 'b']);
    assert.equal(scheduler.timers[1].cleared, true);
  });

  it('rejects a non-positive or non-finite timeout at construction', () => {
    for (const timeoutMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648]) {
      assert.throws(
        () => createCorpusEmbeddingCache(DOCS, async () => [[1], [2]], { timeoutMs }),
        RangeError
      );
    }
  });

  it('route wires the internal signal (not a per-request signal) into the corpus embed call', () => {
    const route = readFileSync(
      join(__dirname, '..', '..', 'app', 'api', 'ai', 'semantic-search', 'route.ts'),
      'utf8'
    );
    // Corpus embed receives the cache-internal signal and forwards it to
    // the provider; the shared timeout tracks the route time budget.
    assert.match(route, /async \(texts, signal\) => \{/);
    assert.match(route, /contents: \[\.\.\.texts\],\s*\n\s*config: \{ abortSignal: signal \},/);
    assert.match(route, /\{ timeoutMs: SEMANTIC_SEARCH_QUOTA\.timeoutMs \}/);
  });
});

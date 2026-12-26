import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CorpusEmbeddingsIncompleteError,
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

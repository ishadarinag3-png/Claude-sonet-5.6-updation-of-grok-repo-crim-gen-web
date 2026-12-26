import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GEMINI_EMBEDDING_MODEL,
  SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV,
  SemanticSearchEmbeddingConfigError,
  extractEmbeddingVectors,
  extractQueryEmbeddingVector,
  parseSemanticSearchRequest,
  rankSemanticMatches,
  resolveDeclaredEmbeddingDimension,
  resolveSemanticSearchEmbeddingConfig,
} from '../../lib/semantic-search.server';

// Slice V: the corpus cache's opt-in expectedDimension (c740340) was
// never wired into the semantic-search route, and no embedding
// dimension is documented anywhere in the codebase (the model name was
// a bare literal repeated in the route; fixtures use toy vectors).
// So no dimension is invented: the model is one named constant, the
// dimension is an owner-declared env config parsed strictly (bogus =
// fail closed before any provider work), and even when undeclared the
// query vector must match the corpus dimension exactly instead of
// silently scoring 0/NaN against every doc.

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('declared embedding dimension config', () => {
  it('model is a single named constant', () => {
    assert.equal(GEMINI_EMBEDDING_MODEL, 'gemini-embedding-2');
    assert.equal(
      SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV,
      'CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION'
    );
  });

  it('unset or empty means undeclared (consistency-only enforcement)', () => {
    assert.equal(resolveDeclaredEmbeddingDimension({}), undefined);
    assert.equal(
      resolveDeclaredEmbeddingDimension({ [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: '' }),
      undefined
    );
    assert.equal(
      resolveDeclaredEmbeddingDimension({ [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: undefined }),
      undefined
    );
  });

  it('accepts a plain decimal dimension in range', () => {
    for (const [raw, expected] of [['1', 1], ['768', 768], ['16384', 16384]] as const) {
      assert.equal(
        resolveDeclaredEmbeddingDimension({ [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: raw }),
        expected
      );
    }
  });

  it('bogus declared values fail closed and never echo the value', () => {
    const bogus = [
      '0', '-1', '16385', '0768', ' 768', '768 ', '+768', '768.0', '1e3',
      '0x300', 'NaN', 'Infinity', 'true', '768\n', '99999999999999999999',
      '７６８',
    ];
    for (const raw of bogus) {
      assert.throws(
        () => resolveDeclaredEmbeddingDimension({ [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: raw }),
        (err: unknown) =>
          err instanceof SemanticSearchEmbeddingConfigError &&
          !err.message.includes(raw),
        `expected fail-closed for ${JSON.stringify(raw)}`
      );
    }
    // Non-string declarations from a direct caller are bogus too.
    for (const raw of [768, null, true, ['768']] as unknown[]) {
      assert.throws(
        () =>
          resolveDeclaredEmbeddingDimension({
            [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: raw as string,
          }),
        SemanticSearchEmbeddingConfigError
      );
    }
  });

  it('reads the env value exactly once; a throwing getter fails closed', () => {
    let reads = 0;
    const flipping = {};
    Object.defineProperty(flipping, SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV, {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? '768' : 'bogus';
      },
    });
    assert.equal(resolveDeclaredEmbeddingDimension(flipping), 768);
    assert.equal(reads, 1);

    const throwing = {};
    Object.defineProperty(throwing, SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV, {
      enumerable: true,
      get() { throw new Error('boom'); },
    });
    assert.throws(
      () => resolveDeclaredEmbeddingDimension(throwing),
      SemanticSearchEmbeddingConfigError
    );
  });

  it('config resolution never throws: bogus becomes a carried error', () => {
    assert.deepEqual(resolveSemanticSearchEmbeddingConfig({}), {
      expectedDimension: undefined,
      configError: null,
    });
    assert.deepEqual(
      resolveSemanticSearchEmbeddingConfig({
        [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: '768',
      }),
      { expectedDimension: 768, configError: null }
    );
    const bogus = resolveSemanticSearchEmbeddingConfig({
      [SEMANTIC_SEARCH_EMBEDDING_DIMENSION_ENV]: 'bogus',
    });
    assert.equal(bogus.expectedDimension, undefined);
    assert.ok(bogus.configError instanceof SemanticSearchEmbeddingConfigError);
  });
});

describe('semantic-search request parsing', () => {
  it('accepts the client shape, trims the query, defaults topK', () => {
    assert.deepEqual(parseSemanticSearchRequest({ query: ' bail ', topK: 8 }), {
      query: 'bail',
      topK: 8,
    });
    assert.deepEqual(parseSemanticSearchRequest({ query: 'bail' }), {
      query: 'bail',
      topK: 8,
    });
    assert.deepEqual(parseSemanticSearchRequest({ query: 'ਜ਼ਮਾਨਤ', topK: 15 }), {
      query: 'ਜ਼ਮਾਨਤ',
      topK: 15,
    });
  });

  it('rejects malformed query declarations', () => {
    const bad: unknown[] = [
      null, undefined, 'bail', 42, [], {},
      { query: '' }, { query: ' ' }, { query: '  ' }, { query: 'a' },
      { query: ' a ' }, { query: 42 }, { query: null }, { query: ['bail'] },
      { query: 'x'.repeat(501) }, { query: ` ${'x'.repeat(501)} ` },
      { query: 'ba\u0000il' }, { query: 'ba\nil' }, { query: 'ba\til' },
      { query: 'ba\u007fil' }, { query: 'ba\u0085il' },
    ];
    for (const body of bad) {
      assert.equal(parseSemanticSearchRequest(body), null, JSON.stringify(body));
    }
  });

  it('rejects malformed limit declarations (NaN/string/float/bool/null)', () => {
    for (const topK of [0, 16, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '8', true, null, [8], {}]) {
      assert.equal(
        parseSemanticSearchRequest({ query: 'bail', topK }),
        null,
        `topK=${String(topK)}`
      );
    }
  });

  it('rejects bogus mode/threshold and any unknown field', () => {
    for (const extra of [
      { mode: 'semantic' }, { mode: 'bogus' }, { threshold: 0.5 },
      { threshold: Number.NaN }, { limit: 8 }, { query2: 'x' },
    ]) {
      assert.equal(
        parseSemanticSearchRequest({ query: 'bail', ...extra }),
        null,
        JSON.stringify(extra)
      );
    }
  });

  it('snapshots flipping getters exactly once; throwing getters reject', () => {
    let queryReads = 0;
    const flipping: Record<string, unknown> = {};
    Object.defineProperty(flipping, 'query', {
      enumerable: true,
      get() { queryReads += 1; return queryReads === 1 ? 'bail' : 'x'; },
    });
    Object.defineProperty(flipping, 'topK', {
      enumerable: true,
      get() { return 3; },
    });
    assert.deepEqual(parseSemanticSearchRequest(flipping), { query: 'bail', topK: 3 });
    assert.equal(queryReads, 1);

    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'query', {
      enumerable: true,
      get() { throw new Error('boom'); },
    });
    assert.equal(parseSemanticSearchRequest(throwing), null);
  });
});

describe('provider embedding extraction', () => {
  it('extracts corpus vectors, preserving malformed entries as holes', () => {
    assert.deepEqual(
      extractEmbeddingVectors({ embeddings: [{ values: [1, 0] }, { values: [0, 1] }] }),
      [[1, 0], [0, 1]]
    );
    assert.deepEqual(
      extractEmbeddingVectors({ embeddings: [{ values: [1] }, null, {}, 'x'] }),
      [[1], undefined, undefined, undefined]
    );
  });

  it('malformed provider payloads extract as empty, never throw', () => {
    for (const payload of [
      null, undefined, 'x', 42, {}, { embeddings: null },
      { embeddings: 'x' }, { embeddings: { 0: { values: [1] }, length: 1 } },
    ]) {
      assert.deepEqual(extractEmbeddingVectors(payload), [], JSON.stringify(payload));
    }
    const throwing = {};
    Object.defineProperty(throwing, 'embeddings', {
      enumerable: true,
      get() { throw new Error('boom'); },
    });
    assert.deepEqual(extractEmbeddingVectors(throwing), []);
  });

  it('snapshots flipping embeddings/values getters exactly once', () => {
    let embeddingsReads = 0;
    let valuesReads = 0;
    const entry = {};
    Object.defineProperty(entry, 'values', {
      enumerable: true,
      get() { valuesReads += 1; return valuesReads === 1 ? [1, 0] : [Number.NaN]; },
    });
    const payload = {};
    Object.defineProperty(payload, 'embeddings', {
      enumerable: true,
      get() {
        embeddingsReads += 1;
        return embeddingsReads === 1 ? [entry] : [{ values: [9, 9, 9] }];
      },
    });
    assert.deepEqual(extractQueryEmbeddingVector(payload), [1, 0]);
    assert.equal(embeddingsReads, 1);
    assert.equal(valuesReads, 1);
  });

  it('query vector must be exactly one finite vector of the declared dimension', () => {
    assert.deepEqual(
      extractQueryEmbeddingVector({ embeddings: [{ values: [0.1, 0.2] }] }, 2),
      [0.1, 0.2]
    );
    const bad: Array<[unknown, number | undefined]> = [
      [{ embeddings: [] }, undefined],
      [{ embeddings: [{ values: [1] }, { values: [2] }] }, undefined],
      [{ embeddings: [{ values: [] }] }, undefined],
      [{ embeddings: [{ values: [Number.NaN] }] }, undefined],
      [{ embeddings: [{ values: [Number.POSITIVE_INFINITY] }] }, undefined],
      [{ embeddings: [{ values: ['1', '0'] }] }, undefined],
      [{ embeddings: [{ values: '10' }] }, undefined],
      [{ embeddings: [{ values: [1, 0] }] }, 768],
      [{ embeddings: [{ values: [1, 0] }] }, Number.NaN],
      [null, undefined],
    ];
    for (const [payload, dim] of bad) {
      assert.equal(extractQueryEmbeddingVector(payload, dim), null, JSON.stringify(payload));
    }
  });
});

describe('ranking dimension consistency', () => {
  const corpus = [
    { id: 'a', type: 'Lesson', title: 'A', titlePa: 'ਅ', subtitle: 's', href: '/a', vector: [1, 0] },
    { id: 'b', type: 'Lesson', title: 'B', titlePa: 'ਬ', subtitle: 's', href: '/b', vector: [0, 1] },
  ];

  it('ranks by cosine and honours topK', () => {
    const ranked = rankSemanticMatches(corpus, [1, 0], 1);
    assert.equal(ranked?.length, 1);
    assert.equal(ranked?.[0].id, 'a');
    assert.equal(ranked?.[0].score, 1);
  });

  it('query/corpus dimension mismatch fails closed, never all-zero scores', () => {
    assert.equal(rankSemanticMatches(corpus, [1, 0, 0], 8), null);
    assert.equal(rankSemanticMatches(corpus, [1], 8), null);
    assert.equal(rankSemanticMatches(corpus, [1, 0], 8, 768), null);
    assert.equal(
      rankSemanticMatches([{ ...corpus[0], vector: [1, 0, 0] }, corpus[1]], [1, 0], 8),
      null
    );
  });

  it('non-finite vectors and bogus topK fail closed', () => {
    assert.equal(rankSemanticMatches(corpus, [Number.NaN, 0], 8), null);
    assert.equal(rankSemanticMatches(corpus, [1, 0], Number.NaN), null);
    assert.equal(rankSemanticMatches(corpus, [1, 0], 0), null);
    assert.equal(
      rankSemanticMatches([{ ...corpus[0], vector: [Number.POSITIVE_INFINITY, 0] }], [1, 0], 8),
      null
    );
  });

  it('empty corpus with a valid query vector ranks empty', () => {
    assert.deepEqual(rankSemanticMatches([], [1, 0], 8), []);
    assert.equal(rankSemanticMatches([], [1, 0], 8, 768), null);
  });
});

describe('semantic-search route wiring', () => {
  const route = read('app/api/ai/semantic-search/route.ts');

  it('model comes from the single constant, dimension wired into the cache', () => {
    assert.ok(!route.includes("'gemini-embedding-2'"), 'no bare model literal in route');
    assert.equal(route.split('GEMINI_EMBEDDING_MODEL').length - 1 >= 3, true);
    assert.match(route, /expectedDimension/);
    assert.match(route, /resolveSemanticSearchEmbeddingConfig\(\)/);
  });

  it('bogus declared dimension fails closed before usage reserve/provider', () => {
    const configCheck = route.indexOf('configError');
    const reserve = route.indexOf('reserveAiRouteUsage(');
    assert.ok(configCheck > -1 && reserve > -1 && configCheck < reserve);
    assert.ok(route.includes('SEMANTIC_SEARCH_MISCONFIGURED'));
  });

  it('request/provider parsing goes through the fail-closed helpers', () => {
    assert.ok(route.includes('parseSemanticSearchRequest(body)'));
    assert.ok(route.includes('extractEmbeddingVectors(result)'));
    assert.ok(route.includes('extractQueryEmbeddingVector('));
    assert.ok(route.includes('rankSemanticMatches('));
    assert.ok(!route.includes('searchSchema'), 'zod schema replaced by strict parser');
  });

  it('.env.example documents the declared-dimension config, empty default', () => {
    const env = read('.env.example');
    assert.ok(env.includes('CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION='));
    assert.ok(!/CLPA_SEMANTIC_SEARCH_EMBEDDING_DIMENSION=\d/.test(env));
  });
});

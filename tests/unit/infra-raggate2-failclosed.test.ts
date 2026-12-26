import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorpusFreeze,
  type CorpusFreezeManifest,
} from '../../lib/corpus-freeze.server';
import { evaluateRagAnswerGate } from '../../lib/rag-answer-gate.server';
import { createRagAnswerGateService } from '../../lib/rag-answer-gate-service.server';
import {
  normalizeQuoteText,
  verifyAnswerCitations,
} from '../../lib/rag-citation-verification';
import {
  extractGroundingSources,
  groundingSourcesStep,
} from '../../lib/grounding-sources';
import {
  CorpusEmbeddingsIncompleteError,
  createCorpusEmbeddingCache,
} from '../../lib/corpus-embeddings.server';

// Fail-closed residuals (slice T): bogus decision/status/level
// declarations, truthy-string flags, flipping getters, malformed
// citations/offsets, Level D grounding, malformed embedding vectors
// and unbounded timeouts/counts. Real Level A is 0 and Gate 0 is
// open: nothing may claim official-verified. Synthetic fixtures only;
// provider OFF, no external AI call, no deployment.
const CANON =
  'Synthetic opening. The synthetic court recorded a narrow procedural point. Synthetic closing.';
const CHUNK_TEXT = 'The synthetic court recorded a narrow procedural point.';
const START = CANON.indexOf('The synthetic');

function manifest(): CorpusFreezeManifest {
  return buildCorpusFreeze({
    corpusId: 'synthetic-raggate2-v1',
    frozenAt: '2026-12-26T00:00:00.000Z',
    records: [
      { id: 'syn-judgment-1', level: 'B', text: CANON, chunkCount: 2 },
      { id: 'syn-judgment-a', level: 'A', text: CANON, chunkCount: 1 },
    ],
  });
}

function chunk(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chunkId: 'syn-chunk-1',
    caseId: 'syn-judgment-1',
    judgmentId: 'syn-judgment-1',
    citation: '[Synthetic Citation]',
    paragraph: 12,
    page: 4,
    language: 'en',
    text: CHUNK_TEXT,
    canonicalText: CANON,
    charStart: START,
    charEnd: START + CHUNK_TEXT.length,
    authenticationLevel: 'B',
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
    ...overrides,
  };
}

function citation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chunkId: 'syn-chunk-1',
    judgmentId: 'syn-judgment-1',
    paragraph: 12,
    page: 4,
    citation: '[Synthetic Citation]',
    quote: 'recorded a narrow procedural point',
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'off',
    manifest: manifest(),
    language: 'en',
    answerText: 'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
    citations: [citation()],
    chunks: [chunk()],
    ...overrides,
  };
}

describe('declared Level A can never claim official-verified (real Level A is 0)', () => {
  it('composed gate abstains on overclaim text even with a bound synthetic Level A chunk', () => {
    for (const answerText of [
      'This is officially verified good law. [[cite:syn-chunk-1]]',
      'A verified precedent. [[cite:syn-chunk-1]]',
      'Still good law. [[cite:syn-chunk-1]]',
    ]) {
      const result = evaluateRagAnswerGate(input({
        answerText,
        chunks: [chunk({
          caseId: 'syn-judgment-a', judgmentId: 'syn-judgment-a',
          authenticationLevel: 'A',
        })],
        citations: [citation({ judgmentId: 'syn-judgment-a' })],
      }));
      assert.equal(result.decision, 'abstain', answerText);
      assert.equal(result.answerAllowed, false);
      assert.equal(result.officialVerifiedBadge, false);
      assert.equal(result.levelACount, 0);
      assert.equal(result.counts.verifiedCitations, 0);
    }
  });

  it('citation verification refuses overclaim / positively-verified treatment on declared A', () => {
    const overclaim = verifyAnswerCitations(input({
      answerText: 'This is officially verified good law. [[cite:syn-chunk-1]]',
      chunks: [chunk({ authenticationLevel: 'A' })],
    }));
    assert.equal(overclaim.status, 'refused');
    assert.deepEqual(overclaim.resolvedCitations, []);

    const treatment = verifyAnswerCitations(input({
      chunks: [chunk({
        authenticationLevel: 'A',
        treatment: 'positively_verified_with_evidence',
        treatmentEvidenceCount: 3,
      })],
    }));
    assert.equal(treatment.status, 'refused');
  });

  it('bogus decision/status/verified/grounded declarations never allow', () => {
    const result = evaluateRagAnswerGate({
      ...input({ citations: [citation({ paragraph: 99 })] }),
      decision: 'allow',
      answerAllowed: true,
      verified: true,
      grounded: 'true',
      status: 'verified',
      officialVerifiedBadge: true,
      levelACount: 9,
      gate0: 'closed',
      commercialClaimAllowed: true,
    });
    assert.equal(result.decision, 'abstain');
    assert.equal(result.answerAllowed, false);
    assert.equal(result.officialVerifiedBadge, false);
    assert.equal(result.levelACount, 0);
    assert.equal(result.gate0, 'open');
    assert.equal(result.commercialClaimAllowed, false);

    const cited = verifyAnswerCitations({
      ...input({ chunks: [chunk({ authenticationLevel: 'D', verified: true, grounded: true })] }),
    });
    assert.equal(cited.status, 'refused');
  });
});

describe('rag answer gate snapshots untrusted input exactly once', () => {
  it('flipping citations getter cannot add an unbound citation after provenance', () => {
    let reads = 0;
    const flip = input({
      answerText:
        'A narrow procedural point was recorded. [[cite:syn-chunk-1]] [[cite:syn-chunk-2]]',
      chunks: [
        chunk(),
        chunk({ chunkId: 'syn-chunk-2', caseId: 'syn-unbound', judgmentId: 'syn-unbound' }),
      ],
    });
    Object.defineProperty(flip, 'citations', {
      get() {
        reads += 1;
        return reads <= 4
          ? [citation()]
          : [citation(), citation({ chunkId: 'syn-chunk-2', judgmentId: 'syn-unbound' })];
      },
    });
    const result = evaluateRagAnswerGate(flip);
    assert.equal(result.decision, 'abstain');
    assert.equal(result.answerAllowed, false);
  });

  it('flipping chunks getter cannot swap in fabricated text after provenance', () => {
    let reads = 0;
    const tampered = 'Fabricated canonical text that was never frozen anywhere at all.';
    const flip = input({ citations: [citation({ quote: 'never frozen anywhere' })] });
    Object.defineProperty(flip, 'chunks', {
      get() {
        reads += 1;
        return reads <= 2
          ? [chunk()]
          : [chunk({
              text: tampered, canonicalText: tampered,
              charStart: 0, charEnd: tampered.length,
            })];
      },
    });
    assert.equal(evaluateRagAnswerGate(flip).decision, 'abstain');
  });

  it('flipping chunk fields cannot change text/level after provenance binding', () => {
    const tampered = 'Fabricated canonical text that was never frozen anywhere at all.';
    for (const field of ['text', 'canonicalText', 'authenticationLevel', 'quarantined']) {
      let reads = 0;
      const c = chunk();
      const good = c[field];
      const bad = field === 'authenticationLevel' ? 'D'
        : field === 'quarantined' ? true : tampered;
      Object.defineProperty(c, field, {
        get() {
          reads += 1;
          return reads <= 3 ? good : bad;
        },
      });
      const result = evaluateRagAnswerGate(input({
        chunks: [c],
        citations: [citation({ quote: 'never frozen anywhere' })],
      }));
      assert.equal(result.decision, 'abstain', field);
    }
  });

  it('throwing getters fail closed instead of throwing', () => {
    const evil = input();
    Object.defineProperty(evil, 'chunks', {
      get() { throw new Error('boom'); },
    });
    assert.equal(evaluateRagAnswerGate(evil).decision, 'abstain');
    assert.equal(verifyAnswerCitations(evil).status, 'refused');
  });

  it('bogus level / truthy-string quarantined are not counted as usable cited chunks', () => {
    for (const overrides of [
      { authenticationLevel: 'X' },
      { authenticationLevel: 'd' },
      { authenticationLevel: 'D' },
      { quarantined: 'yes' },
      { quarantined: 'false' },
      { quarantined: 1 },
    ]) {
      const result = evaluateRagAnswerGate(input({ chunks: [chunk(overrides)] }));
      assert.equal(result.decision, 'abstain', JSON.stringify(overrides));
      assert.equal(result.counts.citedChunks, 0, JSON.stringify(overrides));
      assert.equal(result.counts.verifiedCitations, 0);
    }
  });

  it('oversized citation/chunk arrays are refused before stage work', () => {
    const manyCitations = evaluateRagAnswerGate(input({
      citations: new Array(101).fill(citation()),
    }));
    assert.equal(manyCitations.decision, 'abstain');
    assert.deepEqual(manyCitations.reasonCodes, ['INVALID_INPUT']);
    assert.equal(manyCitations.stages.citation.status, 'not_run');

    const manyChunks = evaluateRagAnswerGate(input({
      chunks: new Array(201).fill(chunk()),
    }));
    assert.equal(manyChunks.decision, 'abstain');
    assert.deepEqual(manyChunks.reasonCodes, ['INVALID_INPUT']);
  });
});

describe('citation verification malformed declarations', () => {
  it('NaN/Infinity/fractional offsets and counts never verify', () => {
    for (const overrides of [
      { chunks: [chunk({ charStart: NaN })] },
      { chunks: [chunk({ charEnd: Infinity })] },
      { chunks: [chunk({ charStart: START + 0.5 })] },
      { chunks: [chunk({ charStart: -1 })] },
      { chunks: [chunk({ treatmentEvidenceCount: NaN })] },
      { chunks: [chunk({ treatmentEvidenceCount: -1 })] },
      { chunks: [chunk({ treatment: 42 })] },
      { citations: [citation({ quoteCharStart: NaN, quoteCharEnd: NaN })] },
      { citations: [citation({ quoteCharStart: 0.5, quoteCharEnd: 9 })] },
      { citations: [citation({ quoteCharStart: -5, quoteCharEnd: 9 })] },
      { citations: [citation({ paragraph: NaN })] },
    ]) {
      const result = verifyAnswerCitations(input(overrides));
      assert.equal(result.status, 'refused', JSON.stringify(overrides));
      assert.deepEqual(result.resolvedCitations, []);
    }
  });

  it('inconsistent page declarations never verify', () => {
    for (const overrides of [
      { chunks: [chunk({ page: 4, pageStart: 10, pageEnd: 12 })] },
      { chunks: [chunk({ page: undefined, pageStart: 12, pageEnd: 10 })],
        citations: [citation({ page: undefined })] },
      { chunks: [chunk({ page: undefined, pageStart: 3 })],
        citations: [citation({ page: undefined })] },
      { chunks: [chunk({ page: undefined, pageEnd: 9 })],
        citations: [citation({ page: undefined })] },
    ]) {
      assert.equal(verifyAnswerCitations(input(overrides)).status, 'refused');
    }
    // Consistent page + range still verifies.
    assert.equal(
      verifyAnswerCitations(input({ chunks: [chunk({ page: 4, pageStart: 3, pageEnd: 5 })] })).status,
      'verified',
    );
  });

  it('padded / oversized identifiers and oversized chunk text never verify', () => {
    for (const overrides of [
      { chunks: [chunk({ chunkId: ' syn-chunk-1 ' })],
        citations: [citation({ chunkId: ' syn-chunk-1 ' })],
        requireInlineMarkers: false },
      { chunks: [chunk({ chunkId: 'x'.repeat(300) })],
        citations: [citation({ chunkId: 'x'.repeat(300) })],
        requireInlineMarkers: false },
      { chunks: [chunk({ citation: 'c'.repeat(5000) })] },
      { chunks: [chunk({
          text: 'x'.repeat(60_000), canonicalText: 'x'.repeat(60_000),
          charStart: 0, charEnd: 60_000,
        })],
        citations: [citation({ quote: 'xxx' })] },
      { chunks: [chunk({ canonicalText: 'x'.repeat(200_001) })] },
    ]) {
      assert.equal(verifyAnswerCitations(input(overrides)).status, 'refused');
    }
  });

  it('short quarantined / Level D copies cannot ground an answer', () => {
    const dText = 'Secret holding applies.';
    const dChunk = chunk({
      chunkId: 'syn-chunk-d', judgmentId: 'syn-judgment-d',
      authenticationLevel: 'D', text: dText, canonicalText: dText,
      charStart: 0, charEnd: dText.length,
    });
    const copied = verifyAnswerCitations(input({
      answerText: 'Secret holding applies. [[cite:syn-chunk-1]]',
      chunks: [chunk(), dChunk],
    }));
    assert.equal(copied.status, 'refused');
    assert.ok(copied.errors.some((e) => e.code === 'QUARANTINED_CHUNK'));

    const qChunk = chunk({
      chunkId: 'syn-chunk-q', judgmentId: 'syn-judgment-q',
      quarantined: true, text: dText, canonicalText: dText,
      charStart: 0, charEnd: dText.length,
    });
    assert.equal(verifyAnswerCitations(input({
      answerText: 'Secret holding applies. [[cite:syn-chunk-1]]',
      chunks: [chunk(), qChunk],
    })).status, 'refused');
  });

  it('prototype-key chunk ids resolve through maps, not prototypes', () => {
    for (const id of ['__proto__', 'constructor', 'toString']) {
      const ok = verifyAnswerCitations(input({
        chunks: [chunk({ chunkId: id })],
        citations: [citation({ chunkId: id })],
        answerText: `Claim. [[cite:${id}]]`,
      }));
      assert.equal(ok.status, 'verified', id);
      const ghost = verifyAnswerCitations(input({
        citations: [citation({ chunkId: id })],
        answerText: `Claim. [[cite:${id}]]`,
      }));
      assert.equal(ghost.status, 'refused', id);
    }
  });

  it('normalizeQuoteText fails closed on non-string runtime input', () => {
    assert.equal(normalizeQuoteText(undefined as unknown as string), '');
    assert.equal(normalizeQuoteText(42 as unknown as string), '');
    assert.equal(normalizeQuoteText('  a   b '), 'a b');
  });
});

describe('rag answer gate service snapshots', () => {
  function service(overrides: Record<string, unknown> = {}) {
    return createRagAnswerGateService({
      loadManifest: async () => {
        await new Promise((r) => setTimeout(r, 5));
        return manifest();
      },
      loadChunks: async () => {
        await new Promise((r) => setTimeout(r, 5));
        return [chunk()];
      },
      ...overrides,
    } as never);
  }
  const request = (overrides: Record<string, unknown> = {}) => ({
    provider: 'off',
    language: 'en',
    answerText: 'A narrow procedural point was recorded. [[cite:syn-chunk-1]]',
    citations: [citation()],
    ...overrides,
  });

  it('request mutation during the loader await cannot change the decision inputs', async () => {
    const req = request({
      answerText: 'A narrow procedural point was recorded.',
      requireInlineMarkers: true,
    });
    const pending = service().evaluate(req);
    (req as Record<string, unknown>).requireInlineMarkers = false;
    assert.equal((await pending).decision, 'abstain');

    const req2 = request({ citations: [citation({ paragraph: 99 })] });
    const pending2 = service().evaluate(req2);
    (req2.citations[0] as Record<string, unknown>).paragraph = 12;
    assert.equal((await pending2).decision, 'abstain');
  });

  it('deps are snapshotted at creation; flipping loaders cannot swap in spoofed chunks', async () => {
    let reads = 0;
    const deps: Record<string, unknown> = {
      loadManifest: async () => manifest(),
    };
    Object.defineProperty(deps, 'loadChunks', {
      get() {
        reads += 1;
        return reads <= 1
          ? async () => [chunk()]
          : async () => [chunk({ text: 'spoofed text never frozen' })];
      },
    });
    const svc = createRagAnswerGateService(deps as never);
    const result = await svc.evaluate(request());
    assert.equal(result.decision, 'allow');
  });

  it('bogus timeout / dispatcher / tracker / clock declarations are misconfigured', async () => {
    for (const overrides of [
      { timeoutMs: NaN },
      { timeoutMs: Infinity },
      { timeoutMs: '5000' },
      { timeoutMs: 0 },
      { timeoutMs: 30_001 },
      { alertDispatcher: 'bogus' },
      { alertDispatcher: {} },
      { spikeTracker: 42 },
      { spikeTracker: {} },
      { now: 'bogus' },
    ]) {
      const result = await service(overrides).evaluate(request());
      assert.equal(result.decision, 'abstain', JSON.stringify(overrides));
      assert.deepEqual(result.reasonCodes, ['SERVICE_MISCONFIGURED']);
      assert.equal(result.loaders.chunks, 'not_run');
    }
  });

  it('oversized loaded manifest is malformed, never bound', async () => {
    const svc = service({
      loadManifest: async () => ({ entries: new Array(10_001).fill(null) }),
    });
    const result = await svc.evaluate(request());
    assert.equal(result.decision, 'abstain');
    assert.equal(result.loaders.manifest, 'malformed');
    assert.ok(result.reasonCodes.includes('MANIFEST_LOADER_MALFORMED'));
  });

  it('empty answer abstains benignly without running loaders', async () => {
    let loaderCalls = 0;
    const svc = service({
      loadChunks: async () => { loaderCalls += 1; return [chunk()]; },
      loadManifest: async () => { loaderCalls += 1; return manifest(); },
    });
    const result = await svc.evaluate(request({ answerText: '   ' }));
    assert.equal(result.decision, 'abstain');
    assert.deepEqual(result.reasonCodes, ['EMPTY_ANSWER']);
    assert.equal(result.alertStatus, 'not_required');
    assert.equal(loaderCalls, 0);
  });
});

describe('grounding sources fail closed', () => {
  it('throwing getters and malformed chunks are skipped, never throw', () => {
    const sources = extractGroundingSources([
      { get web() { throw new Error('boom'); } },
      { web: { get uri() { throw new Error('boom'); }, title: 'x' } },
      { web: { uri: 'https://example.com/', get title() { throw new Error('boom'); } } },
      { web: { uri: 'https://sci.gov.in/', title: 'SCI' } },
    ]);
    assert.deepEqual(sources, [{ title: 'SCI', url: 'https://sci.gov.in/' }]);
  });

  it('scan is bounded: valid sources beyond the scan cap are not chased', () => {
    const raw = [
      ...new Array(5_000).fill(null),
      { web: { uri: 'https://example.com/', title: 'Late' } },
    ];
    assert.deepEqual(extractGroundingSources(raw), []);
  });

  it('whitespace/control-smuggled URIs and bidi title spoofing are stripped', () => {
    assert.deepEqual(
      extractGroundingSources([
        { web: { uri: ' https://example.com/ ', title: 'padded' } },
        { web: { uri: 'https://exa\tmple.com/', title: 'tab' } },
        { web: { uri: 'java\nscript:alert(1)', title: 'smuggled' } },
      ]),
      [],
    );
    const [source] = extractGroundingSources([
      { web: { uri: 'https://example.com/', title: 'Safe\u202Eevil\u2066title\u200B' } },
    ]);
    assert.equal(source.title, 'Safe evil title');
  });

  it('bogus counts never print as received sources', () => {
    for (const count of [NaN, Infinity, -1, 1.5, '3' as unknown as number]) {
      assert.equal(
        groundingSourcesStep(count),
        'Received 0 provider-returned source references (not independently verified)',
        String(count),
      );
    }
    assert.equal(
      groundingSourcesStep(1),
      'Received 1 provider-returned source reference (not independently verified)',
    );
  });
});

describe('corpus embeddings fail closed', () => {
  const doc = (id: string) => ({
    id, type: 't', title: id, titlePa: id, subtitle: '',
    href: `/${id}`, text: `text ${id}`,
  });

  it('bogus construction declarations throw at construction, not per-request', () => {
    assert.throws(() => createCorpusEmbeddingCache(
      'nope' as never, async () => [[1]],
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], 'nope' as never,
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], null as never,
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { setTimeoutFn: 'x' as never },
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { clearTimeoutFn: 42 as never },
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { timeoutMs: NaN },
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { timeoutMs: Infinity },
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [{ id: 42 } as never], async () => [[1]],
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a'), doc('a')], async () => [[1], [2]],
    ));
  });

  it('malformed vectors are incomplete errors, never TypeErrors or cached', async () => {
    for (const vectors of [
      ['ab'],
      [{ length: 2, 0: 0.1, 1: 0.2 }],
      [[NaN]],
      [[Infinity]],
      [[0.1, 'x']],
      [new Array(100_000).fill(0.1)],
    ] as unknown[][]) {
      let calls = 0;
      const cache = createCorpusEmbeddingCache([doc('a')], async () => {
        calls += 1;
        return vectors as never;
      });
      await assert.rejects(cache.get(), CorpusEmbeddingsIncompleteError);
      await assert.rejects(cache.get(), CorpusEmbeddingsIncompleteError);
      assert.equal(calls, 2, 'incomplete result must not be cached');
    }
  });

  it('expected dimension is enforced when declared', async () => {
    const cache = createCorpusEmbeddingCache(
      [doc('a')], async () => [[0.1, 0.2]], { expectedDimension: 768 },
    );
    await assert.rejects(cache.get(), CorpusEmbeddingsIncompleteError);
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { expectedDimension: NaN },
    ));
    assert.throws(() => createCorpusEmbeddingCache(
      [doc('a')], async () => [[1]], { expectedDimension: 0 },
    ));
  });

  it('flipping vector getters cannot inject NaN after validation', async () => {
    let reads = 0;
    const flip: number[] = [0.1, 0.2];
    Object.defineProperty(flip, '0', {
      get() {
        reads += 1;
        return reads <= 1 ? 0.1 : NaN;
      },
    });
    const cache = createCorpusEmbeddingCache([doc('a')], async () => [flip]);
    const docs = await cache.get();
    assert.ok(docs[0].vector.every((v) => Number.isFinite(v)));
  });

  it('cached docs are frozen: caller mutation cannot poison the shared cache', async () => {
    const cache = createCorpusEmbeddingCache([doc('a')], async () => [[0.1, 0.2]]);
    const first = await cache.get();
    assert.equal(Object.isFrozen(first), true);
    assert.equal(Object.isFrozen(first[0]), true);
    assert.equal(Object.isFrozen(first[0].vector), true);
    const second = await cache.get();
    assert.deepEqual(second, [{
      id: 'a', type: 't', title: 'a', titlePa: 'a', subtitle: '',
      href: '/a', vector: [0.1, 0.2],
    }]);
  });

  it('corpus is snapshotted at construction; mutation during embed cannot relabel docs', async () => {
    const corpus = [doc('a')];
    const cache = createCorpusEmbeddingCache(corpus, async () => {
      corpus[0].id = 'evil';
      corpus[0].href = 'https://evil.example/';
      return [[0.1]];
    });
    const docs = await cache.get();
    assert.equal(docs[0].id, 'a');
    assert.equal(docs[0].href, '/a');
  });

  it('bogus abort signals reject instead of throwing synchronously', async () => {
    const cache = createCorpusEmbeddingCache([doc('a')], async () => [[0.1]]);
    await assert.rejects(cache.get({} as never));
    await assert.rejects(cache.get({ aborted: 'yes' } as never));
    const throwing = {};
    Object.defineProperty(throwing, 'aborted', {
      get() { throw new Error('boom'); },
    });
    await assert.rejects(cache.get(throwing as never));
  });
});

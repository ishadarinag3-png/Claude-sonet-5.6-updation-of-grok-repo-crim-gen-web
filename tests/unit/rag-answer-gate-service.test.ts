import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorpusFreeze,
  hashCorpusText,
  type CorpusFreezeManifest,
  type CorpusRecordInput,
} from '../../lib/corpus-freeze.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
  createRagPolicyAbstainSpikeTracker,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import {
  createRagAnswerGateService,
  type RagAnswerGateServiceDeps,
} from '../../lib/rag-answer-gate-service.server';
import { RAG_ABSTENTION_MESSAGES } from '../../lib/rag-grounding';

// Synthetic fixtures only. Gate 0 is open, real Level A is 0, the
// provider stays OFF, no route wiring and no external AI call: chunks
// and the frozen manifest arrive only through injected async loaders,
// and ops alerting is counts/reason-codes only into a local sink.
const CANON =
  'Synthetic opening. The synthetic court recorded a narrow procedural point. Synthetic closing.';
const CHUNK_TEXT = 'The synthetic court recorded a narrow procedural point.';
const START = CANON.indexOf('The synthetic');
const CANON_D = 'Synthetic quarantined passage SECRET-D-TEXT never to be shown.';
const SECRET = 'secretprompt person@example.com uid-secret-123';

const RECORDS: CorpusRecordInput[] = [
  { id: 'syn-judgment-1', level: 'B', text: CANON, chunkCount: 2 },
  { id: 'syn-judgment-a', level: 'A', text: CANON, chunkCount: 1 },
  { id: 'syn-judgment-d', level: 'D', text: CANON_D, chunkCount: 1 },
];

function manifest(records: CorpusRecordInput[] = RECORDS): CorpusFreezeManifest {
  return buildCorpusFreeze({
    corpusId: 'synthetic-gate-service-v1',
    frozenAt: '2026-12-26T00:00:00.000Z',
    records,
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

function request(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'off',
    language: 'en',
    answerText: `A narrow procedural point was recorded ${SECRET}. [[cite:syn-chunk-1]]`,
    citations: [citation()],
    ...overrides,
  };
}

function harness(overrides: Partial<RagAnswerGateServiceDeps> = {}) {
  const sink = createInMemoryAlertSink();
  const calls = { chunks: 0, manifest: 0 };
  const service = createRagAnswerGateService({
    loadChunks: async () => { calls.chunks += 1; return [chunk()]; },
    loadManifest: async () => { calls.manifest += 1; return manifest(); },
    alertDispatcher: createAlertDispatcher({ sink }),
    spikeTracker: createRagPolicyAbstainSpikeTracker({ threshold: 3, windowMs: 60_000 }),
    timeoutMs: 1_000,
    ...overrides,
  });
  return { service, sink, calls };
}

const LEAKS = [
  CANON, CHUNK_TEXT, CANON_D, 'SECRET-D-TEXT', SECRET, 'secretprompt',
  'syn-chunk-1', 'syn-judgment-1', 'syn-judgment-d',
  '[Synthetic Citation]', 'recorded a narrow procedural point',
  hashCorpusText(CANON),
];

function assertNoLeak(value: unknown): void {
  const serialised = JSON.stringify(value);
  for (const leaked of LEAKS) {
    assert.ok(!serialised.includes(leaked), `output must not echo: ${leaked}`);
  }
}

describe('createRagAnswerGateService', () => {
  it('allows only via loaded chunks+manifest through the composed gate', async () => {
    const { service, sink, calls } = harness();
    const result = await service.evaluate(request());
    assert.equal(result.decision, 'allow');
    assert.equal(result.answerAllowed, true);
    assert.deepEqual(result.reasonCodes, ['ANSWER_ALLOWED']);
    assert.equal(result.stages.provenance.status, 'passed');
    assert.equal(result.stages.citation.status, 'passed');
    assert.equal(result.stages.policy.status, 'passed');
    assert.deepEqual(result.counts, {
      citedChunks: 1, citations: 1, boundChunks: 1, verifiedCitations: 1,
    });
    assert.deepEqual(result.loaders, { manifest: 'loaded', chunks: 'loaded' });
    assert.equal(result.alertStatus, 'not_required');
    assert.equal(result.provider, 'off');
    assert.equal(result.generationPerformed, false);
    assert.equal(result.translationVerified, false);
    assert.equal(result.gate0, 'open');
    assert.equal(result.levelACount, 0);
    assert.equal(result.officialVerifiedBadge, false);
    assert.equal(result.commercialClaimAllowed, false);
    assert.deepEqual(calls, { chunks: 1, manifest: 1 });
    assert.equal(sink.records.length, 0);
    assert.equal(Object.isFrozen(result), true);
    assertNoLeak(result);
  });

  it('passes loaders only cited ids/language/signal, never answer or citation text', async () => {
    let chunkArgs: unknown;
    let manifestArgs: unknown;
    const { service } = harness({
      loadChunks: async (args) => { chunkArgs = args; return [chunk()]; },
      loadManifest: async (args) => { manifestArgs = args; return manifest(); },
    });
    const result = await service.evaluate(request({
      citations: [citation(), citation({ quote: undefined })],
    }));
    assert.equal(result.decision, 'allow');
    const ca = chunkArgs as { chunkIds: string[]; language: string; signal: AbortSignal };
    assert.deepEqual(ca.chunkIds, ['syn-chunk-1']);
    assert.equal(ca.language, 'en');
    assert.ok(ca.signal instanceof AbortSignal);
    assert.equal(Object.isFrozen(ca.chunkIds), true);
    assert.deepEqual(Object.keys(ca).sort(), ['chunkIds', 'language', 'signal']);
    assert.deepEqual(Object.keys(manifestArgs as object), ['signal']);
    assert.ok(!JSON.stringify(chunkArgs).includes('secretprompt'));
  });

  it('ignores caller-supplied chunks/manifest: loaders are authoritative', async () => {
    // Inline material would allow, loaders return nothing usable.
    const spoof = harness({
      loadChunks: async () => [],
      loadManifest: async () => manifest(),
    });
    const refused = await spoof.service.evaluate(request({
      chunks: [chunk()], manifest: manifest(),
    }));
    assert.equal(refused.decision, 'abstain');
    assert.ok(refused.reasonCodes.includes('CITED_CHUNK_NOT_RETRIEVED'));
    assert.equal(spoof.sink.records.length, 1);
    assertNoLeak(refused);
    assertNoLeak(spoof.sink.records);

    // Inline material is garbage, loaders are good: still allows.
    const { service } = harness();
    const allowed = await service.evaluate(request({
      chunks: 'garbage', manifest: null,
    }));
    assert.equal(allowed.decision, 'allow');
  });

  it('provider not OFF abstains before any loader call and alerts critically', async () => {
    for (const provider of ['on', 'gemini', '', undefined, true, null]) {
      const { service, sink, calls } = harness();
      const result = await service.evaluate(request({ provider }));
      assert.equal(result.decision, 'abstain', String(provider));
      assert.deepEqual(result.reasonCodes, ['PROVIDER_NOT_OFF']);
      assert.deepEqual(result.loaders, { manifest: 'not_run', chunks: 'not_run' });
      assert.deepEqual(calls, { chunks: 0, manifest: 0 });
      assert.equal(result.alertStatus, 'dispatched');
      assert.equal(sink.records.length, 1);
      assert.equal(sink.records[0].severity, 'critical');
      assertNoLeak(result);
      assertNoLeak(sink.records);
    }
  });

  it('malformed requests abstain without loader calls or alerts', async () => {
    // {} is excluded: a missing provider is PROVIDER_NOT_OFF (above).
    for (const bad of [null, undefined, 'x', 42, [],
      request({ language: 'fr' }),
      request({ answerText: 7 }),
      request({ answerText: 'x'.repeat(50_001) }),
      request({ citations: 'no' }),
      request({ citations: [{}] }),
      request({ citations: [citation({ chunkId: ' syn-chunk-1 ' })] }),
      request({ citations: Array.from({ length: 101 }, () => citation()) }),
      request({ requireInlineMarkers: 'yes' }),
    ]) {
      const { service, sink, calls } = harness();
      const result = await service.evaluate(bad);
      assert.equal(result.decision, 'abstain', JSON.stringify(bad)?.slice(0, 60));
      assert.equal(result.answerAllowed, false);
      assert.deepEqual(result.loaders, { manifest: 'not_run', chunks: 'not_run' });
      assert.deepEqual(calls, { chunks: 0, manifest: 0 });
      assert.equal(result.alertStatus, 'not_required');
      assert.equal(sink.records.length, 0);
      assertNoLeak(result);
    }
    const { service, calls } = harness();
    const none = await service.evaluate(request({ citations: [] }));
    assert.deepEqual(none.reasonCodes, ['NO_CITATIONS']);
    assert.equal(none.abstentionMessage, RAG_ABSTENTION_MESSAGES.en);
    assert.deepEqual(calls, { chunks: 0, manifest: 0 });
  });

  it('loader failure (reject or sync throw) abstains, alerts counts-only', async () => {
    for (const [overrides, code, loaders] of [
      [{ loadChunks: async () => { throw new Error(`db down ${SECRET}`); } },
        'CHUNK_LOADER_FAILED', { manifest: 'loaded', chunks: 'failed' }],
      [{ loadManifest: async () => { throw new Error(`store down ${SECRET}`); } },
        'MANIFEST_LOADER_FAILED', { manifest: 'failed', chunks: 'loaded' }],
      [{ loadChunks: (() => { throw new Error(SECRET); }) as never },
        'CHUNK_LOADER_FAILED', { manifest: 'loaded', chunks: 'failed' }],
    ] as const) {
      const { service, sink } = harness(overrides);
      const result = await service.evaluate(request());
      assert.equal(result.decision, 'abstain', code);
      assert.deepEqual(result.reasonCodes, [code]);
      assert.deepEqual(result.loaders, loaders);
      assert.equal(result.stages.provenance.status, 'failed');
      assert.equal(result.stages.citation.status, 'not_run');
      assert.equal(result.stages.policy.status, 'not_run');
      assert.equal(result.counts.verifiedCitations, 0);
      assert.equal(result.alertStatus, 'dispatched');
      assert.equal(sink.records.length, 1);
      assertNoLeak(result);
      assertNoLeak(sink.records);
    }

    const both = harness({
      loadChunks: async () => { throw new Error(SECRET); },
      loadManifest: async () => { throw new Error(SECRET); },
    });
    const result = await both.service.evaluate(request());
    assert.equal(result.decision, 'abstain');
    assert.deepEqual(result.reasonCodes,
      ['MANIFEST_LOADER_FAILED', 'CHUNK_LOADER_FAILED']);
    assert.equal(both.sink.records.length, 1);
    assertNoLeak(result);
    assertNoLeak(both.sink.records);
  });

  it('loader timeout abstains, aborts the signal, late rejection is swallowed', async () => {
    let observedSignal: AbortSignal | undefined;
    const { service, sink } = harness({
      timeoutMs: 20,
      loadChunks: (args) => {
        observedSignal = args.signal;
        return new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`late ${SECRET}`)), 60));
      },
    });
    const result = await service.evaluate(request());
    assert.equal(result.decision, 'abstain');
    assert.deepEqual(result.reasonCodes, ['CHUNK_LOADER_TIMEOUT']);
    assert.deepEqual(result.loaders, { manifest: 'loaded', chunks: 'timeout' });
    assert.equal(observedSignal?.aborted, true);
    assert.equal(sink.records.length, 1);
    assertNoLeak(result);
    assertNoLeak(sink.records);
    // Let the late rejection land: it must not surface as unhandled.
    await new Promise((resolve) => setTimeout(resolve, 90));

    const manifestTimeout = harness({
      timeoutMs: 20,
      loadManifest: () => new Promise(() => {}),
    });
    const timedOut = await manifestTimeout.service.evaluate(request());
    assert.equal(timedOut.decision, 'abstain');
    assert.deepEqual(timedOut.reasonCodes, ['MANIFEST_LOADER_TIMEOUT']);
    assert.deepEqual(timedOut.loaders, { manifest: 'timeout', chunks: 'loaded' });
  });

  it('malformed loader output abstains and alerts, never allows', async () => {
    for (const [overrides, code, loaders] of [
      [{ loadChunks: async () => 'no' },
        'CHUNK_LOADER_MALFORMED', { manifest: 'loaded', chunks: 'malformed' }],
      [{ loadChunks: async () => null },
        'CHUNK_LOADER_MALFORMED', { manifest: 'loaded', chunks: 'malformed' }],
      [{ loadChunks: async () => Array.from({ length: 201 }, () => chunk()) },
        'CHUNK_LOADER_MALFORMED', { manifest: 'loaded', chunks: 'malformed' }],
      [{ loadManifest: async () => 'no' },
        'MANIFEST_LOADER_MALFORMED', { manifest: 'malformed', chunks: 'loaded' }],
      [{ loadManifest: async () => [] },
        'MANIFEST_LOADER_MALFORMED', { manifest: 'malformed', chunks: 'loaded' }],
    ] as const) {
      const { service, sink } = harness(overrides as Partial<RagAnswerGateServiceDeps>);
      const result = await service.evaluate(request());
      assert.equal(result.decision, 'abstain', code);
      assert.deepEqual(result.reasonCodes, [code]);
      assert.deepEqual(result.loaders, loaders);
      assert.equal(sink.records.length, 1, code);
      assertNoLeak(result);
      assertNoLeak(sink.records);
    }
  });

  it('misconfiguration abstains without calling loaders, and alerts', async () => {
    for (const deps of [
      {},
      { loadChunks: async () => [chunk()] },
      { loadManifest: async () => manifest() },
      { loadChunks: 'no', loadManifest: async () => manifest() },
      { loadChunks: async () => [chunk()], loadManifest: async () => manifest(), timeoutMs: 0 },
      { loadChunks: async () => [chunk()], loadManifest: async () => manifest(), timeoutMs: -5 },
      { loadChunks: async () => [chunk()], loadManifest: async () => manifest(), timeoutMs: Number.NaN },
      { loadChunks: async () => [chunk()], loadManifest: async () => manifest(), timeoutMs: 30_001 },
      { loadChunks: async () => [chunk()], loadManifest: async () => manifest(), timeoutMs: 1.5 },
    ]) {
      const sink = createInMemoryAlertSink();
      const service = createRagAnswerGateService({
        alertDispatcher: createAlertDispatcher({ sink }),
        spikeTracker: createRagPolicyAbstainSpikeTracker({ threshold: 3, windowMs: 60_000 }),
        ...deps,
      } as RagAnswerGateServiceDeps);
      const result = await service.evaluate(request());
      assert.equal(result.decision, 'abstain');
      assert.deepEqual(result.reasonCodes, ['SERVICE_MISCONFIGURED']);
      assert.deepEqual(result.loaders, { manifest: 'not_run', chunks: 'not_run' });
      assert.equal(result.alertStatus, 'dispatched');
      assert.equal(sink.records.length, 1);
      assertNoLeak(result);
      assertNoLeak(sink.records);
    }
  });

  it('cited Level D from the loader is always rejected and alerts critically', async () => {
    const { service, sink } = harness({
      loadChunks: async () => [chunk({
        chunkId: 'syn-chunk-d', caseId: 'syn-judgment-d', judgmentId: 'syn-judgment-d',
        authenticationLevel: 'D', text: CANON_D, canonicalText: CANON_D,
        charStart: 0, charEnd: CANON_D.length,
      })],
    });
    const result = await service.evaluate(request({
      answerText: `Claim ${SECRET}. [[cite:syn-chunk-d]]`,
      citations: [citation({
        chunkId: 'syn-chunk-d', judgmentId: 'syn-judgment-d', quote: undefined,
      })],
    }));
    assert.equal(result.decision, 'abstain');
    assert.ok(result.reasonCodes.includes('LEVEL_D_OR_QUARANTINED'));
    assert.equal(result.stages.citation.status, 'not_run');
    assert.equal(result.alertStatus, 'dispatched');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
    assertNoLeak(result);
    assertNoLeak(sink.records);
  });

  it('synthetic Level A may bind but never earns the badge; forged badge manifest fails', async () => {
    const levelA = harness({
      loadChunks: async () => [chunk({
        caseId: 'syn-judgment-a', judgmentId: 'syn-judgment-a', authenticationLevel: 'A',
      })],
    });
    const allowed = await levelA.service.evaluate(request({
      citations: [citation({ judgmentId: 'syn-judgment-a' })],
    }));
    assert.equal(allowed.decision, 'allow');
    assert.equal(allowed.officialVerifiedBadge, false);
    assert.equal(allowed.levelACount, 0);
    assert.equal(allowed.gate0, 'open');

    for (const forged of [
      { ...manifest(), officialVerifiedBadgeAllowed: true },
      { ...manifest(), synthetic: false },
      { ...manifest(), gate0: 'closed' },
      { ...manifest(), manifestHash: '0'.repeat(64) },
    ]) {
      const { service, sink } = harness({ loadManifest: async () => forged });
      const result = await service.evaluate(request());
      assert.equal(result.decision, 'abstain');
      assert.ok(result.reasonCodes.includes('MANIFEST_INVALID'));
      assert.equal(result.officialVerifiedBadge, false);
      assert.equal(sink.records.length, 1);
      assertNoLeak(result);
      assertNoLeak(sink.records);
    }
  });

  it('gate abstentions keep stage semantics; mismatch alerts only as a spike', async () => {
    const { service, sink } = harness();
    const bad = () => request({ citations: [citation({ paragraph: 99 })] });
    for (let i = 0; i < 2; i += 1) {
      const result = await service.evaluate(bad());
      assert.equal(result.decision, 'abstain');
      assert.equal(result.stages.provenance.status, 'passed');
      assert.equal(result.stages.citation.status, 'failed');
      assert.ok(result.reasonCodes.includes('PARAGRAPH_MISMATCH'));
      assert.equal(result.alertStatus, 'below_spike_threshold');
      assert.equal(sink.records.length, 0);
      assertNoLeak(result);
    }
    const third = await service.evaluate(bad());
    assert.equal(third.alertStatus, 'dispatched');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'warning');
    assertNoLeak(sink.records);
  });

  it('tampered loaded chunk fails provenance and alerts immediately', async () => {
    const { service, sink } = harness({
      loadChunks: async () => [chunk({ canonicalText: `${CANON}!` })],
    });
    const result = await service.evaluate(request());
    assert.equal(result.decision, 'abstain');
    assert.ok(result.reasonCodes.includes('CANONICAL_HASH_MISMATCH'));
    assert.equal(result.stages.citation.status, 'not_run');
    assert.equal(result.alertStatus, 'dispatched');
    assert.equal(sink.records.length, 1);
    assertNoLeak(result);
    assertNoLeak(sink.records);
  });

  it('throwing or hanging alert dispatcher never changes the decision', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => { throw new Error(`sink exploded ${SECRET}`); },
    };
    const failed = harness({
      alertDispatcher: throwing,
      loadChunks: async () => { throw new Error(SECRET); },
    });
    const refused = await failed.service.evaluate(request());
    assert.equal(refused.decision, 'abstain');
    assert.deepEqual(refused.reasonCodes, ['CHUNK_LOADER_FAILED']);
    assert.equal(refused.alertStatus, 'failed');
    assertNoLeak(refused);

    const hanging: AlertDispatcher = { dispatch: () => new Promise(() => {}) };
    const slow = harness({
      alertDispatcher: hanging,
      timeoutMs: 20,
      loadChunks: async () => { throw new Error(SECRET); },
    });
    const timedOut = await slow.service.evaluate(request());
    assert.equal(timedOut.decision, 'abstain');
    assert.equal(timedOut.alertStatus, 'failed');
    assertNoLeak(timedOut);
  });

  it('uncited quarantined loaded chunks neither leak nor change an allow', async () => {
    const { service, sink } = harness({
      loadChunks: async () => [
        chunk(),
        chunk({
          chunkId: 'syn-chunk-d', caseId: 'syn-judgment-d', judgmentId: 'syn-judgment-d',
          authenticationLevel: 'D', text: CANON_D, canonicalText: CANON_D,
          charStart: 0, charEnd: CANON_D.length,
        }),
      ],
    });
    const result = await service.evaluate(request());
    assert.equal(result.decision, 'allow');
    assert.deepEqual(result.counts, {
      citedChunks: 1, citations: 1, boundChunks: 1, verifiedCitations: 1,
    });
    assert.equal(sink.records.length, 0);
    assertNoLeak(result);
  });

  it('throwing getters in request or loader output fail closed without leaks', async () => {
    const evilRequest: Record<string, unknown> = {};
    Object.defineProperty(evilRequest, 'provider', {
      get() { throw new Error(SECRET); },
    });
    const first = harness();
    const refused = await first.service.evaluate(evilRequest);
    assert.equal(refused.decision, 'abstain');
    assert.equal(refused.answerAllowed, false);
    assertNoLeak(refused);
    assertNoLeak(first.sink.records);

    const evilChunk: Record<string, unknown> = { chunkId: 'syn-chunk-1' };
    Object.defineProperty(evilChunk, 'caseId', {
      get() { throw new Error(SECRET); },
    });
    const second = harness({ loadChunks: async () => [evilChunk] });
    const gated = await second.service.evaluate(request());
    assert.equal(gated.decision, 'abstain');
    assertNoLeak(gated);
    assertNoLeak(second.sink.records);
  });
});

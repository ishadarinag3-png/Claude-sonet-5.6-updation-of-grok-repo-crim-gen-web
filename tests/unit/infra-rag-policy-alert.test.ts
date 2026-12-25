import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRagGateRejectionAlert,
  buildRagPolicyAbstainSpikeAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
  createRagPolicyAbstainSpikeTracker,
  resolveRagPolicySpikeConfig,
  RAG_POLICY_SPIKE_DEFAULTS,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import { decideRagAnswerWithAlerting } from '../../lib/rag-gate-alerting.server';
import { decideRagAnswer } from '../../lib/rag-answer-policy';

// Synthetic fixtures only. External AI and the alert provider stay OFF;
// every alert lands in an in-memory local sink or a fail-closed no-send.
// Gate 0 remains open, Level A remains 0.

const SECRET = 'secretprompt person@example.com uid-secret-123';

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

const throwingDispatcher: AlertDispatcher = {
  dispatch: async () => {
    throw new Error(`sink exploded ${SECRET}`);
  },
};

function makeChunk(id: string, language: 'en' | 'pa' | 'hi', text: string, extra = {}) {
  return {
    chunkId: id,
    judgmentId: `syn-judgment-${id}`,
    citation: `[Synthetic Citation ${id}]`,
    paragraph: 3,
    page: 2,
    language,
    text,
    canonicalText: text,
    charStart: 0,
    charEnd: [...text].length,
    authenticationLevel: 'B',
    quarantined: false,
    treatment: 'unverified',
    treatmentEvidenceCount: 0,
    ...extra,
  };
}
const enChunk = makeChunk('syn-en-secret', 'en',
  'Synthetic English passage recording a narrow procedural point.');
const cite = (chunk: ReturnType<typeof makeChunk>) => ({
  chunkId: chunk.chunkId,
  judgmentId: chunk.judgmentId,
  paragraph: chunk.paragraph,
  page: chunk.page,
  citation: chunk.citation,
});
const enBase = {
  language: 'en',
  provider: 'off',
  answerText: `A narrow procedural point was recorded ${SECRET}. [[cite:syn-en-secret]]`,
  citations: [cite(enChunk)],
  chunks: [enChunk],
};
const paOnEnglish = {
  ...enBase,
  language: 'pa',
  answerText: `ਇੱਕ ਸੰਕੀਰਨ ਨੁਕਤਾ ਦਰਜ ਹੈ ${SECRET}। [[cite:syn-en-secret]]`,
};

describe('RAG policy abstain spike builder', () => {
  it('allowlisted policy codes reach counts; benign/allowed/secret codes never do', () => {
    const alert = buildRagPolicyAbstainSpikeAlert({
      operation: 'rag-answer',
      abstentions: 3,
      windowMs: 60_000,
      threshold: 3,
      reasonCounts: {
        LANGUAGE_GROUNDING_INSUFFICIENT: 2,
        ANSWER_SCRIPT_MISMATCH: 1,
        NO_RETRIEVED_CHUNKS: 9,
        ANSWER_ALLOWED: 9,
        [SECRET]: 9,
      } as never,
      languageCounts: { pa: 2, hi: 1, fr: 9 } as never,
    });
    assert.ok(alert);
    assert.equal(alert.signal, 'rag_gate_rejection');
    assert.equal(alert.severity, 'warning');
    assert.equal(alert.dedupeKey, 'rag-policy:rag-answer:spike');
    assert.deepEqual(alert.context, {
      operation: 'rag-answer',
      abstentions: 3,
      windowMs: 60_000,
      threshold: 3,
      reasonCounts: { LANGUAGE_GROUNDING_INSUFFICIENT: 2, ANSWER_SCRIPT_MISMATCH: 1 },
      languageCounts: { pa: 2, hi: 1 },
    });
    assert.ok(!JSON.stringify(alert).includes('secretprompt'));
  });

  it('is null below threshold, on invalid numbers, and with no alertable codes', () => {
    const base = {
      abstentions: 2, windowMs: 60_000, threshold: 3,
      reasonCounts: { LANGUAGE_GROUNDING_INSUFFICIENT: 2 },
    };
    assert.equal(buildRagPolicyAbstainSpikeAlert(base), null);
    assert.equal(buildRagPolicyAbstainSpikeAlert({ ...base, abstentions: 3, threshold: 0 }), null);
    assert.equal(buildRagPolicyAbstainSpikeAlert({
      ...base, abstentions: 3,
      reasonCounts: { NO_CITATIONS: 3, EMPTY_ANSWER: 3 },
    }), null);
  });

  it('policy codes are in the shared gate allowlist (language/script = warning)', () => {
    for (const code of ['LANGUAGE_GROUNDING_INSUFFICIENT', 'ANSWER_SCRIPT_MISMATCH']) {
      const alert = buildRagGateRejectionAlert({ reasonCodes: [code] });
      assert.equal(alert.severity, 'warning', code);
      assert.deepEqual(
        (alert.context as { reasonCounts: unknown }).reasonCounts, { [code]: 1 });
    }
  });

  it('spike config cannot be disabled by environment; values are clamped', () => {
    assert.deepEqual(resolveRagPolicySpikeConfig({}), RAG_POLICY_SPIKE_DEFAULTS);
    assert.deepEqual(
      resolveRagPolicySpikeConfig({
        CLPA_RAG_POLICY_SPIKE_THRESHOLD: '0',
        CLPA_RAG_POLICY_SPIKE_WINDOW_MS: 'nope',
      }),
      RAG_POLICY_SPIKE_DEFAULTS);
    const clamped = resolveRagPolicySpikeConfig({
      CLPA_RAG_POLICY_SPIKE_THRESHOLD: '999999',
      CLPA_RAG_POLICY_SPIKE_WINDOW_MS: '999999999',
    });
    assert.ok(clamped.threshold <= 1_000);
    assert.ok(clamped.windowMs <= 3_600_000);
  });
});

describe('RAG policy abstain spike tracker', () => {
  it('allow and benign abstentions never alert and never count toward a spike', () => {
    const tracker = createRagPolicyAbstainSpikeTracker({ threshold: 2, windowMs: 60_000 });
    const now = new Date('2026-12-26T00:00:00Z');
    assert.equal(tracker.recordDecision(
      { decision: 'allow', reasonCodes: ['ANSWER_ALLOWED'], language: 'en' }, now), null);
    // Even a forged critical code on an allow decision must not alert.
    assert.equal(tracker.recordDecision(
      { decision: 'allow', reasonCodes: ['PROVIDER_NOT_OFF'], language: 'en' }, now), null);
    for (const code of ['EMPTY_ANSWER', 'NO_RETRIEVED_CHUNKS', 'NO_CITATIONS',
      'NO_GROUNDED_PASSAGE', 'INVALID_INPUT']) {
      assert.equal(tracker.recordDecision(
        { decision: 'abstain', reasonCodes: [code], language: 'en' }, now), null, code);
    }
    // One alertable abstention after all that is still below threshold 2.
    assert.equal(tracker.recordDecision(
      { decision: 'abstain', reasonCodes: ['LANGUAGE_GROUNDING_INSUFFICIENT'], language: 'pa' },
      now), null);
  });

  it('language-grounding spike fires at threshold with counts only, then re-earns', () => {
    const tracker = createRagPolicyAbstainSpikeTracker({ threshold: 3, windowMs: 60_000 });
    const t0 = new Date('2026-12-26T00:00:00Z');
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    const lang = { decision: 'abstain' as const, reasonCodes: ['LANGUAGE_GROUNDING_INSUFFICIENT'], language: 'pa' as const };
    assert.equal(tracker.recordDecision(lang, at(0)), null);
    assert.equal(tracker.recordDecision(
      { decision: 'abstain', reasonCodes: ['ANSWER_SCRIPT_MISMATCH'], language: 'hi' }, at(1)), null);
    const spike = tracker.recordDecision(lang, at(2));
    assert.ok(spike);
    assert.equal(spike.severity, 'warning');
    assert.deepEqual(spike.context, {
      operation: 'rag-answer-policy',
      abstentions: 3,
      windowMs: 60_000,
      threshold: 3,
      reasonCounts: { LANGUAGE_GROUNDING_INSUFFICIENT: 2, ANSWER_SCRIPT_MISMATCH: 1 },
      languageCounts: { pa: 2, hi: 1 },
    });
    // Reset after firing: the next spike must re-earn the threshold.
    assert.equal(tracker.recordDecision(lang, at(3)), null);
    assert.equal(tracker.recordDecision(lang, at(4)), null);
    assert.ok(tracker.recordDecision(lang, at(5)));
  });

  it('window expiry drops stale abstentions; broken clock still counts', () => {
    const tracker = createRagPolicyAbstainSpikeTracker({ threshold: 2, windowMs: 10_000 });
    const t0 = new Date('2026-12-26T00:00:00Z');
    const lang = { decision: 'abstain' as const, reasonCodes: ['LANGUAGE_GROUNDING_INSUFFICIENT'], language: 'pa' as const };
    assert.equal(tracker.recordDecision(lang, t0), null);
    assert.equal(tracker.recordDecision(lang, new Date(t0.getTime() + 11_000)), null);
    // Broken clock falls back to wall-clock now and still counts.
    const broken = createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 10_000 });
    assert.ok(broken.recordDecision(lang, new Date(Number.NaN)));
  });

  it('critical abstentions alert immediately once and are not double-counted in the spike', () => {
    const tracker = createRagPolicyAbstainSpikeTracker({ threshold: 2, windowMs: 60_000 });
    const now = new Date('2026-12-26T00:00:00Z');
    for (const code of ['UNSUPPORTED_CITATION', 'QUARANTINED_CHUNK', 'PROVIDER_NOT_OFF',
      'FABRICATED_PASSAGE', 'PROMPT_INJECTION_IN_SOURCE', 'TREATMENT_OVERCLAIM']) {
      const alert = tracker.recordDecision(
        { decision: 'abstain', reasonCodes: [code], language: 'en' }, now);
      assert.ok(alert, code);
      assert.equal(alert.severity, 'critical', code);
      assert.deepEqual(
        (alert.context as { reasonCounts: unknown }).reasonCounts, { [code]: 1 }, code);
    }
    // Criticals above must not have fed the spike window: one language
    // abstention is still below threshold, the second spikes without
    // any critical code in its counts.
    const lang = { decision: 'abstain' as const, reasonCodes: ['LANGUAGE_GROUNDING_INSUFFICIENT'], language: 'pa' as const };
    assert.equal(tracker.recordDecision(lang, now), null);
    const spike = tracker.recordDecision(lang, now);
    assert.ok(spike);
    assert.deepEqual(
      (spike.context as { reasonCounts: unknown }).reasonCounts,
      { LANGUAGE_GROUNDING_INSUFFICIENT: 2 });
  });

  it('unknown runtime codes bucket as UNCLASSIFIED without echoing content', () => {
    const tracker = createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 60_000 });
    const alert = tracker.recordDecision(
      { decision: 'abstain', reasonCodes: [SECRET], language: 'en' },
      new Date('2026-12-26T00:00:00Z'));
    assert.ok(alert);
    assert.deepEqual(
      (alert.context as { reasonCounts: unknown }).reasonCounts, { UNCLASSIFIED: 1 });
    assert.ok(!JSON.stringify(alert).includes('secretprompt'));
  });
});

describe('decideRagAnswerWithAlerting (single alert path, no double-alert)', () => {
  it('allow and benign abstentions never alert; decision identical to pure gate', async () => {
    const { sink, alertDispatcher } = harness();
    const spikeTracker = createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 60_000 });
    for (const input of [enBase, { ...enBase, chunks: [] }, { ...enBase, citations: [] },
      { ...enBase, answerText: '  ' }, null]) {
      const result = await decideRagAnswerWithAlerting(input, { alertDispatcher, spikeTracker });
      assert.deepEqual(result, decideRagAnswer(input));
    }
    assert.equal(sink.records.length, 0);
  });

  it('provider-not-off, fabricated and Level D/quarantine-cited each alert exactly once, critical, counts-only', async () => {
    const quarantined = makeChunk('syn-quar-secret', 'en',
      'Synthetic quarantined passage.', { authenticationLevel: 'D', quarantined: true });
    const cases: Array<[unknown, string]> = [
      [{ ...enBase, provider: 'external' }, 'PROVIDER_NOT_OFF'],
      [{
        ...enBase,
        answerText: `Fabricated ${SECRET}. [[cite:syn-ghost-secret]]`,
        citations: [{ chunkId: 'syn-ghost-secret', judgmentId: 'syn-judgment-ghost', paragraph: 3 }],
      }, 'UNSUPPORTED_CITATION'],
      [{
        ...enBase,
        answerText: `Claim ${SECRET}. [[cite:syn-quar-secret]]`,
        citations: [cite(quarantined)],
        chunks: [enChunk, quarantined],
      }, 'QUARANTINED_CHUNK'],
    ];
    for (const [input, code] of cases) {
      const { sink, alertDispatcher } = harness();
      const spikeTracker = createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 60_000 });
      const result = await decideRagAnswerWithAlerting(input, { alertDispatcher, spikeTracker });
      assert.equal(result.decision, 'abstain', code);
      assert.deepEqual(result, decideRagAnswer(input), code);
      // Exactly one record: the policy wrapper is the only alert path
      // (it must not also run the citation-verification wrapper).
      assert.equal(sink.records.length, 1, code);
      const record = sink.records[0];
      assert.equal(record.signal, 'rag_gate_rejection', code);
      assert.equal(record.severity, 'critical', code);
      assert.equal(record.provider, 'off', code);
      assert.equal(record.externalSendingEnabled, false, code);
      assert.deepEqual(
        (record.context as { reasonCounts: unknown }).reasonCounts, { [code]: 1 }, code);
      const serialized = JSON.stringify(record);
      for (const leaked of ['secretprompt', 'person@example.com', 'uid-secret-123',
        'syn-en-secret', 'syn-ghost-secret', 'syn-quar-secret',
        'Synthetic Citation', 'narrow procedural point']) {
        assert.ok(!serialized.includes(leaked), `${code} leaked ${leaked}`);
      }
    }
  });

  it('language-grounding abstentions alert only as a spike (counts/language only)', async () => {
    const { sink, alertDispatcher } = harness();
    const spikeTracker = createRagPolicyAbstainSpikeTracker({ threshold: 3, windowMs: 60_000 });
    for (let i = 0; i < 2; i++) {
      const result = await decideRagAnswerWithAlerting(paOnEnglish, { alertDispatcher, spikeTracker });
      assert.equal(result.decision, 'abstain');
      assert.deepEqual(result.reasonCodes, ['LANGUAGE_GROUNDING_INSUFFICIENT']);
    }
    assert.equal(sink.records.length, 0);
    await decideRagAnswerWithAlerting(paOnEnglish, { alertDispatcher, spikeTracker });
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.severity, 'warning');
    assert.deepEqual(
      (record.context as { reasonCounts: unknown }).reasonCounts,
      { LANGUAGE_GROUNDING_INSUFFICIENT: 3 });
    assert.deepEqual(
      (record.context as { languageCounts: unknown }).languageCounts, { pa: 3 });
    const serialized = JSON.stringify(record);
    for (const leaked of ['secretprompt', 'syn-en-secret', 'Synthetic Citation']) {
      assert.ok(!serialized.includes(leaked), `spike leaked ${leaked}`);
    }
  });

  it('throwing sink and provider-OFF no-send never change the decision', async () => {
    const spikeTracker = createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 60_000 });
    const refused = await decideRagAnswerWithAlerting(
      { ...enBase, provider: 'external' },
      { alertDispatcher: throwingDispatcher, spikeTracker });
    assert.deepEqual(refused, decideRagAnswer({ ...enBase, provider: 'external' }));

    const noSend = createAlertDispatcher({ env: { CLPA_ALERT_PROVIDER: 'pagerduty' } });
    const result = await decideRagAnswerWithAlerting(
      { ...enBase, provider: 'external' },
      { alertDispatcher: noSend, spikeTracker: createRagPolicyAbstainSpikeTracker({ threshold: 1, windowMs: 60_000 }) });
    assert.equal(result.decision, 'abstain');
  });
});

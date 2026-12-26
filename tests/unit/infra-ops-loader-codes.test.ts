import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRagGateRejectionAlert,
  buildRagPolicyAbstainSpikeAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
  createRagPolicyAbstainSpikeTracker,
} from '../../lib/ops-alerting.server';
import { createRagAnswerGateService } from '../../lib/rag-answer-gate-service.server';

// Synthetic fixtures only. External AI and the alert provider stay OFF;
// alerts land in an in-memory local sink. Gate 0 open, Level A 0.
// Gap fixed here: RAG answer-gate service loader/misconfiguration codes
// (df10627) bucketed as UNCLASSIFIED in ops alert context, so operators
// could not tell a chunk-loader outage from a manifest timeout or a
// misconfigured service. Each code must classify distinctly, counts
// only; unknown/hostile runtime strings still bucket as UNCLASSIFIED
// and are never echoed.

const SECRET = 'secretprompt person@example.com uid-secret-123';
const HASH_LIKE = 'a'.repeat(64);

// Misconfiguration, internal failure and loader failed/malformed mean
// the gate cannot evaluate at all (critical, operator action). Loader
// timeouts are bounded/degraded (warning), mirroring search_timeout
// and provider_timeout; the service still alerts them immediately.
const SERVICE_CODES: Array<[string, 'critical' | 'warning']> = [
  ['SERVICE_MISCONFIGURED', 'critical'],
  ['SERVICE_INTERNAL_FAILURE', 'critical'],
  ['CHUNK_LOADER_FAILED', 'critical'],
  ['CHUNK_LOADER_TIMEOUT', 'warning'],
  ['CHUNK_LOADER_MALFORMED', 'critical'],
  ['MANIFEST_LOADER_FAILED', 'critical'],
  ['MANIFEST_LOADER_TIMEOUT', 'warning'],
  ['MANIFEST_LOADER_MALFORMED', 'critical'],
];

function reasonCounts(alert: { context?: unknown }): unknown {
  return (alert.context as { reasonCounts: unknown }).reasonCounts;
}

describe('RAG gate service loader codes in ops alerting', () => {
  it('each service/loader code classifies distinctly, never UNCLASSIFIED', () => {
    const dedupeKeys = new Set<string>();
    for (const [code, severity] of SERVICE_CODES) {
      const alert = buildRagGateRejectionAlert({ reasonCodes: [code] });
      assert.equal(alert.signal, 'rag_gate_rejection', code);
      assert.equal(alert.severity, severity, code);
      assert.deepEqual(reasonCounts(alert), { [code]: 1 }, code);
      assert.ok(alert.message.includes(`(${code})`), code);
      assert.equal(
        alert.dedupeKey, `rag-gate:rag-gate:${code.toLowerCase()}`, code);
      dedupeKeys.add(alert.dedupeKey);
      assert.ok(!JSON.stringify(alert).includes('UNCLASSIFIED'), code);
    }
    assert.equal(dedupeKeys.size, SERVICE_CODES.length);
  });

  it('combined codes keep distinct counts; critical outranks timeout warning', () => {
    const alert = buildRagGateRejectionAlert({
      operation: 'rag-answer-gate',
      reasonCodes: [
        ...SERVICE_CODES.map(([code]) => code),
        'CHUNK_LOADER_FAILED',
        'MANIFEST_LOADER_TIMEOUT',
      ],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      SERVICE_MISCONFIGURED: 1,
      SERVICE_INTERNAL_FAILURE: 1,
      CHUNK_LOADER_FAILED: 2,
      CHUNK_LOADER_TIMEOUT: 1,
      CHUNK_LOADER_MALFORMED: 1,
      MANIFEST_LOADER_FAILED: 1,
      MANIFEST_LOADER_TIMEOUT: 2,
      MANIFEST_LOADER_MALFORMED: 1,
    });
    assert.equal(
      (alert.context as { totalRejections: number }).totalRejections, 10);
  });

  it('unknown/hostile strings bucket as UNCLASSIFIED and never leak', () => {
    const hostile = [
      SECRET,
      HASH_LIKE,
      'syn-chunk-secret-id',
      'chunk_loader_failed', // lowercase variant is not the code
      ' CHUNK_LOADER_FAILED ', // padded variant is not the code
      'CHUNK_LOADER_FAILED_EXTRA', // near-miss suffix
      'CHUNK_LOADER',
      'SERVICE_MISCONFIGURED; DROP TABLE',
      '',
    ];
    const alert = buildRagGateRejectionAlert({ reasonCodes: hostile });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: hostile.length });
    const serialized = JSON.stringify(alert);
    for (const leaked of ['secretprompt', 'person@example.com',
      'uid-secret-123', HASH_LIKE, 'syn-chunk-secret-id', 'DROP TABLE']) {
      assert.ok(!serialized.includes(leaked), `leaked ${leaked}`);
    }
  });

  it('non-string runtime values bucket as UNCLASSIFIED without throwing', () => {
    const alert = buildRagGateRejectionAlert({
      reasonCodes: [null, undefined, 42, {}, ['CHUNK_LOADER_FAILED']] as never,
    });
    assert.deepEqual(reasonCounts(alert), { UNCLASSIFIED: 5 });
    assert.ok(!JSON.stringify(alert).includes('CHUNK_LOADER_FAILED'));
  });

  it('known codes stay distinct beside hostile ones', () => {
    const alert = buildRagGateRejectionAlert({
      reasonCodes: ['MANIFEST_LOADER_MALFORMED', SECRET, 'CHUNK_LOADER_TIMEOUT'],
    });
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(reasonCounts(alert), {
      CHUNK_LOADER_TIMEOUT: 1,
      MANIFEST_LOADER_MALFORMED: 1,
      UNCLASSIFIED: 1,
    });
    assert.ok(!JSON.stringify(alert).includes('secretprompt'));
  });

  it('policy tracker: critical loader code immediate, timeout spikes distinctly', () => {
    const now = new Date('2026-12-26T00:00:00Z');
    const tracker = createRagPolicyAbstainSpikeTracker({
      threshold: 2, windowMs: 60_000,
    });
    const critical = tracker.recordDecision(
      { decision: 'abstain', reasonCodes: ['SERVICE_MISCONFIGURED'] }, now);
    assert.ok(critical);
    assert.equal(critical.severity, 'critical');
    assert.deepEqual(reasonCounts(critical), { SERVICE_MISCONFIGURED: 1 });

    const timeout = { decision: 'abstain' as const, reasonCodes: ['CHUNK_LOADER_TIMEOUT'] };
    assert.equal(tracker.recordDecision(timeout, now), null);
    const spike = tracker.recordDecision(timeout, now);
    assert.ok(spike);
    assert.equal(spike.severity, 'warning');
    assert.deepEqual(reasonCounts(spike), { CHUNK_LOADER_TIMEOUT: 2 });
  });

  it('spike builder preserves loader counts and drops hostile keys', () => {
    const alert = buildRagPolicyAbstainSpikeAlert({
      abstentions: 3,
      windowMs: 60_000,
      threshold: 3,
      reasonCounts: {
        CHUNK_LOADER_TIMEOUT: 2,
        MANIFEST_LOADER_TIMEOUT: 1,
        [SECRET]: 9,
      } as never,
    });
    assert.ok(alert);
    assert.deepEqual(reasonCounts(alert), {
      CHUNK_LOADER_TIMEOUT: 2,
      MANIFEST_LOADER_TIMEOUT: 1,
    });
    assert.ok(!JSON.stringify(alert).includes('secretprompt'));
  });

  it('service end-to-end: loader failure and misconfiguration alert distinctly', async () => {
    const request = {
      provider: 'off',
      language: 'en',
      answerText: 'Synthetic answer. [[cite:syn-chunk-1]]',
      citations: [{ chunkId: 'syn-chunk-1' }],
    };

    const sink = createInMemoryAlertSink();
    const service = createRagAnswerGateService({
      loadManifest: async () => ({}),
      loadChunks: async () => { throw new Error(SECRET); },
      alertDispatcher: createAlertDispatcher({ sink }),
    });
    const refused = await service.evaluate(request);
    assert.deepEqual(refused.reasonCodes, ['CHUNK_LOADER_FAILED']);
    assert.equal(refused.alertStatus, 'dispatched');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(reasonCounts(sink.records[0]), { CHUNK_LOADER_FAILED: 1 });
    assert.ok(!JSON.stringify(sink.records).includes('secretprompt'));

    const sink2 = createInMemoryAlertSink();
    const misconfigured = createRagAnswerGateService({
      alertDispatcher: createAlertDispatcher({ sink: sink2 }),
    } as never);
    const abstained = await misconfigured.evaluate(request);
    assert.deepEqual(abstained.reasonCodes, ['SERVICE_MISCONFIGURED']);
    assert.equal(sink2.records.length, 1);
    assert.equal(sink2.records[0].severity, 'critical');
    assert.deepEqual(
      reasonCounts(sink2.records[0]), { SERVICE_MISCONFIGURED: 1 });
  });
});

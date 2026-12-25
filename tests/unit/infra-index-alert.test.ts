import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIngestionIdempotencyKey,
  planIndexIngestion,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
} from '../../lib/search/index-ingestion.server';
import {
  IndexApplyError,
  MAX_PLAN_OPERATIONS,
  type IndexApplyLedger,
  type IndexApplyResult,
  type IndexBatchAck,
  type IndexIngestWriter,
  type IndexWriterBatch,
} from '../../lib/search/index-ingest-applier.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
  resetDefaultAlertDispatcherForTests,
  type AlertDispatcher,
  type AlertDispatchResult,
  type AlertInput,
} from '../../lib/ops-alerting.server';
import {
  applyIndexIngestionPlanWithAlerting,
  buildIndexApplyPartialFailureAlert,
  buildIndexApplyValidationAlert,
  createIndexApplyAlertTracker,
  resetDefaultIndexApplyAlertTrackerForTests,
  INDEX_APPLY_ALERT_COOLDOWN_MS,
  INDEX_APPLY_ALERT_TRACKER_MAX_ENTRIES,
} from '../../lib/search/index-apply-alerting.server';

// Synthetic fixtures only: no real judgment, person, citation or corpus.
// Gate 0 remains open, Level A remains 0, pilot remains unintegrated,
// payments/external AI OFF. The wrapper only ever talks to an injected
// writer fake and the provider-OFF ops dispatcher — no live index, no
// network, no deployment. Alert payloads must carry counts and
// allowlisted labels only: never chunk/judgment ids, text hashes,
// checkpoint/fingerprint values, writer error text or PII.

const SECRET_CHUNK = 'SYN-C-SECRET-999';
const SECRET_JUDGMENT = 'SYN-J-SECRET-999';
const SECRET_EMAIL = 'person@example.com';

function record(
  overrides: Partial<IndexIngestionChunkRecord> = {},
): IndexIngestionChunkRecord {
  return {
    judgmentId: 'SYN-J-1',
    chunkId: 'SYN-C-1',
    level: 'B',
    quarantine: false,
    privacyHoldout: false,
    textHash: 'syn-hash-1',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function upsertPlan(count: number): IndexIngestionPlan {
  const records = Array.from({ length: count }, (_, i) =>
    record({
      chunkId: `SYN-C-${String(i).padStart(3, '0')}`,
      textHash: `syn-hash-${i}`,
    }),
  );
  return planIndexIngestion(records, []);
}

/** Plan poisoned with a Level D upsert: whole-plan validation refusal. */
function levelDPlan(): IndexIngestionPlan {
  const plan = upsertPlan(2);
  return {
    ...plan,
    upserts: [
      ...plan.upserts,
      {
        chunkId: SECRET_CHUNK,
        judgmentId: SECRET_JUDGMENT,
        level: 'D',
        officialVerifiedBadge: false,
        idempotencyKey: computeIngestionIdempotencyKey({
          judgmentId: SECRET_JUDGMENT,
          chunkId: SECRET_CHUNK,
          textHash: 'syn-secret-hash',
        }),
        textHash: 'syn-secret-hash',
        updatedAt: '2026-12-25T10:00:00.000Z',
      },
    ],
  } as unknown as IndexIngestionPlan;
}

class FakeWriter implements IndexIngestWriter {
  batches: IndexWriterBatch[] = [];
  failOnBatchIndex: number | null = null;
  ackOverride: unknown = undefined;

  async applyBatch(batch: IndexWriterBatch): Promise<IndexBatchAck> {
    this.batches.push(batch);
    if (this.failOnBatchIndex === batch.batchIndex) {
      throw new Error(
        `synthetic writer failure for ${SECRET_CHUNK} ${SECRET_EMAIL}`,
      );
    }
    if (this.ackOverride !== undefined) {
      return this.ackOverride as IndexBatchAck;
    }
    return { status: 'applied' };
  }
}

class FakeLedger implements IndexApplyLedger {
  keys = new Set<string>();
  failRecord = false;

  async has(idempotencyKey: string): Promise<boolean> {
    return this.keys.has(idempotencyKey);
  }

  async record(idempotencyKeys: readonly string[]): Promise<void> {
    if (this.failRecord) {
      throw new Error(`synthetic ledger failure ${SECRET_EMAIL}`);
    }
    for (const key of idempotencyKeys) this.keys.add(key);
  }
}

const COOLDOWN_MS = 60_000;

function harness(startMs = Date.parse('2026-12-25T12:00:00.000Z')) {
  const sink = createInMemoryAlertSink();
  const realDispatcher = createAlertDispatcher({
    sink,
    cooldownMs: COOLDOWN_MS,
  });
  let dispatchCalls = 0;
  const alertDispatcher: AlertDispatcher = {
    async dispatch(input: AlertInput): Promise<AlertDispatchResult> {
      dispatchCalls += 1;
      return realDispatcher.dispatch(input);
    },
  };
  const tracker = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
  let nowMs = startMs;
  return {
    sink,
    alertDispatcher,
    tracker,
    dispatchCalls: () => dispatchCalls,
    now: () => new Date(nowMs),
    advance: (ms: number) => {
      nowMs += ms;
    },
    alerting: () => ({
      alertDispatcher,
      tracker,
      now: () => new Date(nowMs),
    }),
  };
}

function assertNoSecrets(serialized: string): void {
  for (const secret of [
    SECRET_CHUNK,
    SECRET_JUDGMENT,
    SECRET_EMAIL,
    'syn-secret-hash',
    'SYN-C-',
    'SYN-J-',
  ]) {
    assert.ok(!serialized.includes(secret), `alert leaked ${secret}`);
  }
}

describe('applyIndexIngestionPlanWithAlerting', () => {
  it('completed, dry-run and incomplete results emit no alert', async () => {
    const h = harness();

    const completed = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(3),
      new FakeWriter(),
      { batchSize: 2 },
      h.alerting(),
    );
    assert.equal(completed.status, 'completed');

    const dryWriter = new FakeWriter();
    const dryRun = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(3),
      dryWriter,
      { batchSize: 2, dryRun: true },
      h.alerting(),
    );
    assert.equal(dryRun.status, 'dry_run');
    assert.equal(dryWriter.batches.length, 0);

    const incomplete = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(6),
      new FakeWriter(),
      { batchSize: 2, maxBatches: 1 },
      h.alerting(),
    );
    assert.equal(incomplete.status, 'incomplete');

    assert.equal(h.dispatchCalls(), 0);
    assert.equal(h.sink.records.length, 0);
  });

  it('partial_failure emits exactly one critical counts-only alert', async () => {
    const h = harness();
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 1;
    const result = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(6),
      writer,
      { batchSize: 2 },
      h.alerting(),
    );

    assert.equal(result.status, 'partial_failure');
    assert.equal(result.batchesCommitted, 1);
    assert.equal(h.dispatchCalls(), 1);
    assert.equal(h.sink.records.length, 1);

    const alert = h.sink.records[0];
    assert.ok(alert);
    assert.equal(alert.signal, 'search_index_failure');
    assert.equal(alert.severity, 'critical');
    assert.deepEqual(alert.routes, ['ops', 'owner']);
    assert.equal(alert.provider, 'off');
    assert.equal(alert.externalSendingEnabled, false);
    assert.deepEqual(alert.context, {
      operation: 'index-apply',
      outcome: 'partial_failure',
      reason: 'writer_failed',
      totalOperations: 6,
      totalBatches: 3,
      batchesCommitted: 1,
      upsertsApplied: 2,
      tombstonesApplied: 0,
      operationsSkippedIdempotent: 0,
      failedBatchIndex: 1,
      nextBatchIndex: 1,
    });
    const serialized = JSON.stringify(alert);
    assertNoSecrets(serialized);
    assert.ok(!serialized.includes(result.planFingerprint));
    assert.ok(result.checkpoint);
    assert.ok(!serialized.includes(result.checkpoint as string));
  });

  it('writer_ack_invalid and ledger_failed partial failures alert once as critical', async () => {
    const ackHarness = harness();
    const ackWriter = new FakeWriter();
    ackWriter.ackOverride = { status: 'maybe' };
    const ackResult = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      ackWriter,
      { batchSize: 2 },
      ackHarness.alerting(),
    );
    assert.equal(ackResult.status, 'partial_failure');
    assert.equal(ackResult.failure?.reason, 'writer_ack_invalid');
    assert.equal(ackHarness.sink.records.length, 1);
    assert.equal(ackHarness.sink.records[0]?.severity, 'critical');
    assert.equal(
      (ackHarness.sink.records[0]?.context as { reason?: string })?.reason,
      'writer_ack_invalid',
    );

    const ledgerHarness = harness();
    const ledger = new FakeLedger();
    ledger.failRecord = true;
    const ledgerResult = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      new FakeWriter(),
      { batchSize: 2, ledger },
      ledgerHarness.alerting(),
    );
    assert.equal(ledgerResult.status, 'partial_failure');
    assert.equal(ledgerResult.failure?.reason, 'ledger_failed');
    assert.equal(ledgerHarness.sink.records.length, 1);
    assert.equal(ledgerHarness.sink.records[0]?.severity, 'critical');
    assertNoSecrets(JSON.stringify(ledgerHarness.sink.records[0]));
  });

  it('validation rejection alerts once, rethrows unchanged and writes nothing', async () => {
    const h = harness();
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlanWithAlerting(
        levelDPlan(),
        writer,
        { batchSize: 1 },
        h.alerting(),
      ),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );
    assert.equal(writer.batches.length, 0);
    assert.equal(h.dispatchCalls(), 1);
    assert.equal(h.sink.records.length, 1);
    const alert = h.sink.records[0];
    assert.ok(alert);
    assert.equal(alert.signal, 'search_index_failure');
    // A Level D / badge / tampered-key plan is an integrity signal.
    assert.equal(alert.severity, 'critical');
    assert.equal(alert.provider, 'off');
    assert.equal(alert.externalSendingEnabled, false);
    assert.deepEqual(alert.context, {
      operation: 'index-apply',
      outcome: 'validation_rejected',
      reason: 'INVALID_PLAN',
      upsertCount: 3,
      tombstoneCount: 0,
      requestedDryRun: false,
    });
    assertNoSecrets(JSON.stringify(alert));
  });

  it('caller/config validation rejections are warning, not critical', async () => {
    const h = harness();
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlanWithAlerting(
        upsertPlan(3),
        writer,
        { batchSize: 0 },
        h.alerting(),
      ),
      (error: unknown) =>
        error instanceof IndexApplyError &&
        error.code === 'INVALID_BATCH_SIZE',
    );
    assert.equal(writer.batches.length, 0);
    assert.equal(h.sink.records.length, 1);
    assert.equal(h.sink.records[0]?.severity, 'warning');
    assert.deepEqual(h.sink.records[0]?.routes, ['ops']);
    assert.equal(
      (h.sink.records[0]?.context as { reason?: string })?.reason,
      'INVALID_BATCH_SIZE',
    );
  });

  it('oversized plan rejection alerts with counts only', async () => {
    const h = harness();
    const oversized = {
      dryRun: true,
      upserts: Array.from({ length: MAX_PLAN_OPERATIONS + 1 }, () => ({})),
      tombstones: [],
      rejected: [],
      noops: [],
    } as unknown as IndexIngestionPlan;
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlanWithAlerting(oversized, writer, {}, h.alerting()),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'PLAN_TOO_LARGE',
    );
    assert.equal(writer.batches.length, 0);
    assert.equal(h.sink.records.length, 1);
    assert.equal(h.sink.records[0]?.severity, 'warning');
    assert.equal(
      (h.sink.records[0]?.context as { upsertCount?: number })?.upsertCount,
      MAX_PLAN_OPERATIONS + 1,
    );
  });

  it('a dry-run attempt that fails validation still alerts once (zero writes)', async () => {
    // The dry_run *result* is silent (above); a validation refusal is an
    // integrity signal even when the caller asked for a dry run, mirroring
    // planIndexIngestionWithAlerting where the planner is always dry-run.
    const h = harness();
    const writer = new FakeWriter();
    await assert.rejects(
      applyIndexIngestionPlanWithAlerting(
        levelDPlan(),
        writer,
        { dryRun: true },
        h.alerting(),
      ),
      (error: unknown) =>
        error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
    );
    assert.equal(writer.batches.length, 0);
    assert.equal(h.sink.records.length, 1);
    assert.equal(
      (h.sink.records[0]?.context as { requestedDryRun?: boolean })
        ?.requestedDryRun,
      true,
    );
  });

  it('a throwing sink never masks or alters the partial_failure result', async () => {
    let sinkAttempts = 0;
    const alertDispatcher = createAlertDispatcher({
      cooldownMs: COOLDOWN_MS,
      sink: {
        send() {
          sinkAttempts += 1;
          throw new Error(`sink down ${SECRET_EMAIL}`);
        },
      },
    });
    const tracker = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 0;

    const first = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      { alertDispatcher, tracker },
    );
    assert.equal(first.status, 'partial_failure');
    assert.equal(first.batchesCommitted, 0);
    assert.ok(first.checkpoint);
    assert.equal(sinkAttempts, 1);

    // Delivery failure must not start the cooldown: the next identical
    // failure retries the alert instead of being suppressed.
    const second = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      { alertDispatcher, tracker },
    );
    assert.equal(second.status, 'partial_failure');
    assert.equal(second.checkpoint, first.checkpoint);
    assert.equal(sinkAttempts, 2);
  });

  it('a throwing dispatcher never masks a validation rejection', async () => {
    let dispatchAttempts = 0;
    const alertDispatcher: AlertDispatcher = {
      async dispatch() {
        dispatchAttempts += 1;
        throw new Error(`dispatcher down ${SECRET_EMAIL}`);
      },
    };
    const tracker = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
    const writer = new FakeWriter();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await assert.rejects(
        applyIndexIngestionPlanWithAlerting(
          levelDPlan(),
          writer,
          {},
          { alertDispatcher, tracker },
        ),
        (error: unknown) =>
          error instanceof IndexApplyError && error.code === 'INVALID_PLAN',
      );
    }
    assert.equal(writer.batches.length, 0);
    // Fail-open alerting: each rejection retries delivery (no cooldown
    // is started by a failed dispatch), fail-closed apply throughout.
    assert.equal(dispatchAttempts, 2);
  });

  it('identical failures dedupe within the cooldown and re-alert after it', async () => {
    const h = harness();
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 0;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await applyIndexIngestionPlanWithAlerting(
        upsertPlan(2),
        writer,
        { batchSize: 2 },
        h.alerting(),
      );
      assert.equal(result.status, 'partial_failure');
    }
    assert.equal(h.sink.records.length, 1);
    assert.equal(h.dispatchCalls(), 1);

    h.advance(COOLDOWN_MS + 1);
    const afterWindow = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      h.alerting(),
    );
    assert.equal(afterWindow.status, 'partial_failure');
    assert.equal(h.sink.records.length, 2);
  });

  it('a different failure reason is not suppressed by an earlier alert', async () => {
    const h = harness();
    const failingWriter = new FakeWriter();
    failingWriter.failOnBatchIndex = 0;
    await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      failingWriter,
      { batchSize: 2 },
      h.alerting(),
    );

    const ackWriter = new FakeWriter();
    ackWriter.ackOverride = { status: 'maybe' };
    await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      ackWriter,
      { batchSize: 2 },
      h.alerting(),
    );

    assert.equal(h.sink.records.length, 2);
    assert.deepEqual(
      h.sink.records.map(
        (r) => (r.context as { reason?: string })?.reason,
      ),
      ['writer_failed', 'writer_ack_invalid'],
    );
  });

  it('concurrent identical failures dispatch exactly one alert', async () => {
    let dispatchCalls = 0;
    let releaseSink: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseSink = resolve;
    });
    const alertDispatcher: AlertDispatcher = {
      async dispatch(input: AlertInput): Promise<AlertDispatchResult> {
        dispatchCalls += 1;
        await gate;
        return {
          status: 'recorded',
          suppressedCount: 0,
          record: {
            fingerprint: 'test',
            timestamp: new Date().toISOString(),
            signal: input.signal,
            severity: input.severity ?? 'critical',
            routes: ['ops', 'owner'],
            message: input.message,
            dedupeKey: input.dedupeKey ?? 'test',
            provider: 'off',
            externalSendingEnabled: false,
            suppressedSinceLast: 0,
          },
        };
      },
    };
    const tracker = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 0;

    const first = applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      { alertDispatcher, tracker },
    );
    // Wait until the first alert is in flight (reserved, sink blocked).
    for (let i = 0; i < 100 && dispatchCalls === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assert.equal(dispatchCalls, 1);

    const second = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      { alertDispatcher, tracker },
    );
    assert.equal(second.status, 'partial_failure');
    assert.equal(dispatchCalls, 1);

    releaseSink();
    const firstResult = await first;
    assert.equal(firstResult.status, 'partial_failure');
    assert.equal(dispatchCalls, 1);
  });

  it('provider OFF with no sink is a no-send and the result is unchanged', async () => {
    // Naming a provider in the environment can never enable sending.
    const realDispatcher = createAlertDispatcher({
      env: {
        CLPA_ALERT_PROVIDER: 'pagerduty',
        CLPA_ALERTING_PROVIDER: 'slack',
      },
      cooldownMs: COOLDOWN_MS,
    });
    const captured: AlertDispatchResult[] = [];
    const alertDispatcher: AlertDispatcher = {
      async dispatch(input: AlertInput): Promise<AlertDispatchResult> {
        const result = await realDispatcher.dispatch(input);
        captured.push(result);
        return result;
      },
    };
    const writer = new FakeWriter();
    writer.failOnBatchIndex = 0;
    const result = await applyIndexIngestionPlanWithAlerting(
      upsertPlan(2),
      writer,
      { batchSize: 2 },
      {
        alertDispatcher,
        tracker: createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS }),
      },
    );
    assert.equal(result.status, 'partial_failure');
    assert.equal(captured.length, 1);
    assert.equal(captured[0]?.status, 'no_send_provider_off');
    assert.equal(captured[0]?.record.provider, 'off');
    assert.equal(captured[0]?.record.externalSendingEnabled, false);
  });

  it('default dispatcher path (log silenced) is provider-OFF no-send', async () => {
    const previous = process.env.CLPA_ALERT_LOG;
    process.env.CLPA_ALERT_LOG = 'off';
    resetDefaultAlertDispatcherForTests();
    resetDefaultIndexApplyAlertTrackerForTests();
    try {
      const writer = new FakeWriter();
      writer.failOnBatchIndex = 0;
      const result = await applyIndexIngestionPlanWithAlerting(
        upsertPlan(2),
        writer,
        { batchSize: 2 },
      );
      assert.equal(result.status, 'partial_failure');
      assert.equal(result.failure?.reason, 'writer_failed');
    } finally {
      if (previous === undefined) delete process.env.CLPA_ALERT_LOG;
      else process.env.CLPA_ALERT_LOG = previous;
      resetDefaultAlertDispatcherForTests();
      resetDefaultIndexApplyAlertTrackerForTests();
    }
  });

  it('an unexpected non-validation throw is rethrown unalerted and unmasked', async () => {
    const h = harness();
    const boom = new Error(`getter exploded ${SECRET_EMAIL}`);
    const hostilePlan = {
      dryRun: true,
      get upserts(): never {
        throw boom;
      },
      tombstones: [],
      rejected: [],
      noops: [],
    } as unknown as IndexIngestionPlan;
    await assert.rejects(
      applyIndexIngestionPlanWithAlerting(
        hostilePlan,
        new FakeWriter(),
        {},
        h.alerting(),
      ),
      (error: unknown) => error === boom,
    );
    assert.equal(h.dispatchCalls(), 0);
    assert.equal(h.sink.records.length, 0);
  });
});

describe('index-apply alert builders', () => {
  function partialResult(
    reason: string,
    overrides: Partial<IndexApplyResult> = {},
  ): IndexApplyResult {
    return {
      status: 'partial_failure',
      dryRun: false,
      planFingerprint: 'f'.repeat(64),
      batchSize: 2,
      totalOperations: 4,
      totalBatches: 2,
      batchesCommitted: 1,
      upsertsApplied: 2,
      tombstonesApplied: 0,
      operationsSkippedIdempotent: 0,
      nextBatchIndex: 1,
      checkpoint: 'secret-checkpoint-token',
      failure: { batchIndex: 1, reason: reason as never },
      ...overrides,
    };
  }

  it('maps every partial-failure reason to critical and buckets unknown reasons', () => {
    for (const reason of ['writer_failed', 'writer_ack_invalid', 'ledger_failed']) {
      const alert = buildIndexApplyPartialFailureAlert(partialResult(reason));
      assert.ok(alert);
      assert.equal(alert.severity, 'critical');
      assert.equal((alert.context as { reason?: string }).reason, reason);
    }
    const unknown = buildIndexApplyPartialFailureAlert(
      partialResult(`evil ${SECRET_EMAIL}`),
    );
    assert.ok(unknown);
    assert.equal(unknown.severity, 'critical');
    assert.equal(
      (unknown.context as { reason?: string }).reason,
      'unclassified',
    );
    assertNoSecrets(JSON.stringify(unknown));
    assert.ok(!JSON.stringify(unknown).includes('secret-checkpoint-token'));
  });

  it('builds no alert for completed, dry-run or incomplete results', () => {
    for (const status of ['completed', 'dry_run', 'incomplete'] as const) {
      assert.equal(
        buildIndexApplyPartialFailureAlert(
          partialResult('writer_failed', { status, failure: undefined }),
        ),
        null,
      );
    }
  });

  it('maps every validation code to its severity', () => {
    const expected: Array<[IndexApplyError['code'], string]> = [
      ['INVALID_PLAN', 'critical'],
      ['PLAN_TOO_LARGE', 'warning'],
      ['INVALID_BATCH_SIZE', 'warning'],
      ['INVALID_MAX_BATCHES', 'warning'],
      ['INVALID_CHECKPOINT', 'warning'],
      ['CHECKPOINT_PLAN_MISMATCH', 'warning'],
      ['CHECKPOINT_BATCH_SIZE_MISMATCH', 'warning'],
    ];
    for (const [code, severity] of expected) {
      const alert = buildIndexApplyValidationAlert(
        new IndexApplyError(code, `message with ${SECRET_CHUNK}`),
        { upsertCount: 1, tombstoneCount: 2 },
      );
      assert.ok(alert, code);
      assert.equal(alert.severity, severity, code);
      assert.equal((alert.context as { reason?: string }).reason, code);
      assertNoSecrets(JSON.stringify(alert));
    }
    assert.equal(buildIndexApplyValidationAlert(new Error('nope')), null);
    assert.equal(buildIndexApplyValidationAlert(null), null);
    assert.equal(buildIndexApplyValidationAlert('INVALID_PLAN'), null);
  });

  it('sanitises the operation label and malformed counts', () => {
    const hostile = buildIndexApplyPartialFailureAlert(
      partialResult('writer_failed', {
        totalOperations: Number.NaN,
        batchesCommitted: -3,
        upsertsApplied: 2.9,
      }),
      { operation: `${SECRET_EMAIL} nightly` },
    );
    assert.ok(hostile);
    const context = hostile.context as Record<string, unknown>;
    assert.equal(context.operation, 'index-apply');
    assert.equal(context.totalOperations, 0);
    assert.equal(context.batchesCommitted, 0);
    assert.equal(context.upsertsApplied, 2);
    assertNoSecrets(JSON.stringify(hostile));

    const labelled = buildIndexApplyPartialFailureAlert(
      partialResult('writer_failed'),
      { operation: 'nightly-apply' },
    );
    assert.equal(
      (labelled?.context as { operation?: string })?.operation,
      'nightly-apply',
    );
    assert.equal(
      labelled?.dedupeKey,
      'index-apply:nightly-apply:partial_failure:writer_failed',
    );
  });
});

describe('createIndexApplyAlertTracker', () => {
  it('is bounded: oldest keys are evicted beyond the cap', () => {
    assert.ok(INDEX_APPLY_ALERT_COOLDOWN_MS > 0);
    assert.ok(INDEX_APPLY_ALERT_TRACKER_MAX_ENTRIES > 0);
    const tracker = createIndexApplyAlertTracker({
      cooldownMs: COOLDOWN_MS,
      maxEntries: 2,
    });
    const t0 = 1_000_000;
    assert.ok(tracker.begin('a', t0));
    assert.ok(tracker.begin('b', t0));
    assert.ok(tracker.begin('c', t0));
    assert.equal(tracker.size(), 2);
    // 'a' was evicted, so it may alert again; 'c' is still cooling down.
    assert.ok(tracker.begin('a', t0 + 1));
    assert.equal(tracker.begin('c', t0 + 1), null);
    assert.ok(tracker.size() <= 2);
  });

  it('suppresses within the window, allows after it, rollback re-opens', () => {
    const tracker = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
    const t0 = 2_000_000;
    const reservation = tracker.begin('k', t0);
    assert.ok(reservation);
    assert.equal(tracker.begin('k', t0 + COOLDOWN_MS - 1), null);
    assert.ok(tracker.begin('k', t0 + COOLDOWN_MS));

    const retry = createIndexApplyAlertTracker({ cooldownMs: COOLDOWN_MS });
    const first = retry.begin('k', t0);
    assert.ok(first);
    retry.rollback(first);
    assert.ok(retry.begin('k', t0 + 1));
    // Rolling back a stale reservation never clears a newer one.
    retry.rollback(first);
    assert.equal(retry.begin('k', t0 + 2), null);
  });
});

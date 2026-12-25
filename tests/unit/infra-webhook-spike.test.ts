import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  alertOnWebhookFailure,
  buildWebhookSignatureSpikeAlert,
  createAlertDispatcher,
  createInMemoryAlertSink,
  createWebhookSignatureSpikeTracker,
  resolveWebhookSignatureSpikeConfig,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import {
  PaymentDisabledError,
  SandboxProvider,
} from '../../lib/commercial/payment-provider';

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const T0 = new Date('2026-12-25T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

function harness(threshold = 3) {
  const sink = createInMemoryAlertSink();
  const dispatcher = createAlertDispatcher({ sink, cooldownMs: 300_000 });
  const tracker = createWebhookSignatureSpikeTracker({
    threshold,
    windowMs: 60_000,
  });
  return { sink, dispatcher, tracker };
}

const reject = (
  h: ReturnType<typeof harness>,
  ms: number
) =>
  alertOnWebhookFailure({ category: 'signature_rejected' }, h.dispatcher, {
    tracker: h.tracker,
    now: at(ms),
  });

describe('webhook signature-rejection spike (provider OFF, no-send)', () => {
  it('below threshold: existing per-occurrence warning, cooldown-deduped, no spike', async () => {
    const h = harness();
    const first = await reject(h, 0);
    assert.equal(first?.status, 'recorded');
    assert.equal(first?.record.severity, 'warning');
    assert.equal(first?.record.dedupeKey, 'webhook:signature_rejected');
    assert.deepEqual(first?.record.context, { category: 'signature_rejected' });

    const second = await reject(h, 1_000);
    assert.equal(second?.status, 'suppressed_cooldown');
    // Total pinned: 2 rejections -> exactly 1 record, still warning only.
    assert.equal(h.sink.records.length, 1);
    assert.equal(h.sink.records[0].severity, 'warning');
  });

  it('at threshold: critical spike REPLACES the warning for that occurrence (no double alert)', async () => {
    const h = harness();
    await reject(h, 0); // warning recorded
    await reject(h, 1_000); // warning suppressed by cooldown
    const third = await reject(h, 2_000); // threshold crossed
    assert.equal(third?.status, 'recorded');
    assert.equal(third?.record.signal, 'webhook_failure');
    assert.equal(third?.record.severity, 'critical');
    assert.deepEqual(third?.record.routes, ['ops', 'owner']);
    assert.equal(third?.record.provider, 'off');
    assert.equal(third?.record.externalSendingEnabled, false);
    assert.equal(
      third?.record.dedupeKey,
      'webhook:signature_rejected:spike'
    );
    assert.deepEqual(third?.record.context, {
      category: 'signature_rejected',
      failures: 3,
      windowMs: 60_000,
      threshold: 3,
    });
    // Total pinned: 3 rejections -> exactly 2 records (1 warning + 1
    // critical spike), never warning+spike for the same occurrence.
    assert.equal(h.sink.records.length, 2);
    assert.deepEqual(
      h.sink.records.map((r) => r.severity),
      ['warning', 'critical']
    );
  });

  it('after firing, tracker resets and dispatcher cooldown caps repeat records', async () => {
    const h = harness();
    for (let i = 0; i < 3; i += 1) await reject(h, i * 1_000);
    assert.equal(h.sink.records.length, 2);

    // Re-earn the threshold inside the cooldown: warning and spike both
    // suppressed, so a sustained flood adds no further records.
    const statuses: Array<string | undefined> = [];
    for (let i = 3; i < 6; i += 1) {
      statuses.push((await reject(h, i * 1_000))?.status);
    }
    assert.deepEqual(statuses, [
      'suppressed_cooldown',
      'suppressed_cooldown',
      'suppressed_cooldown',
    ]);
    // Total pinned: 6 rejections -> still exactly 2 records.
    assert.equal(h.sink.records.length, 2);
  });

  it('window expiry: stale rejections do not accumulate into a spike', async () => {
    const h = harness();
    await reject(h, 0);
    await reject(h, 1_000);
    // Third arrives after the 60s window: count restarts, warning only
    // (suppressed by the longer dispatcher cooldown), no critical.
    const late = await reject(h, 61_001);
    assert.equal(late?.record.severity, 'warning');
    assert.equal(late?.record.dedupeKey, 'webhook:signature_rejected');
    assert.equal(h.sink.records.length, 1);
    assert.ok(h.sink.records.every((r) => r.severity === 'warning'));
  });

  it('other categories never feed the signature spike tracker', async () => {
    const h = harness(2);
    await alertOnWebhookFailure(
      { category: 'duplicate_replay' },
      h.dispatcher,
      { tracker: h.tracker, now: at(0) }
    );
    await alertOnWebhookFailure(
      { category: 'quarantined_unknown_type' },
      h.dispatcher,
      { tracker: h.tracker, now: at(1_000) }
    );
    const first = await reject(h, 2_000);
    assert.equal(first?.record.severity, 'warning');
    assert.equal(
      h.sink.records.filter((r) => r.severity === 'critical').length,
      0
    );
    assert.equal(h.sink.records.length, 3);
  });

  it('spike record carries category/counts only — no payload, signature, secret or ids', async () => {
    const h = harness(1);
    const fired = await alertOnWebhookFailure(
      {
        category: 'signature_rejected',
        error: new Error(
          'bad sig sha256=deadbeef evt_secret_1 sub_secret_1 person@example.com'
        ),
      },
      h.dispatcher,
      { tracker: h.tracker, now: at(0) }
    );
    assert.equal(fired?.record.severity, 'critical');
    assert.equal(h.sink.records.length, 1);
    assert.doesNotMatch(
      JSON.stringify(h.sink.records[0]),
      /deadbeef|evt_secret_1|sub_secret_1|person@example\.com|bad sig/
    );
  });

  it('throwing dispatcher changes nothing: helper returns null, never throws', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down');
      },
    };
    const tracker = createWebhookSignatureSpikeTracker({
      threshold: 1,
      windowMs: 60_000,
    });
    assert.equal(
      await alertOnWebhookFailure(
        { category: 'signature_rejected' },
        throwing,
        { tracker, now: at(0) }
      ),
      null
    );
  });

  it('no local sink means fail-closed no-send even at spike threshold', async () => {
    const dispatcher = createAlertDispatcher({
      env: { CLPA_ALERT_PROVIDER: 'pagerduty' },
    });
    const tracker = createWebhookSignatureSpikeTracker({
      threshold: 1,
      windowMs: 60_000,
    });
    const result = await alertOnWebhookFailure(
      { category: 'signature_rejected' },
      dispatcher,
      { tracker, now: at(0) }
    );
    assert.equal(result?.status, 'no_send_provider_off');
    assert.equal(result?.record.severity, 'critical');
    assert.equal(result?.record.provider, 'off');
    assert.equal(result?.record.externalSendingEnabled, false);
  });

  it('tracker memory is bounded and invalid dates do not corrupt it', () => {
    const tracker = createWebhookSignatureSpikeTracker({
      threshold: 100_000,
      windowMs: 60_000,
    });
    let fired = null;
    for (let i = 0; i < 1_000; i += 1) {
      fired = tracker.recordRejection(at(i)) ?? fired;
    }
    assert.equal(fired?.severity, 'critical');
    assert.match(fired?.message ?? '', /1000/);

    const small = createWebhookSignatureSpikeTracker({
      threshold: 2,
      windowMs: 60_000,
    });
    assert.equal(small.recordRejection(new Date(Number.NaN)), null);
    assert.equal(
      small.recordRejection(new Date())?.dedupeKey,
      'webhook:signature_rejected:spike'
    );
  });

  it('builder refuses below-threshold/invalid input; config clamps and cannot disable', () => {
    assert.equal(
      buildWebhookSignatureSpikeAlert({
        failures: 2,
        windowMs: 60_000,
        threshold: 3,
      }),
      null
    );
    assert.equal(
      buildWebhookSignatureSpikeAlert({
        failures: Number.NaN,
        windowMs: 60_000,
        threshold: 3,
      }),
      null
    );
    assert.deepEqual(resolveWebhookSignatureSpikeConfig({}), {
      threshold: 10,
      windowMs: 60_000,
    });
    assert.deepEqual(
      resolveWebhookSignatureSpikeConfig({
        CLPA_WEBHOOK_SIG_SPIKE_THRESHOLD: '0',
        CLPA_WEBHOOK_SIG_SPIKE_WINDOW_MS: '-5',
      }),
      { threshold: 10, windowMs: 60_000 }
    );
    assert.deepEqual(
      resolveWebhookSignatureSpikeConfig({
        CLPA_WEBHOOK_SIG_SPIKE_THRESHOLD: '999999',
        CLPA_WEBHOOK_SIG_SPIKE_WINDOW_MS: '999999999',
      }),
      { threshold: 1_000, windowMs: 3_600_000 }
    );
  });
});

describe('SandboxProvider.verifyWebhook defence-in-depth alerting', () => {
  it('signature failure alerts once via the shared helper and still rejects identically', async () => {
    const h = harness();
    const provider = new SandboxProvider('test-secret', {
      alertDispatcher: h.dispatcher,
      signatureSpikeTracker: h.tracker,
    });
    await assert.rejects(
      () => provider.verifyWebhook('{"id":"evt_secret_1"}', 'sha256=deadbeef'),
      (error: unknown) =>
        error instanceof PaymentDisabledError &&
        error.message === 'Invalid webhook signature.'
    );
    // Exactly one record for the one failure — the route does not call
    // SandboxProvider.verifyWebhook, so no second alert exists to add.
    assert.equal(h.sink.records.length, 1);
    assert.equal(h.sink.records[0].dedupeKey, 'webhook:signature_rejected');
    assert.equal(h.sink.records[0].severity, 'warning');
    assert.doesNotMatch(
      JSON.stringify(h.sink.records[0]),
      /deadbeef|evt_secret_1|test-secret/
    );
  });

  it('repeated provider failures escalate through the same spike tracker', async () => {
    const h = harness(2);
    const provider = new SandboxProvider('test-secret', {
      alertDispatcher: h.dispatcher,
      signatureSpikeTracker: h.tracker,
    });
    await assert.rejects(() => provider.verifyWebhook('{}', null));
    await assert.rejects(() => provider.verifyWebhook('{}', null));
    // 2 failures -> warning + critical spike, total pinned at 2.
    assert.equal(h.sink.records.length, 2);
    assert.deepEqual(
      h.sink.records.map((r) => r.severity),
      ['warning', 'critical']
    );
  });

  it('throwing alert sink changes nothing: same rejection, no masking', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down');
      },
    };
    const provider = new SandboxProvider('test-secret', {
      alertDispatcher: throwing,
    });
    await assert.rejects(
      () => provider.verifyWebhook('{}', 'sha256=nope'),
      (error: unknown) =>
        error instanceof PaymentDisabledError &&
        error.message === 'Invalid webhook signature.'
    );
  });

  it('missing secret is a config rejection, not a signature alert', async () => {
    const h = harness();
    const provider = new SandboxProvider(undefined, {
      alertDispatcher: h.dispatcher,
      signatureSpikeTracker: h.tracker,
    });
    await assert.rejects(
      () => provider.verifyWebhook('{}', 'sha256=nope'),
      PaymentDisabledError
    );
    assert.equal(h.sink.records.length, 0);
  });

  it('single-alert boundary is structural: route never calls the provider verifier', () => {
    const route = read('app/api/billing/webhook/route.ts');
    assert.doesNotMatch(route, /SandboxProvider|selectPaymentProvider/);
    assert.match(route, /alertOnWebhookFailure\(\{ category: 'signature_rejected' \}\)/);
    const provider = read('lib/commercial/payment-provider.ts');
    // Provider alerts through the same single helper (which owns spike
    // counting), never a second direct dispatch.
    assert.match(provider, /alertOnWebhookFailure/);
    assert.doesNotMatch(provider, /dispatchOpsAlert|createAlertDispatcher/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  alertOnApiServerError,
  alertOnHealthDegradation,
  buildApiServerErrorAlert,
  createAlertDispatcher,
  createDefaultAlertDispatcher,
  createInMemoryAlertSink,
  createLogAlertSink,
  dispatchOpsAlert,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import { evaluateOpsHealth } from '../../lib/ops-health.server';
import { withApiObservability } from '../../lib/api-observability.server';
import type { ObservabilityLogger } from '../../lib/observability.server';

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const NOW = new Date('2026-12-25T12:00:00.000Z');

function captureLogger() {
  const events: Array<{ level: string; event: string; message: string; options?: unknown }> = [];
  const logger: ObservabilityLogger = {
    debug: (event, message, options) => events.push({ level: 'debug', event, message, options }),
    info: (event, message, options) => events.push({ level: 'info', event, message, options }),
    warn: (event, message, options) => events.push({ level: 'warn', event, message, options }),
    error: (event, message, options) => events.push({ level: 'error', event, message, options }),
  };
  return { events, logger };
}

describe('ops alerting wiring (provider OFF, local sink only)', () => {
  it('health degradation: healthy is silent, degraded is recorded provider-off', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const healthy = evaluateOpsHealth({ NODE_ENV: 'production' }, NOW);
    assert.equal(await alertOnHealthDegradation(healthy, dispatcher), null);
    assert.equal(sink.records.length, 0);

    const degraded = evaluateOpsHealth(
      { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: 'true' },
      NOW
    );
    assert.equal(degraded.servingReady, false);
    const result = await alertOnHealthDegradation(degraded, dispatcher);
    assert.equal(result?.status, 'recorded');
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'health_degradation');
    assert.equal(sink.records[0].severity, 'critical');
    assert.deepEqual(sink.records[0].routes, ['ops', 'owner']);
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
  });

  it('api server-error builder: only 5xx or thrown, coarse context only', () => {
    assert.equal(
      buildApiServerErrorAlert({ method: 'GET', pathname: '/api/search', status: 404 }),
      null
    );
    assert.equal(
      buildApiServerErrorAlert({ method: 'GET', pathname: '/api/search', status: 200 }),
      null
    );
    const five = buildApiServerErrorAlert({
      method: 'get',
      pathname: '/api/search',
      status: 503,
    });
    assert.equal(five?.signal, 'generic');
    assert.equal(five?.severity, 'warning');
    assert.deepEqual(five?.context, { method: 'GET', pathname: '/api/search', status: 503 });
    const thrown = buildApiServerErrorAlert({
      method: 'POST',
      pathname: '/api/ai/tutor',
      threw: true,
    });
    assert.equal(thrown?.severity, 'critical');
    assert.deepEqual(thrown?.context, { method: 'POST', pathname: '/api/ai/tutor', threw: true });
  });

  it('api wrapper alerts on 5xx (deduped), never on 2xx/4xx, no query/PII', async () => {
    const sink = createInMemoryAlertSink();
    const alertDispatcher = createAlertDispatcher({ sink });
    const { logger } = captureLogger();
    const req = () =>
      new Request('https://example.test/api/search?q=secret-case&email=person@example.com');
    for (const status of [200, 404]) {
      const res = await withApiObservability(req(), async () => new Response('x', { status }), {
        logger,
        alertDispatcher,
      });
      assert.equal(res.status, status);
    }
    assert.equal(sink.records.length, 0);

    const first = await withApiObservability(req(), async () => new Response('x', { status: 500 }), {
      logger,
      alertDispatcher,
    });
    assert.equal(first.status, 500);
    assert.ok(first.headers.get('x-request-id'));
    // Repeat inside the cooldown window is suppressed by the dispatcher.
    await withApiObservability(req(), async () => new Response('x', { status: 500 }), {
      logger,
      alertDispatcher,
    });
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].provider, 'off');
    assert.equal(sink.records[0].externalSendingEnabled, false);
    const serialized = JSON.stringify(sink.records[0]);
    assert.match(serialized, /\/api\/search/);
    assert.doesNotMatch(serialized, /secret-case|person@example\.com/);
  });

  it('api wrapper: /api/health 503 gets no generic alert (health route owns it)', async () => {
    const sink = createInMemoryAlertSink();
    const { logger } = captureLogger();
    const res = await withApiObservability(
      new Request('https://example.test/api/health'),
      async () => new Response('x', { status: 503 }),
      { logger, alertDispatcher: createAlertDispatcher({ sink }) }
    );
    assert.equal(res.status, 503);
    assert.equal(sink.records.length, 0);
  });

  it('api wrapper alerts critical on throw and rethrows the original error', async () => {
    const sink = createInMemoryAlertSink();
    const { logger } = captureLogger();
    const boom = new Error('boom');
    await assert.rejects(
      withApiObservability(
        new Request('https://example.test/api/ai/tutor', { method: 'POST' }),
        async () => {
          throw boom;
        },
        { logger, alertDispatcher: createAlertDispatcher({ sink }) }
      ),
      (err: unknown) => err === boom
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].severity, 'critical');
  });

  it('a throwing dispatcher never breaks responses or masks handler errors', async () => {
    const broken: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down');
      },
    };
    const { logger } = captureLogger();
    const res = await withApiObservability(
      new Request('https://example.test/api/search'),
      async () => new Response('x', { status: 500 }),
      { logger, alertDispatcher: broken }
    );
    assert.equal(res.status, 500);
    const boom = new Error('handler boom');
    await assert.rejects(
      withApiObservability(
        new Request('https://example.test/api/search'),
        async () => {
          throw boom;
        },
        { logger, alertDispatcher: broken }
      ),
      (err: unknown) => err === boom
    );
    assert.equal(
      await dispatchOpsAlert({ signal: 'generic', message: 'x' }, broken),
      null
    );
    assert.equal(
      await alertOnApiServerError(
        { method: 'GET', pathname: '/api/search', status: 500 },
        broken
      ),
      null
    );
  });

  it('default dispatcher: local log sink only, provider naming never sends externally', async () => {
    const dispatcher = createDefaultAlertDispatcher({
      NODE_ENV: 'test',
      CLPA_ALERT_PROVIDER: 'pagerduty',
      CLPA_ALERTING_ENABLED: 'true',
    });
    const result = await dispatcher.dispatch({
      signal: 'generic',
      severity: 'warning',
      message: 'wired default check',
      now: NOW,
    });
    assert.equal(result.status, 'recorded');
    assert.equal(result.record.provider, 'off');
    assert.equal(result.record.externalSendingEnabled, false);

    const silenced = createDefaultAlertDispatcher({ CLPA_ALERT_LOG: 'off' });
    const noSend = await silenced.dispatch({
      signal: 'generic',
      message: 'silenced check',
      now: NOW,
    });
    assert.equal(noSend.status, 'no_send_provider_off');
    assert.equal(noSend.record.externalSendingEnabled, false);
  });

  it('log sink emits one redacted ops.alert line at the severity level', async () => {
    const { events, logger } = captureLogger();
    const dispatcher = createAlertDispatcher({ sink: createLogAlertSink(logger) });
    await dispatcher.dispatch({
      signal: 'health_degradation',
      severity: 'critical',
      message: 'degraded for person@example.com',
      now: NOW,
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].level, 'error');
    assert.equal(events[0].event, 'ops.alert');
    assert.doesNotMatch(JSON.stringify(events[0]), /person@example\.com/);
    const options = events[0].options as { context: Record<string, unknown> };
    assert.equal(options.context.signal, 'health_degradation');
    assert.equal(options.context.provider, 'off');
    assert.equal(options.context.externalSendingEnabled, false);
  });

  it('wiring locks: call sites import the interface; no network in the wire', () => {
    assert.match(read('app/api/health/route.ts'), /alertOnHealthDegradation/);
    assert.match(read('app/api/health/route.ts'), /ops-alerting\.server/);
    assert.match(read('lib/api-observability.server.ts'), /ops-alerting\.server/);
    assert.match(read('lib/api-observability.server.ts'), /alertOnApiServerError/);
    for (const rel of [
      'lib/ops-alerting.server.ts',
      'lib/api-observability.server.ts',
      'app/api/health/route.ts',
    ]) {
      assert.doesNotMatch(read(rel), /fetch\(|https?:\/\//, rel);
    }
  });
});

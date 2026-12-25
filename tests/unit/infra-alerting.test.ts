import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthFailureSpikeAlert,
  buildHealthDegradationAlert,
  buildQuotaStoreFailureAlert,
  createAlertDispatcher,
  createAuthFailureSpikeTracker,
  createInMemoryAlertSink,
  resolveAlertingConfig,
  routeForSeverity,
} from '../../lib/ops-alerting.server';
import { evaluateOpsHealth } from '../../lib/ops-health.server';

const T0 = new Date('2026-12-25T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('alerting provider gate (OFF, fail-closed, no live provider)', () => {
  it('provider is off by default and naming/enabling one never enables sending', () => {
    assert.deepEqual(resolveAlertingConfig({}), {
      provider: 'off',
      externalSendingEnabled: false,
      requestedProviderBlocked: false,
    });
    for (const env of [
      { CLPA_ALERT_PROVIDER: 'pagerduty' },
      { CLPA_ALERTING_PROVIDER: 'slack', CLPA_ALERTING_ENABLED: 'true' },
      { CLPA_ALERT_PROVIDER: 'email', CLPA_ALERT_ENABLED: 'true' },
    ]) {
      const config = resolveAlertingConfig(env);
      assert.equal(config.provider, 'off');
      assert.equal(config.externalSendingEnabled, false);
      assert.equal(config.requestedProviderBlocked, true);
    }
    assert.equal(
      resolveAlertingConfig({ CLPA_ALERT_PROVIDER: 'off' }).requestedProviderBlocked,
      false
    );
  });

  it('default dispatcher sends nowhere (no sink, no network)', async () => {
    const dispatcher = createAlertDispatcher({
      env: { CLPA_ALERT_PROVIDER: 'pagerduty', CLPA_ALERTING_ENABLED: 'true' },
    });
    const result = await dispatcher.dispatch({
      signal: 'quota_store_failure',
      message: 'quota store unavailable',
      now: T0,
    });
    assert.equal(result.status, 'no_send_provider_off');
    assert.equal(result.record.externalSendingEnabled, false);
    assert.equal(result.record.provider, 'off');
  });
});

describe('severity routing', () => {
  it('routes info to log only, warning to ops, critical to ops and owner', () => {
    assert.deepEqual(routeForSeverity('info'), ['log_only']);
    assert.deepEqual(routeForSeverity('warning'), ['ops']);
    assert.deepEqual(routeForSeverity('critical'), ['ops', 'owner']);
  });

  it('applies default severity per signal and honours explicit severity', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const quota = await dispatcher.dispatch({
      signal: 'quota_store_failure',
      message: 'quota store down',
      now: T0,
    });
    assert.equal(quota.record.severity, 'critical');
    assert.deepEqual(quota.record.routes, ['ops', 'owner']);
    const health = await dispatcher.dispatch({
      signal: 'health_degradation',
      message: 'health degraded',
      now: T0,
    });
    assert.equal(health.record.severity, 'warning');
    assert.deepEqual(health.record.routes, ['ops']);
    const explicit = await dispatcher.dispatch({
      signal: 'generic',
      severity: 'info',
      message: 'note',
      now: T0,
    });
    assert.deepEqual(explicit.record.routes, ['log_only']);
    assert.equal(sink.records.length, 3);
  });
});

describe('redaction of PII and secrets in alert payloads', () => {
  it('redacts message, context and error before the sink sees them', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const result = await dispatcher.dispatch({
      signal: 'auth_failure_spike',
      message: 'spike for person@example.com Bearer abcdefghijklmnop',
      dedupeKey: 'auth person@example.com',
      context: {
        email: 'person@example.com',
        phone: '+91 98765 43210',
        uid: 'user-123',
        apiKey: 'sk-abcdefghijklmnop',
        failures: 42,
        route: '/api/auth?token=supersecretvalue',
      },
      error: new Error('login failed for person@example.com token=supersecretvalue'),
      now: T0,
    });
    assert.equal(result.status, 'recorded');
    const serialized = JSON.stringify(sink.records);
    for (const leaked of [
      'person@example.com',
      '98765',
      'user-123',
      'sk-abcdefghijklmnop',
      'supersecretvalue',
      'abcdefghijklmnop',
    ]) {
      assert.ok(!serialized.includes(leaked), `leaked: ${leaked}`);
    }
    assert.equal((sink.records[0].context as Record<string, unknown>).failures, 42);
  });
});

describe('dedupe and cooldown', () => {
  it('suppresses repeats inside the cooldown and records again after it', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink, cooldownMs: 60_000 });
    const input = {
      signal: 'quota_store_failure' as const,
      message: 'quota store down',
      dedupeKey: 'quota-primary',
    };
    assert.equal((await dispatcher.dispatch({ ...input, now: T0 })).status, 'recorded');
    const suppressed = await dispatcher.dispatch({ ...input, now: at(30_000) });
    assert.equal(suppressed.status, 'suppressed_cooldown');
    assert.equal(suppressed.suppressedCount, 1);
    assert.equal(sink.records.length, 1);
    const again = await dispatcher.dispatch({ ...input, now: at(60_000) });
    assert.equal(again.status, 'recorded');
    assert.equal(again.record.suppressedSinceLast, 1);
    assert.equal(sink.records.length, 2);
  });

  it('different dedupe keys do not suppress each other', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink, cooldownMs: 60_000 });
    await dispatcher.dispatch({
      signal: 'health_degradation',
      message: 'degraded',
      dedupeKey: 'a',
      now: T0,
    });
    const other = await dispatcher.dispatch({
      signal: 'health_degradation',
      message: 'degraded',
      dedupeKey: 'b',
      now: at(1_000),
    });
    assert.equal(other.status, 'recorded');
  });

  it('severity escalation bypasses the cooldown', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink, cooldownMs: 60_000 });
    await dispatcher.dispatch({
      signal: 'health_degradation',
      severity: 'warning',
      message: 'degraded',
      dedupeKey: 'health',
      now: T0,
    });
    const escalated = await dispatcher.dispatch({
      signal: 'health_degradation',
      severity: 'critical',
      message: 'degraded further',
      dedupeKey: 'health',
      now: at(1_000),
    });
    assert.equal(escalated.status, 'recorded');
    assert.equal(sink.records.length, 2);
  });

  it('rejects invalid signal/severity/message without sending', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    for (const bad of [
      { signal: 'nope', message: 'x' },
      { signal: 'generic', severity: 'page-me', message: 'x' },
      { signal: 'generic', message: '   ' },
    ]) {
      const result = await dispatcher.dispatch(bad as never);
      assert.equal(result.status, 'rejected_invalid');
    }
    assert.equal(sink.records.length, 0);
  });

  it('a throwing sink never throws to the caller and does not start cooldown', async () => {
    let calls = 0;
    const dispatcher = createAlertDispatcher({
      cooldownMs: 60_000,
      sink: {
        send() {
          calls += 1;
          throw new Error('sink down for person@example.com');
        },
      },
    });
    const input = {
      signal: 'quota_store_failure' as const,
      message: 'quota store down',
      now: T0,
    };
    const first = await dispatcher.dispatch(input);
    assert.equal(first.status, 'sink_failed');
    assert.ok(!JSON.stringify(first).includes('person@example.com'));
    const retry = await dispatcher.dispatch({ ...input, now: at(1_000) });
    assert.equal(retry.status, 'sink_failed');
    assert.equal(calls, 2);
  });
});

describe('signal builders', () => {
  it('quota-store failure builder is critical and carries only safe context', () => {
    const alert = buildQuotaStoreFailureAlert({
      operation: 'reserve',
      error: new Error('connect failed token=supersecretvalue'),
    });
    assert.equal(alert.signal, 'quota_store_failure');
    assert.equal(alert.severity, 'critical');
    assert.equal(alert.dedupeKey, 'quota-store:reserve');
    assert.ok(!JSON.stringify(alert.context ?? {}).includes('supersecretvalue'));
  });

  it('auth failure spike builder fires only at or above threshold', () => {
    assert.equal(
      buildAuthFailureSpikeAlert({ failures: 9, windowMs: 60_000, threshold: 10 }),
      null
    );
    const alert = buildAuthFailureSpikeAlert({
      failures: 25,
      windowMs: 60_000,
      threshold: 10,
    });
    assert.equal(alert?.signal, 'auth_failure_spike');
    assert.equal(alert?.severity, 'critical');
    assert.equal(
      buildAuthFailureSpikeAlert({ failures: Number.NaN, windowMs: 60_000, threshold: 10 }),
      null
    );
  });

  it('auth spike tracker counts within the window and resets after firing', () => {
    const tracker = createAuthFailureSpikeTracker({ threshold: 3, windowMs: 60_000 });
    assert.equal(tracker.recordFailure(T0), null);
    assert.equal(tracker.recordFailure(at(1_000)), null);
    const fired = tracker.recordFailure(at(2_000));
    assert.equal(fired?.signal, 'auth_failure_spike');
    // Counter reset after firing: one more failure alone does not re-fire.
    assert.equal(tracker.recordFailure(at(3_000)), null);
    // Failures outside the window expire.
    const slow = createAuthFailureSpikeTracker({ threshold: 2, windowMs: 1_000 });
    assert.equal(slow.recordFailure(T0), null);
    assert.equal(slow.recordFailure(at(5_000)), null);
  });

  it('health degradation builder is null when healthy and critical when not serving-ready', () => {
    const healthy = evaluateOpsHealth({ NODE_ENV: 'production' }, T0);
    assert.equal(buildHealthDegradationAlert(healthy), null);
    const degraded = evaluateOpsHealth(
      { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: 'true' },
      T0
    );
    const alert = buildHealthDegradationAlert(degraded);
    assert.equal(alert?.signal, 'health_degradation');
    assert.equal(alert?.severity, 'critical');
    assert.ok((alert?.message ?? '').length > 0);
    const serialized = JSON.stringify(alert);
    assert.ok(!serialized.includes('CLPA_EXTERNAL_AI_ENABLED'));
  });
});

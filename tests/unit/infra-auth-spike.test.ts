import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAlertDispatcher,
  createAuthFailureSpikeTracker,
  createInMemoryAlertSink,
  recordAuthFailure,
  resolveAuthFailureSpikeConfig,
  type AuthFailureCategory,
} from '../../lib/ops-alerting.server';
import {
  AiGuardError,
  requireSoleOwner,
  requireVerifiedAiCaller,
  type VerifiedAiCaller,
} from '../../lib/ai-route-guard.server';

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const T0 = new Date('2026-12-25T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('auth-failure spike counting hook (provider OFF, no-send)', () => {
  it('counts below threshold silently, fires once at threshold with category counts only', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink });
    const tracker = createAuthFailureSpikeTracker({ threshold: 3, windowMs: 60_000 });
    const opts = { tracker, dispatcher };

    assert.equal(await recordAuthFailure('missing_bearer', { ...opts, now: at(0) }), null);
    assert.equal(await recordAuthFailure('invalid_bearer', { ...opts, now: at(1_000) }), null);
    assert.equal(sink.records.length, 0);

    const fired = await recordAuthFailure('invalid_bearer', { ...opts, now: at(2_000) });
    assert.equal(fired?.status, 'recorded');
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'auth_failure_spike');
    assert.equal(record.severity, 'critical');
    assert.deepEqual(record.routes, ['ops', 'owner']);
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
    assert.deepEqual(record.context, {
      failures: 3,
      windowMs: 60_000,
      threshold: 3,
      categoryCounts: { missing_bearer: 1, invalid_bearer: 2 },
    });
    // No PII/secrets: only coarse counts, never identity material.
    const serialized = JSON.stringify(record);
    for (const forbidden of ['@', 'Bearer', 'uid', 'ip', 'token=']) {
      assert.ok(!serialized.includes(forbidden), `alert leaked ${forbidden}`);
    }
  });

  it('dispatcher cooldown suppresses a re-earned spike inside the window', async () => {
    const sink = createInMemoryAlertSink();
    const dispatcher = createAlertDispatcher({ sink, cooldownMs: 300_000 });
    const tracker = createAuthFailureSpikeTracker({ threshold: 2, windowMs: 60_000 });
    const opts = { tracker, dispatcher };

    await recordAuthFailure('invalid_bearer', { ...opts, now: at(0) });
    const first = await recordAuthFailure('invalid_bearer', { ...opts, now: at(1_000) });
    assert.equal(first?.status, 'recorded');

    await recordAuthFailure('invalid_bearer', { ...opts, now: at(2_000) });
    const second = await recordAuthFailure('invalid_bearer', { ...opts, now: at(3_000) });
    assert.equal(second?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);
  });

  it('no local sink means fail-closed no-send even if env names a provider', async () => {
    const tracker = createAuthFailureSpikeTracker({ threshold: 1, windowMs: 60_000 });
    const dispatcher = createAlertDispatcher({
      env: { CLPA_ALERT_PROVIDER: 'pagerduty' },
    });
    const result = await recordAuthFailure('revoked', {
      tracker,
      dispatcher,
      now: at(0),
    });
    assert.equal(result?.status, 'no_send_provider_off');
    assert.equal(result?.record.provider, 'off');
    assert.equal(result?.record.externalSendingEnabled, false);
  });

  it('unknown runtime category is bucketed as unclassified, never echoed raw', async () => {
    const sink = createInMemoryAlertSink();
    const tracker = createAuthFailureSpikeTracker({ threshold: 1, windowMs: 60_000 });
    await recordAuthFailure('person@example.com' as AuthFailureCategory, {
      tracker,
      dispatcher: createAlertDispatcher({ sink }),
      now: at(0),
    });
    assert.equal(sink.records.length, 1);
    assert.deepEqual(
      (sink.records[0].context as { categoryCounts: unknown }).categoryCounts,
      { unclassified: 1 }
    );
    assert.ok(!JSON.stringify(sink.records[0]).includes('person@example.com'));
  });

  it('tracker memory is bounded: oversized threshold is capped and invalid dates do not corrupt it', () => {
    const tracker = createAuthFailureSpikeTracker({ threshold: 100_000, windowMs: 60_000 });
    let fired = null;
    for (let i = 0; i < 1_000; i += 1) {
      fired = tracker.recordFailure(at(i), 'invalid_bearer') ?? fired;
    }
    assert.equal(fired?.signal, 'auth_failure_spike');
    assert.match(fired?.message ?? '', /1000 failures/);

    const small = createAuthFailureSpikeTracker({ threshold: 2, windowMs: 60_000 });
    assert.equal(small.recordFailure(new Date(Number.NaN), 'invalid_bearer'), null);
    assert.equal(small.recordFailure(new Date(), 'invalid_bearer')?.signal, 'auth_failure_spike');
  });

  it('spike config defaults and clamps env values; counting can never be disabled by env', () => {
    assert.deepEqual(resolveAuthFailureSpikeConfig({}), {
      threshold: 20,
      windowMs: 60_000,
    });
    assert.deepEqual(
      resolveAuthFailureSpikeConfig({
        CLPA_AUTH_SPIKE_THRESHOLD: '0',
        CLPA_AUTH_SPIKE_WINDOW_MS: '-5',
      }),
      { threshold: 20, windowMs: 60_000 }
    );
    assert.deepEqual(
      resolveAuthFailureSpikeConfig({
        CLPA_AUTH_SPIKE_THRESHOLD: '999999',
        CLPA_AUTH_SPIKE_WINDOW_MS: '999999999',
      }),
      { threshold: 1_000, windowMs: 3_600_000 }
    );
    assert.deepEqual(
      resolveAuthFailureSpikeConfig({
        CLPA_AUTH_SPIKE_THRESHOLD: '5',
        CLPA_AUTH_SPIKE_WINDOW_MS: '30000',
      }),
      { threshold: 5, windowMs: 30_000 }
    );
  });

  it('a throwing dispatcher never throws out of the counting hook', async () => {
    const tracker = createAuthFailureSpikeTracker({ threshold: 1, windowMs: 60_000 });
    const result = await recordAuthFailure('invalid_bearer', {
      tracker,
      dispatcher: {
        dispatch: async () => {
          throw new Error('boom person@example.com');
        },
      },
      now: at(0),
    });
    assert.equal(result, null);
  });
});

describe('auth verification boundary wiring', () => {
  it('missing bearer token counts missing_bearer and still throws the original 401', async () => {
    const categories: AuthFailureCategory[] = [];
    const req = new Request('http://localhost/api/ai/tutor', { method: 'POST' });
    await assert.rejects(
      requireVerifiedAiCaller(req, {
        recordAuthFailure: async (category) => {
          categories.push(category);
        },
      }),
      (error: unknown) => error instanceof AiGuardError && error.status === 401
    );
    assert.deepEqual(categories, ['missing_bearer']);
  });

  it('a throwing counting hook never masks the auth failure', async () => {
    const req = new Request('http://localhost/api/ai/tutor', { method: 'POST' });
    await assert.rejects(
      requireVerifiedAiCaller(req, {
        recordAuthFailure: async () => {
          throw new Error('alerting down');
        },
      }),
      (error: unknown) => error instanceof AiGuardError && error.status === 401
    );
  });

  it('malformed bearer token counts invalid_bearer and still throws 401', async () => {
    const categories: AuthFailureCategory[] = [];
    const req = new Request('http://localhost/api/ai/tutor', {
      method: 'POST',
      headers: { authorization: 'Bearer not-a-jwt' },
    });
    await assert.rejects(
      requireVerifiedAiCaller(req, {
        recordAuthFailure: async (category) => {
          categories.push(category);
        },
      }),
      (error: unknown) => error instanceof AiGuardError && error.status === 401
    );
    assert.deepEqual(categories, ['invalid_bearer']);
  });

  it('owner-identity rejection counts owner_identity_rejected and still throws 403', async () => {
    const categories: AuthFailureCategory[] = [];
    const nonOwner: VerifiedAiCaller = {
      uid: 'someone-else',
      email: 'someone@example.com',
      emailVerified: true,
      ip: '127.0.0.1',
    };
    const req = new Request('http://localhost/api/owner-plan', { method: 'GET' });
    await assert.rejects(
      requireSoleOwner(req, {
        verifyCaller: async () => nonOwner,
        recordAuthFailure: async (category) => {
          categories.push(category);
        },
      }),
      (error: unknown) => error instanceof AiGuardError && error.status === 403
    );
    assert.deepEqual(categories, ['owner_identity_rejected']);
  });

  it('call sites are wired in source and infra 503s are not counted as credential failures', () => {
    const guard = read('lib/ai-route-guard.server.ts');
    assert.match(guard, /from '@\/lib\/ops-alerting\.server'/);
    assert.match(guard, /recordAuthFailure/);
    assert.match(guard, /SessionRevokedError/);
    // The counting hook must not receive identity material.
    assert.doesNotMatch(guard, /countAuthFailure\([^)]*(\.(uid|email|ip)\b|match\[1\])/);
  });
});

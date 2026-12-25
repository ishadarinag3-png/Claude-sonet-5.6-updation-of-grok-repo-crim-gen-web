import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  alertOnQuotaStoreFailure,
  createAlertDispatcher,
  createInMemoryAlertSink,
  type AlertDispatcher,
} from '../../lib/ops-alerting.server';
import {
  FileSharedQuotaStore,
  SharedQuotaStoreUnavailableError,
  resolveSharedQuotaStore,
  type SharedQuotaStore,
} from '../../lib/commercial/shared-quota-store.server';
import {
  DurableStoreUnavailableError,
  InMemoryEntitlementQuotaStore,
  resolveEntitlementQuotaStore,
  type EntitlementQuotaStore,
} from '../../lib/commercial/durable-store.server';
import {
  reserveAiUsage,
  runWithAiUsageReservation,
} from '../../lib/commercial/ai-usage.server';
import { resolveEntitlement } from '../../lib/commercial/entitlements';
import { resolveEntitlementForCaller } from '../../lib/commercial/entitlements.server';
import {
  ApiRateLimitError,
  enforceApiRateLimit,
} from '../../lib/api-rate-limit.server';

const now = new Date('2026-12-25T10:00:00Z');
const caller = { uid: 'u-secret-1', email: 'person@example.com', emailVerified: true };

function snapshot(allowance = 10) {
  const s = resolveEntitlement(caller, {
    ownerEmail: 'owner@example.com',
    now,
    subscription: {
      uid: caller.uid,
      planId: 'advocate',
      planVersion: 1,
      status: 'active',
      currentPeriodStart: '2026-12-01T00:00:00Z',
      currentPeriodEnd: '2027-01-01T00:00:00Z',
    },
  });
  s.quotas.aiCreditsPerMonth = allowance;
  return s;
}

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('quota-store failure alerting (provider OFF, fail-closed)', () => {
  it('helper records critical provider-off alert, name/code only, cooldown-deduped', async () => {
    const { sink, alertDispatcher } = harness();
    const error = new DurableStoreUnavailableError(
      'connect failed for person@example.com uid=u-secret-1 token=supersecretvalue'
    );
    const first = await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-reserve', error },
      alertDispatcher
    );
    assert.equal(first?.status, 'recorded');
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'quota_store_failure');
    assert.equal(record.severity, 'critical');
    assert.deepEqual(record.routes, ['ops', 'owner']);
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
    assert.equal(record.dedupeKey, 'quota-store:ai-usage-reserve');
    assert.deepEqual(record.context, { operation: 'ai-usage-reserve' });
    const serialized = JSON.stringify(record);
    assert.doesNotMatch(serialized, /person@example\.com|u-secret-1|supersecretvalue/);
    assert.match(serialized, /DurableStoreUnavailableError/);
    assert.match(serialized, /DURABLE_STORE_UNAVAILABLE/);

    const repeat = await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-reserve', error },
      alertDispatcher
    );
    assert.equal(repeat?.status, 'suppressed_cooldown');
    assert.equal(sink.records.length, 1);

    const other = await alertOnQuotaStoreFailure(
      { operation: 'ai-usage-commit', error },
      alertDispatcher
    );
    assert.equal(other?.status, 'recorded');
    assert.equal(sink.records.length, 2);
  });

  it('helper never throws, even when the dispatcher throws', async () => {
    const throwing: AlertDispatcher = {
      dispatch: async () => {
        throw new Error('dispatcher down for person@example.com');
      },
    };
    assert.equal(
      await alertOnQuotaStoreFailure({ operation: 'x', error: new Error('boom') }, throwing),
      null
    );
    // Non-Error payloads are never forwarded raw.
    const { sink, alertDispatcher } = harness();
    await alertOnQuotaStoreFailure(
      { operation: 'y', error: 'raw secret string person@example.com' },
      alertDispatcher
    );
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com|raw secret/);
  });

  it('shared-quota resolver failure alerts once and still throws 503', async () => {
    const { sink, alertDispatcher } = harness();
    for (let i = 0; i < 2; i += 1) {
      assert.throws(
        () =>
          resolveSharedQuotaStore({
            env: { NODE_ENV: 'production' },
            alertDispatcher,
          }),
        (e: unknown) =>
          e instanceof SharedQuotaStoreUnavailableError && e.status === 503
      );
    }
    await tick();
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'quota-store:shared-quota-resolve');
  });

  it('entitlement-quota resolver failure alerts once and still throws 503', async () => {
    const { sink, alertDispatcher } = harness();
    for (let i = 0; i < 2; i += 1) {
      assert.throws(
        () =>
          resolveEntitlementQuotaStore({
            env: { NODE_ENV: 'production' },
            alertDispatcher,
          }),
        (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
      );
    }
    await tick();
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'quota-store:entitlement-quota-resolve');
  });

  it('ai-usage reserve store failure alerts, rethrows, and leaks no PII', async () => {
    const { sink, alertDispatcher } = harness();
    const failing: EntitlementQuotaStore = {
      kind: 'durable',
      durable: true,
      getSubscription: async () => null,
      reserveUsage: async () => {
        throw new DurableStoreUnavailableError(
          'backend down for person@example.com uid=u-secret-1'
        );
      },
      commitUsage: async () => {
        throw new Error('unused');
      },
      releaseUsage: async () => {
        throw new Error('unused');
      },
      summarizeUsage: async () => {
        throw new Error('unused');
      },
    };
    await assert.rejects(
      reserveAiUsage({
        caller,
        snapshot: snapshot(),
        feature: 'ai.tutor',
        store: failing,
        now,
        idempotencyKey: 'k-fail',
        alertDispatcher,
      }),
      (e: unknown) => e instanceof DurableStoreUnavailableError && e.status === 503
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'quota-store:ai-usage-reserve');
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com|u-secret-1/);
  });

  it('ai-usage business denials (insufficient credits) do not alert', async () => {
    const { sink, alertDispatcher } = harness();
    const store = new InMemoryEntitlementQuotaStore();
    await assert.rejects(
      reserveAiUsage({
        caller,
        snapshot: snapshot(0),
        feature: 'ai.tutor',
        store,
        now,
        idempotencyKey: 'k-poor',
        alertDispatcher,
      }),
      (e: unknown) => (e as { code?: string }).code === 'INSUFFICIENT_CREDITS'
    );
    assert.equal(sink.records.length, 0);
  });

  it('ai-usage commit failure alerts and propagates; release failure is alerted, not masked', async () => {
    const { sink, alertDispatcher } = harness();
    const inner = new InMemoryEntitlementQuotaStore();
    const flaky: EntitlementQuotaStore = {
      kind: 'durable',
      durable: true,
      getSubscription: (uid) => inner.getSubscription(uid),
      reserveUsage: (req) => inner.reserveUsage(req),
      commitUsage: async () => {
        throw new DurableStoreUnavailableError('commit backend down');
      },
      releaseUsage: async () => {
        throw new DurableStoreUnavailableError('release backend down');
      },
      summarizeUsage: (uid, period, allowance, at) =>
        inner.summarizeUsage(uid, period, allowance, at),
    };
    const usage = await reserveAiUsage({
      caller,
      snapshot: snapshot(),
      feature: 'ai.tutor',
      store: flaky,
      now,
      idempotencyKey: 'k-commit',
      alertDispatcher,
    });
    await assert.rejects(usage.commit(), DurableStoreUnavailableError);
    assert.deepEqual(
      sink.records.map((r) => r.dedupeKey),
      ['quota-store:ai-usage-commit']
    );

    // Provider failure + release failure: original error wins, release
    // failure still alerted at the store boundary instead of swallowed.
    await assert.rejects(
      runWithAiUsageReservation(
        {
          caller,
          snapshot: snapshot(),
          feature: 'ai.tutor',
          store: flaky,
          now,
          idempotencyKey: 'k-release',
          alertDispatcher,
        },
        async () => {
          throw new Error('provider down');
        }
      ),
      /provider down/
    );
    assert.deepEqual(
      sink.records.map((r) => r.dedupeKey),
      ['quota-store:ai-usage-commit', 'quota-store:ai-usage-release']
    );
  });

  it('file shared-quota store corrupt state alerts and fails closed; limit does not alert', async () => {
    const { sink, alertDispatcher } = harness();
    const dir = mkdtempSync(join(tmpdir(), 'clpa-quota-alert-'));
    const corrupt = join(dir, 'state.json');
    writeFileSync(corrupt, '{not json');
    const bad = new FileSharedQuotaStore(corrupt, { alertDispatcher });
    await assert.rejects(
      bad.acquire({
        routeKey: 'ai-tutor',
        uid: 'u-secret-1',
        maxRequestsPerWindow: 5,
        windowMs: 60_000,
        maxConcurrentPerUser: 1,
      }),
      (e: unknown) => e instanceof SharedQuotaStoreUnavailableError && e.status === 503
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'quota-store:shared-quota-acquire');
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /u-secret-1/);

    const good = new FileSharedQuotaStore(join(dir, 'ok.json'), { alertDispatcher });
    const req = {
      routeKey: 'ai-tutor',
      uid: 'u1',
      maxRequestsPerWindow: 1,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    const lease = await good.acquire(req);
    await assert.rejects(good.acquire(req), (e: unknown) => (e as { status?: number }).status === 429);
    await lease.release();
    assert.equal(sink.records.length, 1);
  });

  it('api rate-limit unknown store failure alerts once, converts to 503, leaks nothing', async () => {
    const { sink, alertDispatcher } = harness();
    const failing: SharedQuotaStore = {
      kind: 'durable',
      durable: true,
      acquire: async () => {
        throw new Error('redis down for person@example.com token=supersecretvalue');
      },
      release: async () => {},
    };
    const request = new Request('https://clpa.example/api/statutory-comparison', {
      method: 'POST',
    });
    await assert.rejects(
      enforceApiRateLimit(request, {
        store: failing,
        env: { NODE_ENV: 'test' },
        uid: 'verified-user-1',
        ip: '198.51.100.10',
        alertDispatcher,
      }),
      (e: unknown) =>
        e instanceof ApiRateLimitError &&
        e.status === 503 &&
        !/person@example\.com|supersecretvalue/.test(e.message)
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].dedupeKey, 'quota-store:shared-quota-acquire');
    assert.doesNotMatch(
      JSON.stringify(sink.records[0]),
      /person@example\.com|supersecretvalue|verified-user-1|198\.51\.100\.10/
    );
  });

  it('entitlement subscription lookup failure is alerted, not silently swallowed', async () => {
    const { sink, alertDispatcher } = harness();
    const failing: EntitlementQuotaStore = {
      kind: 'durable',
      durable: true,
      getSubscription: async () => {
        throw new DurableStoreUnavailableError('lookup down for person@example.com');
      },
      reserveUsage: async () => {
        throw new Error('unused');
      },
      commitUsage: async () => {
        throw new Error('unused');
      },
      releaseUsage: async () => {
        throw new Error('unused');
      },
      summarizeUsage: async () => {
        throw new Error('unused');
      },
    };
    const resolved = await resolveEntitlementForCaller(caller, {
      store: failing,
      env: { NODE_ENV: 'production' },
      now,
      alertDispatcher,
    });
    // Deny-by-default free snapshot is preserved; the failure is visible.
    assert.equal(resolved.isOwner, false);
    assert.equal(sink.records.length, 1);
    assert.equal(
      sink.records[0].dedupeKey,
      'quota-store:entitlement-subscription-lookup'
    );
    assert.doesNotMatch(JSON.stringify(sink.records[0]), /person@example\.com/);
  });
});

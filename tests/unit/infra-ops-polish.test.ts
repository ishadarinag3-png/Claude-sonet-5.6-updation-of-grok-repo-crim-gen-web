import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withApiObservability } from '../../lib/api-observability.server';
import {
  createAlertDispatcher,
  createInMemoryAlertSink,
} from '../../lib/ops-alerting.server';
import type { ObservabilityLogger } from '../../lib/observability.server';
import { assertExternalAiEnabled } from '../../lib/gemini';
import { guardErrorToResponse } from '../../lib/ai-route-guard.server';
import { reserveAiUsage } from '../../lib/commercial/ai-usage.server';
import { InMemoryEntitlementQuotaStore } from '../../lib/commercial/durable-store.server';
import { UsageLedgerError } from '../../lib/commercial/usage-ledger';

// Synthetic fixtures only. External AI and the alert provider stay OFF;
// every alert lands in an in-memory local sink.

const OFF_MESSAGE =
  'External AI is disabled pending explicit owner authorization.';

const quietLogger: ObservabilityLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function harness() {
  const sink = createInMemoryAlertSink();
  const alertDispatcher = createAlertDispatcher({ sink });
  return { sink, alertDispatcher };
}

async function runWrapped(
  pathname: string,
  response: () => Response
): Promise<{ res: Response; records: ReturnType<typeof harness>['sink']['records'] }> {
  const { sink, alertDispatcher } = harness();
  const res = await withApiObservability(
    new Request(`https://example.test${pathname}`, { method: 'POST' }),
    async () => response(),
    { logger: quietLogger, alertDispatcher }
  );
  return { res, records: sink.records };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('expected external-AI-OFF 503 generic-alert exemption', () => {
  it('exact OFF 503 on an AI route raises no generic alert, response unchanged', async () => {
    const { res, records } = await runWrapped('/api/ai/tutor', () =>
      jsonResponse({ error: OFF_MESSAGE }, 503)
    );
    assert.equal(records.length, 0);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: OFF_MESSAGE });
    assert.ok(res.headers.get('x-request-id'));
  });

  it('real OFF guard response (assertExternalAiEnabled) is exempt end-to-end', async () => {
    const prior = process.env.CLPA_EXTERNAL_AI_ENABLED;
    delete process.env.CLPA_EXTERNAL_AI_ENABLED;
    try {
      let guardResponse: Response | null = null;
      try {
        assertExternalAiEnabled();
      } catch (error) {
        guardResponse = guardErrorToResponse(error);
      }
      assert.ok(guardResponse);
      assert.equal(guardResponse.status, 503);
      const { res, records } = await runWrapped(
        '/api/ai/semantic-search',
        () => guardResponse as Response
      );
      assert.equal(records.length, 0);
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { error: OFF_MESSAGE });
    } finally {
      if (prior === undefined) delete process.env.CLPA_EXTERNAL_AI_ENABLED;
      else process.env.CLPA_EXTERNAL_AI_ENABLED = prior;
    }
  });

  it('non-OFF 503s on the same AI route still raise the generic warning', async () => {
    for (const body of [
      { error: 'Unable to verify authentication credentials right now. Please try again shortly.' },
      { error: 'Durable store unavailable.', code: 'DURABLE_STORE_UNAVAILABLE' },
      { error: OFF_MESSAGE, code: 'SOMETHING_ELSE' },
      { error: `${OFF_MESSAGE} ` },
    ]) {
      const { res, records } = await runWrapped('/api/ai/tutor', () =>
        jsonResponse(body, 503)
      );
      assert.equal(res.status, 503);
      assert.equal(records.length, 1, JSON.stringify(body));
      assert.equal(records[0].signal, 'generic');
      assert.equal(records[0].severity, 'warning');
      assert.deepEqual(await res.json(), body);
    }
  });

  it('OFF marker outside AI routes, at 500, or non-JSON still alerts', async () => {
    const cases: Array<[string, () => Response]> = [
      ['/api/search', () => jsonResponse({ error: OFF_MESSAGE }, 503)],
      ['/api/ai/tutor', () => jsonResponse({ error: OFF_MESSAGE }, 500)],
      ['/api/ai/tutor', () => new Response('service unavailable', { status: 503 })],
    ];
    for (const [pathname, make] of cases) {
      const { records } = await runWrapped(pathname, make);
      assert.equal(records.length, 1, pathname);
      assert.equal(records[0].signal, 'generic');
      assert.equal(records[0].severity, 'warning');
    }
  });
});

function fakeStore(commitError: unknown) {
  return {
    durable: true,
    reserveUsage: async () => ({ replayed: false }),
    commitUsage: async () => {
      throw commitError;
    },
    releaseUsage: async () => ({}),
  };
}

async function reserveWith(store: unknown, alertDispatcher: never) {
  return reserveAiUsage({
    caller: { uid: 'uid-secret-123', email: 'person@example.com' } as never,
    snapshot: { isOwner: false, quotas: { aiCreditsPerMonth: 100 } } as never,
    feature: 'ai.tutor',
    idempotencyKey: 'key-secret-1',
    store: store as never,
    alertDispatcher,
  });
}

describe('reserve commit-after-expiry alert reclassification', () => {
  it('expired-before-commit alerts as ai_reserve_expired warning, error unchanged, no leak', async () => {
    const { sink, alertDispatcher } = harness();
    const boom = new UsageLedgerError(
      'INVALID_TRANSITION',
      'Reservation ai.tutor:key-secret-1 expired before commit; credits were not charged.'
    );
    const handle = await reserveWith(fakeStore(boom), alertDispatcher as never);
    await assert.rejects(
      () => handle.commit(),
      (err: unknown) => err === boom
    );
    assert.equal(sink.records.length, 1);
    const record = sink.records[0];
    assert.equal(record.signal, 'ai_reserve_expired');
    assert.equal(record.severity, 'warning');
    assert.deepEqual(record.routes, ['ops']);
    assert.equal(record.provider, 'off');
    assert.equal(record.externalSendingEnabled, false);
    const context = record.context as Record<string, unknown>;
    assert.equal(context.operation, 'ai-usage-commit');
    assert.equal(context.reason, 'expired_before_commit');
    assert.equal(context.expiredCount, 1);
    const serialized = JSON.stringify(record);
    assert.ok(!serialized.includes('uid-secret-123'));
    assert.ok(!serialized.includes('key-secret-1'));
    assert.ok(!serialized.includes('person@example.com'));
  });

  it('already-reconciled expired reservation committing alerts the same way', async () => {
    const { sink, alertDispatcher } = harness();
    const boom = new UsageLedgerError(
      'INVALID_TRANSITION',
      'Reservation ai.tutor:key-secret-1 is expired and cannot become committed.'
    );
    const handle = await reserveWith(fakeStore(boom), alertDispatcher as never);
    await assert.rejects(() => handle.commit(), (err: unknown) => err === boom);
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'ai_reserve_expired');
    assert.equal(sink.records[0].severity, 'warning');
  });

  it('real in-memory ledger expiry end-to-end reclassifies', async () => {
    const { sink, alertDispatcher } = harness();
    const inner = new InMemoryEntitlementQuotaStore();
    const reservedAt = new Date('2026-12-25T10:00:00Z');
    const store = {
      durable: true,
      reserveUsage: (req: never) => inner.reserveUsage(req),
      // Commit 10 minutes after reserve: past the default 5m TTL.
      commitUsage: (uid: string, period: string, key: string) =>
        inner.commitUsage(uid, period, key, new Date(reservedAt.getTime() + 10 * 60_000)),
      releaseUsage: (uid: string, period: string, key: string, now?: Date) =>
        inner.releaseUsage(uid, period, key, now),
    };
    const handle = await reserveAiUsage({
      caller: { uid: 'uid-secret-123', email: 'person@example.com' } as never,
      snapshot: { isOwner: false, quotas: { aiCreditsPerMonth: 100 } } as never,
      feature: 'ai.tutor',
      idempotencyKey: 'key-secret-1',
      store: store as never,
      alertDispatcher,
      now: reservedAt,
    });
    await assert.rejects(
      () => handle.commit(),
      (err: unknown) =>
        err instanceof UsageLedgerError && err.code === 'INVALID_TRANSITION'
    );
    assert.equal(sink.records.length, 1);
    assert.equal(sink.records[0].signal, 'ai_reserve_expired');
    assert.ok(!JSON.stringify(sink.records[0]).includes('key-secret-1'));
  });

  it('other commit failures stay quota_store_failure critical', async () => {
    for (const boom of [
      new Error('store exploded for uid-secret-123'),
      new UsageLedgerError(
        'INVALID_TRANSITION',
        'Reservation ai.tutor:key-secret-1 is released and cannot become committed.'
      ),
      new UsageLedgerError('UNKNOWN_RESERVATION', 'Unknown reservation ai.tutor:key-secret-1.'),
    ]) {
      const { sink, alertDispatcher } = harness();
      const handle = await reserveWith(fakeStore(boom), alertDispatcher as never);
      await assert.rejects(() => handle.commit(), (err: unknown) => err === boom);
      assert.equal(sink.records.length, 1);
      assert.equal(sink.records[0].signal, 'quota_store_failure');
      assert.equal(sink.records[0].severity, 'critical');
      assert.ok(!JSON.stringify(sink.records[0]).includes('uid-secret-123'));
    }
  });
});

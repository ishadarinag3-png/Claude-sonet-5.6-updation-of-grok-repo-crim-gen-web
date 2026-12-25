import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryEntitlementQuotaStore } from '@/lib/commercial/durable-store.server';
import { reserveAiUsage, runWithAiUsageReservation } from '@/lib/commercial/ai-usage.server';
import { resolveEntitlement } from '@/lib/commercial/entitlements';
import { AiGuardError, runAiWorkWithTimeout } from '@/lib/ai-route-guard.server';

const now = new Date('2026-12-25T10:00:00Z');
function snapshot(allowance = 10) {
  const s = resolveEntitlement(
    { uid: 'u1', email: 'a@example.com', emailVerified: true },
    { ownerEmail: 'owner@example.com', now, subscription: {
      uid: 'u1', planId: 'advocate', planVersion: 1, status: 'active',
      currentPeriodStart: '2026-12-01T00:00:00Z', currentPeriodEnd: '2027-01-01T00:00:00Z',
    } }
  );
  s.quotas.aiCreditsPerMonth = allowance;
  return s;
}
const caller = { uid: 'u1', email: 'a@example.com', emailVerified: true };

describe('AI usage reserve/commit/release', () => {
  it('reserve success then commit charges once', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    const out = await runWithAiUsageReservation(
      { caller, snapshot: snapshot(), feature: 'ai.tutor', store, now, idempotencyKey: 'k1' },
      async () => 'ok'
    );
    assert.equal(out, 'ok');
    const sum = await store.summarizeUsage('u1', '2026-12', 10, now);
    assert.deepEqual([sum.committed, sum.reserved, sum.available], [1, 0, 9]);
  });

  it('provider failure releases credits', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    await assert.rejects(runWithAiUsageReservation(
      { caller, snapshot: snapshot(), feature: 'ai.diagram', store, now, idempotencyKey: 'k2' },
      async () => { throw new Error('provider down'); }
    ), /provider down/);
    const sum = await store.summarizeUsage('u1', '2026-12', 10, now);
    assert.deepEqual([sum.committed, sum.reserved, sum.available], [0, 0, 10]);
  });

  it('timeout/abort releases, does not commit', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    const usage = await reserveAiUsage({ caller, snapshot: snapshot(), feature: 'ai.tutor', store, now, idempotencyKey: 'k3' });
    await assert.rejects(runAiWorkWithTimeout(
      { timeoutMs: 5, label: 'test', usage },
      (signal) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))))
    ), AiGuardError);
    const sum = await store.summarizeUsage('u1', '2026-12', 10, now);
    assert.deepEqual([sum.committed, sum.reserved, sum.available], [0, 0, 10]);
  });

  it('idempotent replay never re-runs provider or double-charges', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    let runs = 0;
    const opts = { caller, snapshot: snapshot(), feature: 'ai.tutor' as const, store, now, idempotencyKey: 'k4' };
    await runWithAiUsageReservation(opts, async () => { runs++; return 1; });
    await assert.rejects(runWithAiUsageReservation(opts, async () => { runs++; return 2; }), (e: unknown) => (e as {status?:number}).status === 409);
    assert.equal(runs, 1);
    assert.equal((await store.summarizeUsage('u1', '2026-12', 10, now)).committed, 1);
  });

  it('insufficient credits fail closed before provider work', async () => {
    const store = new InMemoryEntitlementQuotaStore();
    let ran = false;
    await assert.rejects(runWithAiUsageReservation(
      { caller, snapshot: snapshot(2), feature: 'ai.diagram', store, now, idempotencyKey: 'k5' },
      async () => { ran = true; }
    ), (e: unknown) => (e as { code?: string }).code === 'INSUFFICIENT_CREDITS');
    assert.equal(ran, false);
  });

  it('production without durable store fails closed 503 before work', async () => {
    let ran = false;
    await assert.rejects(runWithAiUsageReservation(
      { caller, snapshot: snapshot(), feature: 'ai.tutor', now, env: { NODE_ENV: 'production' } },
      async () => { ran = true; }
    ), (e: unknown) => (e as { status?: number }).status === 503);
    assert.equal(ran, false);
  });
});

import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_DAILY_REQUEST_CAP,
  AiGuardError,
  acquireAiQuotaLease,
  resetAiQuotaStoresForTests,
} from '../../lib/ai-route-guard.server';

const DAY_MS = 86_400_000;
const caller = { uid: 'u1', ip: 'unknown' };
const config = (routeKey: string, exemptFromDailyCap = false) => ({
  routeKey,
  maxRequestsPerWindow: 1000,
  windowMs: 60_000,
  maxConcurrentPerUser: 1,
  exemptFromDailyCap,
});
const use = (route: string, now: number, uid = 'u1', exempt = false) =>
  acquireAiQuotaLease({ ...caller, uid }, config(route, exempt), now).release();

describe('daily AI request cap', () => {
  beforeEach(resetAiQuotaStoresForTests);

  it('is shared by all tools, per user, and resets after 24 hours', () => {
    for (let i = 0; i < AI_DAILY_REQUEST_CAP; i++) use(i % 2 ? 'ai:a' : 'ai:b', i);
    assert.throws(
      () => use('ai:c', 1000),
      (err: unknown) => err instanceof AiGuardError && err.status === 429 && /daily/i.test(err.message)
    );
    use('ai:c', 1000, 'u2');
    use('ai:poll', 1000, 'u1', true);
    use('ai:c', DAY_MS + 1000);
  });
});

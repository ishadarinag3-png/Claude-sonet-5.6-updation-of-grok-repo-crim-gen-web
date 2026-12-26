import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FEATURE_KEYS, creditCostForFeature, isFeatureKey } from '@/lib/commercial/features';
import {
  SEED_PLANS,
  cheapestPlanForFeature,
  getSeedPlan,
  resolveCommercialMode,
  validatePlanConfig,
} from '@/lib/commercial/plans';
import {
  EntitlementError,
  hasFeature,
  requireEntitlement,
  resolveEntitlement,
  type SubscriptionRecord,
} from '@/lib/commercial/entitlements';
import {
  UsageLedgerError,
  commitCredits,
  createUsageAccount,
  releaseCredits,
  reserveCredits,
  summarizeUsage,
} from '@/lib/commercial/usage-ledger';
import { DEFAULT_COMMERCIAL_TIERS } from '@/lib/chamber-workspace';
import { guardErrorToResponse, requireAiEntitlement } from '@/lib/ai-route-guard.server';

const OWNER = 'babbushergill73@gmail.com';
// Realistic Firebase-shaped UID: strict owner-identity validation
// (UID_RE {6,128}) rightly rejects short fixture UIDs such as 'o'.
const OWNER_UID = 'xK9mQ2vLp8Rt4Zw7Nc3Hd6Fs1Bj5';
const NOW = new Date('2026-12-24T00:00:00.000Z');
const user = { uid: 'user-1', email: 'student@example.com', emailVerified: true };

function sub(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    uid: 'user-1',
    planId: 'advocate',
    planVersion: 1,
    status: 'active',
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Commercial foundation — feature catalogue & seed plans', () => {
  it('catalogue keys are unique and validated', () => {
    assert.equal(new Set(FEATURE_KEYS).size, FEATURE_KEYS.length);
    assert.ok(isFeatureKey('ai.tutor'));
    assert.ok(!isFeatureKey('ai.everything'));
    assert.ok(!isFeatureKey(42));
    assert.equal(creditCostForFeature('ai.deep_research'), 10);
    assert.equal(creditCostForFeature('drafting.studio'), 0);
  });

  it('seed plans validate and mirror demo tier ids/quotas/prices', () => {
    for (const plan of SEED_PLANS) assert.deepEqual(validatePlanConfig(plan), []);
    assert.deepEqual(
      SEED_PLANS.map((p) => p.id),
      DEFAULT_COMMERCIAL_TIERS.map((t) => t.id)
    );
    for (const tier of DEFAULT_COMMERCIAL_TIERS) {
      const plan = getSeedPlan(tier.id)!;
      assert.equal(plan.prices[0].amountPaise, tier.monthlyPriceInr * 100);
      assert.equal(plan.quotas.aiCreditsPerMonth, tier.mockAiCreditsPerMonth);
      assert.equal(plan.quotas.draftingTemplates, tier.draftingTemplatesQuota);
      assert.equal(plan.quotas.researchFolders, tier.researchFolderLimit);
      assert.equal(plan.seatsIncluded, tier.chamberSeatsIncluded);
    }
  });

  it('cheapest granting plan is found for paywall messaging', () => {
    assert.equal(cheapestPlanForFeature('ai.tutor'), 'student');
    assert.equal(cheapestPlanForFeature('ai.deep_research'), 'chamber');
    assert.equal(cheapestPlanForFeature('institution.admin'), 'institutional');
    assert.equal(cheapestPlanForFeature('courses.preview'), 'free');
  });

  it('commercial mode defaults to preview with payments and external AI off', () => {
    assert.deepEqual(resolveCommercialMode({}), {
      mode: 'preview',
      paymentsEnabled: false,
      externalAiEnabled: false,
    });
    assert.equal(resolveCommercialMode({ CLPA_COMMERCIAL_MODE: 'bogus' }).mode, 'preview');
    // Live mode alone, or with only one approval flag, never enables payments.
    assert.equal(resolveCommercialMode({ CLPA_COMMERCIAL_MODE: 'live' }).paymentsEnabled, false);
    assert.equal(
      resolveCommercialMode({ CLPA_COMMERCIAL_MODE: 'live', CLPA_PAYMENTS_ENABLED: 'true' })
        .paymentsEnabled,
      false
    );
    assert.equal(
      resolveCommercialMode({
        CLPA_COMMERCIAL_MODE: 'sandbox',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      }).paymentsEnabled,
      false
    );
  });
});

describe('Commercial foundation — entitlement resolution', () => {
  it('missing subscription resolves to free tier with no AI features', () => {
    const snap = resolveEntitlement(user, { ownerEmail: OWNER, now: NOW });
    assert.equal(snap.planId, 'free');
    assert.equal(snap.source, 'free-default');
    assert.ok(hasFeature(snap, 'judgment.search.basic'));
    assert.ok(!hasFeature(snap, 'ai.tutor'));
    assert.equal(snap.quotas.aiCreditsPerMonth, 0);
  });

  it('verified sole owner bypasses with all features and unlimited quotas', () => {
    const snap = resolveEntitlement(
      { uid: OWNER_UID, email: 'BabbuShergill73@gmail.com', emailVerified: true },
      { ownerEmail: OWNER, now: NOW }
    );
    assert.equal(snap.source, 'owner');
    assert.deepEqual([...snap.features].sort(), [...FEATURE_KEYS].sort());
    assert.equal(snap.quotas.aiCreditsPerMonth, null);
    // Unverified owner email does not bypass.
    const unverified = resolveEntitlement(
      { uid: OWNER_UID, email: OWNER, emailVerified: false },
      { ownerEmail: OWNER, now: NOW }
    );
    assert.equal(unverified.planId, 'free');
  });

  it('active/trialing/cancelled-in-period subscriptions grant plan features', () => {
    for (const status of ['active', 'trialing', 'cancelled'] as const) {
      const snap = resolveEntitlement(user, {
        ownerEmail: OWNER,
        subscription: sub({ status }),
        now: NOW,
      });
      assert.equal(snap.planId, 'advocate', status);
      assert.ok(hasFeature(snap, 'ai.analyze_doc'), status);
      assert.ok(!hasFeature(snap, 'ai.deep_research'), status);
    }
  });

  it('expired period, expired/paused status, wrong uid, unknown plan fall back to free', () => {
    const cases = [
      sub({ currentPeriodEnd: '2026-12-01T00:00:00.000Z' }),
      sub({ status: 'expired' }),
      sub({ status: 'paused' }),
      sub({ uid: 'someone-else' }),
      sub({ planId: 'nope' as SubscriptionRecord['planId'] }),
    ];
    for (const subscription of cases) {
      const snap = resolveEntitlement(user, { ownerEmail: OWNER, subscription, now: NOW });
      assert.equal(snap.planId, 'free');
      assert.equal(snap.source, 'free-fallback');
    }
  });

  it('past_due keeps access only inside the grace window', () => {
    const inGrace = resolveEntitlement(user, {
      ownerEmail: OWNER,
      subscription: sub({ status: 'past_due', graceEndsAt: '2026-12-27T00:00:00.000Z' }),
      now: NOW,
    });
    assert.equal(inGrace.planId, 'advocate');
    const outOfGrace = resolveEntitlement(user, {
      ownerEmail: OWNER,
      subscription: sub({ status: 'past_due', graceEndsAt: '2026-12-20T00:00:00.000Z' }),
      now: NOW,
    });
    assert.equal(outOfGrace.planId, 'free');
  });

  it('requireEntitlement throws structured 403 with upgrade plan', () => {
    const free = resolveEntitlement(user, { ownerEmail: OWNER, now: NOW });
    assert.throws(
      () => requireEntitlement(free, 'ai.tutor'),
      (err: unknown) =>
        err instanceof EntitlementError &&
        err.status === 403 &&
        err.code === 'ENTITLEMENT_REQUIRED' &&
        err.upgradePlanId === 'student'
    );
    const advocate = resolveEntitlement(user, {
      ownerEmail: OWNER,
      subscription: sub(),
      now: NOW,
    });
    assert.equal(requireEntitlement(advocate, 'ai.analyze_doc').planId, 'advocate');
    assert.throws(
      () => requireEntitlement(advocate, 'ai.analyze_doc', 10_000),
      (err: unknown) => err instanceof EntitlementError && err.code === 'INSUFFICIENT_CREDITS'
    );
  });

  it('AI guard denies free caller and allows owner, without enabling anything', async () => {
    await assert.rejects(
      () => requireAiEntitlement({ ...user, ip: '127.0.0.1' }, 'ai.tutor'),
      (err: unknown) => err instanceof EntitlementError && err.code === 'ENTITLEMENT_REQUIRED'
    );
    const ownerSnap = await requireAiEntitlement(
      { uid: OWNER_UID, email: OWNER, emailVerified: true, ip: '127.0.0.1' },
      'ai.deep_research'
    );
    assert.equal(ownerSnap.source, 'owner');

    const response = guardErrorToResponse(
      new EntitlementError('ENTITLEMENT_REQUIRED', 'ai.tutor', 'nope', 'student')
    );
    assert.equal(response?.status, 403);
    const body = (await response!.json()) as Record<string, unknown>;
    assert.equal(body.code, 'ENTITLEMENT_REQUIRED');
    assert.equal(body.upgradePlanId, 'student');
  });
});

describe('Commercial foundation — usage credit ledger', () => {
  it('reserve/commit/release accounting is exact', () => {
    let account = createUsageAccount('user-1', '2026-12', 50);
    const r1 = reserveCredits(account, {
      idempotencyKey: 'req-1',
      feature: 'ai.tutor',
      cost: 1,
      now: NOW,
    });
    account = r1.account;
    assert.deepEqual(summarizeUsage(account, NOW), {
      allowance: 50,
      committed: 0,
      reserved: 1,
      available: 49,
    });
    account = commitCredits(account, 'req-1', NOW);
    assert.equal(summarizeUsage(account, NOW).committed, 1);
    assert.equal(summarizeUsage(account, NOW).available, 49);

    const r2 = reserveCredits(account, {
      idempotencyKey: 'req-2',
      feature: 'ai.analyze_doc',
      cost: 5,
      now: NOW,
    });
    account = releaseCredits(r2.account, 'req-2', NOW);
    assert.equal(summarizeUsage(account, NOW).available, 49);
  });

  it('idempotent replay never double-charges; conflicting reuse is rejected', () => {
    const account = createUsageAccount('user-1', '2026-12', 10);
    const first = reserveCredits(account, {
      idempotencyKey: 'k',
      feature: 'ai.tutor',
      cost: 1,
      now: NOW,
    });
    const replay = reserveCredits(first.account, {
      idempotencyKey: 'k',
      feature: 'ai.tutor',
      cost: 1,
      now: NOW,
    });
    assert.equal(replay.replayed, true);
    assert.equal(summarizeUsage(replay.account, NOW).reserved, 1);
    assert.throws(
      () =>
        reserveCredits(first.account, {
          idempotencyKey: 'k',
          feature: 'ai.tutor',
          cost: 2,
          now: NOW,
        }),
      (err: unknown) => err instanceof UsageLedgerError && err.code === 'IDEMPOTENCY_CONFLICT'
    );
    // Double commit / double release are idempotent; commit-after-release is not.
    const committed = commitCredits(first.account, 'k', NOW);
    assert.equal(summarizeUsage(commitCredits(committed, 'k', NOW), NOW).committed, 1);
    assert.throws(
      () => releaseCredits(committed, 'k', NOW),
      (err: unknown) => err instanceof UsageLedgerError && err.code === 'INVALID_TRANSITION'
    );
  });

  it('insufficient credits, expiry reconciliation, and unlimited owner allowance', () => {
    const account = createUsageAccount('user-1', '2026-12', 3);
    assert.throws(
      () =>
        reserveCredits(account, {
          idempotencyKey: 'big',
          feature: 'ai.analyze_doc',
          cost: 5,
          now: NOW,
        }),
      (err: unknown) => err instanceof UsageLedgerError && err.code === 'INSUFFICIENT_CREDITS'
    );

    const held = reserveCredits(account, {
      idempotencyKey: 'hold',
      feature: 'ai.diagram',
      cost: 3,
      ttlMs: 60_000,
      now: NOW,
    }).account;
    const later = new Date(NOW.getTime() + 61_000);
    // Expired hold frees credits for a new reservation.
    const after = reserveCredits(held, {
      idempotencyKey: 'next',
      feature: 'ai.diagram',
      cost: 3,
      now: later,
    });
    assert.equal(after.account.reservations['hold'].status, 'expired');
    assert.throws(
      () => commitCredits(held, 'hold', later),
      (err: unknown) => err instanceof UsageLedgerError && err.code === 'INVALID_TRANSITION'
    );

    const ownerAccount = createUsageAccount('owner', '2026-12', null);
    const big = reserveCredits(ownerAccount, {
      idempotencyKey: 'o1',
      feature: 'ai.deep_research',
      cost: 10_000,
      now: NOW,
    });
    assert.equal(summarizeUsage(big.account, NOW).available, null);
  });
});

describe('Commercial foundation — Firestore rules invariants', () => {
  const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

  it('commercial collections are server-written and never delegated-admin accessible', () => {
    for (const collection of ['subscriptions', 'entitlements', 'usageLedger', 'usageCounters']) {
      const start = rules.indexOf(`match /${collection}/`);
      assert.ok(start > 0, collection);
      const block = rules.slice(start, start + 400);
      assert.ok(block.includes('allow create, update, delete: if false;'), collection);
      assert.ok(!block.includes('isAdmin()'), collection);
    }
    const plansStart = rules.indexOf('match /plans/');
    const plansBlock = rules.slice(plansStart, plansStart + 1200);
    assert.ok(plansBlock.includes("existing().status == 'published'"));
    assert.ok(plansBlock.includes('isBootstrappedOwner()'));
    assert.ok(!plansBlock.includes('isAdmin()'));
    // Preview hard locks stay in the plan validator.
    assert.ok(rules.includes("data.mode == 'preview'"));
    assert.ok(rules.includes('data.paymentProcessingEnabled == false'));
    assert.ok(rules.includes('data.paidAiEnabled == false'));
  });
});

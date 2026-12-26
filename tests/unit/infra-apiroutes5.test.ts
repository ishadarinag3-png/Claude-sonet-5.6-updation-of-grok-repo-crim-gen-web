import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { mock } from 'bun:test';
// Test isolation pattern as in infra-apiroutes3/4 + infra-billingroutes2:
// capture real implementations via '?real', mocks delegate after this file.
const actualGuard = (await import(
  '../../lib/ai-route-guard.server.ts?real' as string
)) as typeof import('../../lib/ai-route-guard.server');
const actualAlerts = (await import(
  '../../lib/ops-alerting.server.ts?real' as string
)) as typeof import('../../lib/ops-alerting.server');
const actualProvider = (await import(
  '../../lib/commercial/payment-provider.ts?real' as string
)) as typeof import('../../lib/commercial/payment-provider');

// Route-layer residual audit (apiroutes5), all 43 app/api/**/route.ts:
//   advanced-legal-tutor, advocate-diary, bilingual-audio-parity,
//   chamber-workspace, court-workflows, drafting-studio,
//   fir-evidence-analysis, legal-digests, practice-hub, practice-tutor,
//   statutory-comparison, phase11..phase19 (9) — public/educational or
//     feature-gated evaluators hardened in apiroutes3/4; GET language /
//     facet defaults are intentional educational fallbacks (no echo, no
//     privilege), POST flags strict. Verified clean, no change.
//   ai/analyze-doc, ai/deep-research, ai/diagram-layers,
//   ai/semantic-search, ai/tutor — owner/verified-gated, malformed 400,
//     provider errors mapped generically, external AI OFF. Clean.
//   billing/checkout, billing/webhook — hard-disabled outside sandbox
//     (verified below); residuals: unknown internal errors were rethrown
//     (framework 500, non-constant shape) and webhook safeAlert recursed
//     into itself so duplicate/quarantine/capacity alerts never fired.
//   courtroom-simulator — residual: zod issues unbounded (array element
//     issues), unknown keys stripped instead of refused.
//   daily-judgments/intake — owner-only, issues already capped. Clean.
//   health, me/entitlements, owner-plan, release-readiness,
//   legal-verification, verification-audit, precedent-intelligence,
//   punjab-legal-updates, punjab-practice-bulletin — gated/bounded,
//     generic errors. Clean (owner-plan has no explicit method guard;
//     Next.js dispatch returns 405 for unexported methods, as for the
//     other routes without an in-handler guard — defence-in-depth only).
//   judgment-search, judgment-search/grouped, search — GET params
//     allowlisted/bounded; residual: POST zod issues echoed unbounded
//     unknown-key names / element issues (judgment-search, search lib).
//   practice/evaluate, practice/upload — bounded, upload hard-refused.
// Payments/external AI stay OFF; Gate 0 open, Level A 0.

let ownerPass = false;
let providerThrows = false;
const alertCategories: string[] = [];
let mocksActive = true;
after(() => {
  mocksActive = false;
  ownerPass = false;
  providerThrows = false;
  mock.restore();
});

// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { ownerPass = false; providerThrows = false; });

mock.module('@/lib/ai-route-guard.server', () => ({
  ...actualGuard,
  requireSoleOwner: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireSoleOwner as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Owner verification required.', 401);
    return { uid: 'owner-uid', email: 'babbushergill73@gmail.com', emailVerified: true };
  },
  requireVerifiedAiCaller: async (...args: unknown[]) => {
    if (!mocksActive)
      return (actualGuard.requireVerifiedAiCaller as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Sign in required.', 401);
    return { uid: 'owner-uid', email: 'babbushergill73@gmail.com', emailVerified: true, ip: '203.0.113.9' };
  },
}));

mock.module('@/lib/ops-alerting.server', () => ({
  ...actualAlerts,
  alertOnWebhookFailure: async (...args: unknown[]) => {
    if (!mocksActive)
      return (actualAlerts.alertOnWebhookFailure as (...a: unknown[]) => unknown)(...args);
    alertCategories.push(String((args[0] as { category?: unknown })?.category));
  },
}));

mock.module('@/lib/commercial/payment-provider', () => ({
  ...actualProvider,
  selectPaymentProvider: (...args: unknown[]) => {
    if (mocksActive && providerThrows) {
      return {
        createCheckout: async () => {
          throw new Error('provider internals secret-marker');
        },
      };
    }
    return (actualProvider.selectPaymentProvider as (...a: unknown[]) => unknown)(...args);
  },
}));

const judgment = await import('../../app/api/judgment-search/route');
const grouped = await import('../../app/api/judgment-search/grouped/route');
const courtroom = await import('../../app/api/courtroom-simulator/route');
const search = await import('../../app/api/search/route');
const checkout = await import('../../app/api/billing/checkout/route');
const webhook = await import('../../app/api/billing/webhook/route');

const priorTrust = process.env.CLPA_TRUST_PROXY_HEADERS;
process.env.CLPA_TRUST_PROXY_HEADERS = 'true';
after(() => {
  if (priorTrust === undefined) delete process.env.CLPA_TRUST_PROXY_HEADERS;
  else process.env.CLPA_TRUST_PROXY_HEADERS = priorTrust;
});

let ipCounter = 0;
function req(url: string, body?: unknown, method = 'POST', headers: Record<string, string> = {}): NextRequest {
  ipCounter += 1;
  return new NextRequest(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': `198.51.102.${(ipCounter % 250) + 1}`,
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function json(res: Response): Promise<{ status: number; body: any; text: string }> {
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* asserted via text */
  }
  return { status: res.status, body, text };
}

function manyUnknownKeys(count: number): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (let i = 0; i < count; i += 1) body[`smuggled-${i}-${'k'.repeat(60)}`] = true;
  return body;
}

describe('zod issue echo is bounded (judgment-search / courtroom / search)', () => {
  it('judgment-search POST: many long unknown keys -> 400, capped issues, no unbounded echo', async () => {
    const r = await json(
      await judgment.POST(req('http://x/api/judgment-search', manyUnknownKeys(300)))
    );
    assert.equal(r.status, 400);
    assert.ok(Array.isArray(r.body.issues) && r.body.issues.length <= 5, `issues ${r.body.issues?.length}`);
    assert.ok(r.text.length < 2000, `bounded echo ${r.text.length}`);
  });

  it('courtroom POST: thousands of invalid selections -> 400 bounded; smuggled flag refused', async () => {
    const many = await json(
      await courtroom.POST(
        req('http://x/api/courtroom-simulator', {
          action: 'evaluate_debrief',
          scenarioId: 'sc1',
          selections: Array.from({ length: 2000 }, () => ({ stepId: 42, choiceId: 42 })),
        })
      )
    );
    assert.equal(many.status, 400);
    assert.ok(many.body.issues.length <= 5, `issues ${many.body.issues?.length}`);
    assert.ok(many.text.length < 2000, `bounded echo ${many.text.length}`);

    const smuggled = await json(
      await courtroom.POST(
        req('http://x/api/courtroom-simulator', {
          action: 'evaluate_step',
          scenarioId: 'sc1',
          stepId: 's1',
          choiceId: 'c1',
          filingReady: true,
        })
      )
    );
    assert.equal(smuggled.status, 400, 'unknown keys refused, not stripped');
  });

  it('search POST: many long unknown keys -> 400 bounded; GET dup/unknown param generic', async () => {
    const r = await json(await search.POST(req('http://x/api/search', manyUnknownKeys(150))));
    assert.equal(r.status, 400);
    assert.ok(r.body.issues.length <= 5, `issues ${r.body.issues?.length}`);
    assert.ok(r.text.length < 2000, `bounded echo ${r.text.length}`);

    const dup = await json(
      await search.GET(req('http://x/api/search?q=a&q=b', undefined, 'GET'))
    );
    assert.equal(dup.status, 400);
    assert.ok(!dup.text.includes('"a"'));
  });

  it('grouped GET: invalid court/level/date refused without raw echo (clean regression)', async () => {
    for (const qs of ['court=bogus-marker', 'level=D', 'dateFrom=2026-99-99', 'limit=0x10']) {
      const r = await json(
        await grouped.GET(req(`http://x/api/judgment-search/grouped?${qs}`, undefined, 'GET'))
      );
      assert.equal(r.status, 422, qs);
      assert.ok(!r.text.includes('bogus-marker'), qs);
    }
  });
});

describe('billing residuals (payments remain hard-disabled)', () => {
  const priorMode = process.env.CLPA_COMMERCIAL_MODE;
  const priorSecret = process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
  after(() => {
    if (priorMode === undefined) delete process.env.CLPA_COMMERCIAL_MODE;
    else process.env.CLPA_COMMERCIAL_MODE = priorMode;
    if (priorSecret === undefined) delete process.env.CLPA_SANDBOX_WEBHOOK_SECRET;
    else process.env.CLPA_SANDBOX_WEBHOOK_SECRET = priorSecret;
  });

  it('checkout outside sandbox: 503 PAYMENTS_DISABLED (verified, not enabled)', async () => {
    delete process.env.CLPA_COMMERCIAL_MODE;
    const r = await json(
      await checkout.POST(req('http://x/api/billing/checkout', { planId: 'advocate' }))
    );
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'PAYMENTS_DISABLED');
  });

  it('checkout sandbox provider internal error: generic 500 JSON, no internals leak', async () => {
    process.env.CLPA_COMMERCIAL_MODE = 'sandbox';
    ownerPass = true;
    providerThrows = true;
    try {
      const r = await json(
        await checkout.POST(
          req('http://x/api/billing/checkout', { planId: 'advocate' }, 'POST', {
            Authorization: 'Bearer test-token',
          })
        )
      );
      assert.equal(r.status, 500, r.text.slice(0, 200));
      assert.equal(r.body.code, 'CHECKOUT_UNAVAILABLE');
      assert.ok(!r.text.includes('secret-marker'));
      assert.equal(r.body.entitlementGranted, undefined);
    } finally {
      providerThrows = false;
      ownerPass = false;
    }
  });

  it('webhook duplicate replay actually fires the ops alert (safeAlert not recursive)', async () => {
    process.env.CLPA_COMMERCIAL_MODE = 'sandbox';
    const secret = 'apiroutes5-test-secret';
    process.env.CLPA_SANDBOX_WEBHOOK_SECRET = secret;
    const event = {
      id: `evt-apiroutes5-${Date.now()}`,
      type: 'checkout.completed',
      subscriptionId: `sub-apiroutes5-${Date.now()}`,
      uid: 'user-uid-x',
      planId: 'advocate',
      amountPaise: 29900,
      currency: 'INR',
      createdAt: '2026-12-26T00:00:00.000Z',
    };
    const raw = JSON.stringify(event);
    const sig = createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
    const send = () =>
      webhook.POST(
        req('http://x/api/billing/webhook', raw, 'POST', { 'x-clpa-signature': sig })
      );
    const first = await json(await send());
    assert.equal(first.status, 200, first.text.slice(0, 200));
    assert.equal(first.body.outcome, 'applied');
    assert.equal(first.body.entitlementGranted, false);
    const before = alertCategories.length;
    const replay = await json(await send());
    assert.equal(replay.status, 200);
    assert.equal(replay.body.outcome, 'duplicate');
    assert.equal(replay.body.entitlementGranted, false);
    assert.ok(
      alertCategories.slice(before).includes('duplicate_replay'),
      `alerts fired: ${JSON.stringify(alertCategories.slice(before))}`
    );
  });
});

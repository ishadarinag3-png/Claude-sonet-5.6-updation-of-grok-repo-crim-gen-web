import { describe, it, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { mock } from 'bun:test';
// Test isolation: a static import of a module this file mock.module()s
// binds to whichever mock an earlier file registered (and re-registering
// it in after() poisons later files), so the real implementation is
// captured through a '?real' specifier Bun treats as a distinct module.
// After this file the mocks delegate to that real implementation and
// mock.restore() clears the registrations for downstream suites.
const actualGuard = (await import(
  '../../lib/ai-route-guard.server.ts?real' as string
)) as typeof import('../../lib/ai-route-guard.server');
const actualAlerts = (await import(
  '../../lib/ops-alerting.server.ts?real' as string
)) as typeof import('../../lib/ops-alerting.server');
const actualGate = (await import(
  '../../lib/professional-gate.server.ts?real' as string
)) as typeof import('../../lib/professional-gate.server');

// Billing/health/search route hardening (slice AT): live payments stay OFF
// (checkout never creates a live session, webhook never grants from an
// unverified/malformed/replayed payload), health/readiness never leak
// secrets or report ready while Gate 0 is open / Level A is 0, and search
// never claims verified/official. Auth is mocked at the guard seams
// (ownerGate / requireSoleOwner / requireVerifiedAiCaller) and the two
// route-level ops alerts are controllable; everything else is real.

const OWNER_EMAIL = 'babbushergill73@gmail.com';
let ownerPass = false;
let callerKind: 'owner' | 'user' | 'anon' = 'anon';
let callerUid = 'user-uid-0';
let uidCounter = 0;
let alertsThrow = false;
// Bun mock.module registrations leak into later test files in the same
// process: after this file, every mock delegates to the real
// implementation so downstream suites see production behaviour.
let mocksActive = true;
after(() => {
  mocksActive = false;
  alertsThrow = false;
  setCaller('anon');
  mock.restore();
});

function setCaller(kind: 'owner' | 'user' | 'anon') {
  callerKind = kind;
  ownerPass = kind === 'owner';
  uidCounter += 1;
  callerUid = kind === 'owner' ? `owner-uid-${uidCounter}` : `user-uid-${uidCounter}`;
}

// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { alertsThrow = false; setCaller('anon'); });

mock.module('@/lib/professional-gate.server', () => ({
  // Denial deliberately lacks Cache-Control: the route must still serve
  // the sensitive readiness surface as no-store.
  ownerGate: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGate.ownerGate as (...a: unknown[]) => unknown)(...args);
    return ownerPass
      ? null
      : new Response(JSON.stringify({ error: 'Owner verification required.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
  },
  featureGate: async (...args: unknown[]) =>
    mocksActive
      ? null
      : (actualGate.featureGate as (...a: unknown[]) => unknown)(...args),
}));

mock.module('@/lib/ai-route-guard.server', () => ({
  ...actualGuard,
  requireSoleOwner: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireSoleOwner as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Owner verification required.', 401);
    return { uid: callerUid, email: OWNER_EMAIL, emailVerified: true };
  },
  requireVerifiedAiCaller: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireVerifiedAiCaller as (...a: unknown[]) => unknown)(...args);
    if (callerKind === 'anon') throw new actualGuard.AiGuardError('Sign in required.', 401);
    return {
      uid: callerUid,
      email: callerKind === 'owner' ? OWNER_EMAIL : 'user@example.com',
      emailVerified: true,
      ip: '203.0.113.9',
    };
  },
}));

const realAlertOnWebhookFailure = actualAlerts.alertOnWebhookFailure;
const realAlertOnHealthDegradation = actualAlerts.alertOnHealthDegradation;
mock.module('@/lib/ops-alerting.server', () => ({
  ...actualAlerts,
  alertOnWebhookFailure: async (...args: unknown[]) => {
    if (alertsThrow) throw new Error('alert sink down secret-marker');
    return (realAlertOnWebhookFailure as (...a: unknown[]) => unknown)(...args);
  },
  alertOnHealthDegradation: async (...args: unknown[]) => {
    if (alertsThrow) throw new Error('alert sink down secret-marker');
    return (realAlertOnHealthDegradation as (...a: unknown[]) => unknown)(...args);
  },
}));

const checkout = await import('../../app/api/billing/checkout/route');
const webhook = await import('../../app/api/billing/webhook/route');
const entitlements = await import('../../app/api/me/entitlements/route');
const health = await import('../../app/api/health/route');
const release = await import('../../app/api/release-readiness/route');
const search = await import('../../app/api/search/route');
const judgment = await import('../../app/api/judgment-search/route');
const grouped = await import('../../app/api/judgment-search/grouped/route');

// Trusted-proxy identity so each request gets its own rate-limit bucket.
const priorTrust = process.env.CLPA_TRUST_PROXY_HEADERS;
process.env.CLPA_TRUST_PROXY_HEADERS = 'true';
after(() => {
  if (priorTrust === undefined) delete process.env.CLPA_TRUST_PROXY_HEADERS;
  else process.env.CLPA_TRUST_PROXY_HEADERS = priorTrust;
});

const ENV_KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_SEARCH',
  'CLPA_SANDBOX_WEBHOOK_SECRET',
] as const;
type EnvValues = Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;

async function withEnv<T>(values: EnvValues, run: () => Promise<T> | T): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const prior = new Map(ENV_KEYS.map((key) => [key, env[key]]));
  try {
    for (const key of ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    return await run();
  } finally {
    for (const key of ENV_KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.${Math.floor(ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

function req(
  url: string,
  opts: { method?: string; body?: unknown; rawBody?: string; auth?: boolean; headers?: Record<string, string> } = {}
): Request {
  const headers: Record<string, string> = {
    'x-forwarded-for': nextIp(),
    ...(opts.headers ?? {}),
  };
  if (opts.auth) headers.Authorization = 'Bearer test-token';
  const body =
    opts.rawBody !== undefined
      ? opts.rawBody
      : opts.body === undefined
        ? undefined
        : JSON.stringify(opts.body);
  if (body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  return new Request(url, { method: opts.method ?? (body === undefined ? 'GET' : 'POST'), headers, body });
}

function nextReq(url: string, opts: Parameters<typeof req>[1] = {}): NextRequest {
  const r = req(url, opts);
  return new NextRequest(r.url, { method: r.method, headers: r.headers, body: r.body, duplex: 'half' } as never);
}

async function json(res: Response): Promise<{ status: number; body: any; text: string; cache: string }> {
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* asserted via text */
  }
  return { status: res.status, body, text, cache: res.headers.get('cache-control') ?? '' };
}

function assertNoStore(r: { cache: string }, label: string) {
  assert.match(r.cache, /no-store/, `${label} must be no-store, got "${r.cache}"`);
}

const SANDBOX: EnvValues = { CLPA_COMMERCIAL_MODE: 'sandbox' };
const WEBHOOK_SECRET = 'sandbox-test-secret-at';
let eventCounter = 0;

function signedWebhook(payload: unknown, secret = WEBHOOK_SECRET, signature?: string): Request {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const sig =
    signature ?? createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
  return req('http://x/api/billing/webhook', {
    method: 'POST',
    rawBody: raw,
    headers: { 'x-clpa-signature': sig },
  });
}

function webhookEvent(over: Record<string, unknown> = {}): Record<string, unknown> {
  eventCounter += 1;
  return {
    id: `evt-at-${eventCounter}`,
    type: 'checkout.completed',
    subscriptionId: `sub-at-${eventCounter}`,
    uid: 'user-uid-x',
    planId: 'advocate',
    amountPaise: 29900,
    currency: 'INR',
    createdAt: '2026-12-26T00:00:00.000Z',
    ...over,
  };
}

describe('checkout route (live payments OFF)', () => {
  it('preview/off/live triple-flag: 503 PAYMENTS_DISABLED, no session, no-store, no flag echo', async () => {
    setCaller('user');
    for (const env of [
      {},
      { CLPA_COMMERCIAL_MODE: 'preview' },
      { CLPA_COMMERCIAL_MODE: 'off' },
      {
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      { CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: 'yes-secret-marker' },
    ] as EnvValues[]) {
      const r = await json(
        await withEnv(env, () =>
          checkout.POST(req('http://x/api/billing/checkout', { body: { planId: 'advocate' }, auth: true }))
        )
      );
      assert.equal(r.status, 503, JSON.stringify(env));
      assert.equal(r.body.code, 'PAYMENTS_DISABLED');
      assert.equal(r.body.id, undefined);
      assert.ok(!r.text.includes('secret-marker'));
      assertNoStore(r, 'checkout disabled');
    }
  });

  it('sandbox anonymous: 401 before body parsing (malformed/wrong-type/oversized all 401)', async () => {
    setCaller('anon');
    await withEnv(SANDBOX, async () => {
      for (const request of [
        req('http://x/api/billing/checkout', { rawBody: '{not json' }),
        req('http://x/api/billing/checkout', {
          rawBody: 'planId=advocate',
          headers: { 'Content-Type': 'text/plain' },
        }),
        req('http://x/api/billing/checkout', { body: { planId: 'advocate' } }),
      ]) {
        const r = await json(await checkout.POST(request));
        assert.equal(r.status, 401);
        assert.equal(r.body.code, 'UNAUTHORIZED');
        assertNoStore(r, 'checkout anon');
      }
    });
  });

  it('sandbox valid: fake session bound to caller, seed amount, smuggled fields ignored', async () => {
    setCaller('user');
    const uid = callerUid;
    const r = await json(
      await withEnv(SANDBOX, () =>
        checkout.POST(
          req('http://x/api/billing/checkout', {
            auth: true,
            body: {
              planId: 'advocate',
              uid,
              amountPaise: 1,
              entitlementGranted: true,
              sandbox: false,
              mode: 'live',
              paymentsEnabled: true,
              provider: 'razorpay',
            },
          })
        )
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.sandbox, true);
    assert.equal(r.body.mode, 'sandbox');
    assert.equal(r.body.provider, 'sandbox');
    assert.equal(r.body.entitlementGranted, false);
    assert.equal(r.body.uid, uid);
    assert.equal(r.body.amountPaise, 29900);
    assert.match(r.body.id, /^sandbox_/);
    assertNoStore(r, 'checkout sandbox');
  });

  it('sandbox uid mismatch / truthy uid / bad planId fail closed without echo', async () => {
    await withEnv(SANDBOX, async () => {
      for (const body of [
        { planId: 'advocate', uid: 'victim-uid-marker' },
        { planId: 'advocate', uid: 123 },
        { planId: 'advocate', uid: null },
        { planId: 'advocate', uid: true },
        { planId: '' },
        { planId: 42 },
        { planId: ['advocate'] },
        { planId: 'x'.repeat(65) },
        {},
      ]) {
        setCaller('user');
        const r = await json(
          await checkout.POST(req('http://x/api/billing/checkout', { body, auth: true }))
        );
        assert.equal(r.status, 400, JSON.stringify(body));
        assert.equal(r.body.code, 'INVALID_REQUEST');
        assert.ok(!r.text.includes('victim-uid-marker'));
        assertNoStore(r, 'checkout invalid');
      }
      // Unknown / free / whitespace plan: provider refuses, never a session.
      for (const planId of ['pro', 'free', ' advocate', 'ADVOCATE']) {
        setCaller('user');
        const r = await json(
          await checkout.POST(
            req('http://x/api/billing/checkout', { body: { planId }, auth: true })
          )
        );
        assert.equal(r.status, 503, planId);
        assert.equal(r.body.id, undefined);
        assertNoStore(r, 'checkout unknown plan');
      }
    });
  });

  it('sandbox malformed body for signed-in caller: 400/415/413 generic, no raw echo', async () => {
    await withEnv(SANDBOX, async () => {
      setCaller('user');
      const bad = await json(
        await checkout.POST(
          req('http://x/api/billing/checkout', { rawBody: '{"planId":"secret-marker"', auth: true })
        )
      );
      assert.equal(bad.status, 400);
      assert.ok(!bad.text.includes('secret-marker'));
      setCaller('user');
      const wrongType = await json(
        await checkout.POST(
          req('http://x/api/billing/checkout', {
            rawBody: '{}',
            auth: true,
            headers: { 'Content-Type': 'text/plain' },
          })
        )
      );
      assert.equal(wrongType.status, 415);
      setCaller('user');
      const big = await json(
        await checkout.POST(
          req('http://x/api/billing/checkout', {
            body: { planId: 'advocate', pad: 'x'.repeat(20 * 1024) },
            auth: true,
          })
        )
      );
      assert.equal(big.status, 413);
      for (const r of [bad, wrongType, big]) assertNoStore(r, 'checkout malformed');
    });
  });

  it('method guard: GET/DELETE on POST handler is 405 no-store, no session', async () => {
    setCaller('user');
    await withEnv(SANDBOX, async () => {
      for (const method of ['GET', 'DELETE', 'PUT']) {
        const r = await json(
          await checkout.POST(req('http://x/api/billing/checkout', { method, auth: true }))
        );
        assert.equal(r.status, 405, method);
        assertNoStore(r, 'checkout method');
      }
    });
  });
});

describe('webhook route (never grants from unverified/malformed/replayed)', () => {
  it('outside sandbox / killed: 503 before secret or signature work, no-store', async () => {
    for (const env of [
      {},
      { CLPA_COMMERCIAL_MODE: 'live', CLPA_PAYMENTS_ENABLED: 'true', CLPA_OWNER_LIVE_APPROVAL: 'true' },
      { CLPA_COMMERCIAL_MODE: 'sandbox', CLPA_KILL_PAYMENTS: 'true' },
    ] as EnvValues[]) {
      const r = await json(
        await withEnv({ ...env, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, () =>
          webhook.POST(signedWebhook(webhookEvent()))
        )
      );
      assert.equal(r.status, 503);
      assert.equal(r.body.code, 'PAYMENTS_DISABLED');
      assertNoStore(r, 'webhook disabled');
    }
  });

  it('sandbox without a real secret (absent/blank) is 503 SANDBOX_NOT_CONFIGURED', async () => {
    for (const secret of [undefined, '', '   ']) {
      const r = await json(
        await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: secret }, () =>
          webhook.POST(signedWebhook(webhookEvent(), secret ?? WEBHOOK_SECRET))
        )
      );
      assert.equal(r.status, 503, JSON.stringify(secret));
      assert.equal(r.body.code, 'SANDBOX_NOT_CONFIGURED');
      assertNoStore(r, 'webhook unconfigured');
    }
  });

  it('bad/missing/tampered signature: 400, nothing applied, no payload echo', async () => {
    await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      const event = webhookEvent();
      const tampered = await json(
        await webhook.POST(
          signedWebhook({ ...event, amountPaise: 1 }, WEBHOOK_SECRET,
            createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(event)).digest('hex'))
        )
      );
      assert.equal(tampered.status, 400);
      assert.equal(tampered.body.code, 'INVALID_SIGNATURE');
      const missing = await json(
        await webhook.POST(req('http://x/api/billing/webhook', { method: 'POST', body: event }))
      );
      assert.equal(missing.status, 400);
      const garbage = await json(await webhook.POST(signedWebhook(event, WEBHOOK_SECRET, 'sha256=zz')));
      assert.equal(garbage.status, 400);
      for (const r of [tampered, missing, garbage]) {
        assert.notEqual(r.body.outcome, 'applied');
        assert.ok(!r.text.includes(event.id as string));
        assertNoStore(r, 'webhook bad signature');
      }
    });
  });

  it('valid signed event applies to sandbox state only; replay is duplicate, never grants', async () => {
    await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      const event = webhookEvent();
      const first = await json(await webhook.POST(signedWebhook(event)));
      assert.equal(first.status, 200);
      assert.equal(first.body.outcome, 'applied');
      assert.equal(first.body.sandbox, true);
      assert.equal(first.body.entitlementGranted, false);
      assertNoStore(first, 'webhook applied');
      const replay = await json(await webhook.POST(signedWebhook(event)));
      assert.equal(replay.status, 200);
      assert.equal(replay.body.outcome, 'duplicate');
      assert.equal(replay.body.entitlementGranted, false);
      assertNoStore(replay, 'webhook replay');
      // Same id, different payload: still never re-applied.
      const mutated = await json(
        await webhook.POST(signedWebhook({ ...event, type: 'payment.succeeded' }))
      );
      assert.equal(mutated.body.outcome, 'duplicate');
      assert.equal(mutated.body.entitlementGranted, false);
    });
  });

  it('signed malformed payloads fail closed; unknown type quarantines its id', async () => {
    await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      for (const payload of ['{not json', '[]', '"x"', JSON.stringify({ type: 'checkout.completed' })]) {
        const r = await json(await webhook.POST(signedWebhook(payload)));
        assert.equal(r.status, 400, payload);
        assert.equal(r.body.applied, false);
        assertNoStore(r, 'webhook malformed');
      }
      const unknown = webhookEvent({ type: 'entitlement.grant_everything' });
      const q = await json(await webhook.POST(signedWebhook(unknown)));
      assert.equal(q.status, 200);
      assert.equal(q.body.applied, false);
      // Later known-type delivery under the quarantined id never applies.
      const later = await json(
        await webhook.POST(signedWebhook({ ...unknown, type: 'checkout.completed' }))
      );
      assert.notEqual(later.body.outcome, 'applied');
      assert.equal(later.body.entitlementGranted, false);
    });
  });

  it('oversized body 413 before signature; alert failure never changes the response', async () => {
    await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, async () => {
      const big = await json(
        await webhook.POST(signedWebhook('x'.repeat(70 * 1024)))
      );
      assert.equal(big.status, 413);
      assertNoStore(big, 'webhook oversized');
      alertsThrow = true;
      try {
        const rejected = await json(
          await webhook.POST(signedWebhook(webhookEvent(), WEBHOOK_SECRET, 'sha256=' + '0'.repeat(64)))
        );
        assert.equal(rejected.status, 400);
        assert.equal(rejected.body.code, 'INVALID_SIGNATURE');
        assert.ok(!rejected.text.includes('secret-marker'));
      } finally {
        alertsThrow = false;
      }
    });
  });

  it('method guard: GET on webhook handler is 405 no-store', async () => {
    const r = await json(
      await withEnv({ ...SANDBOX, CLPA_SANDBOX_WEBHOOK_SECRET: WEBHOOK_SECRET }, () =>
        webhook.POST(req('http://x/api/billing/webhook', { method: 'GET' }))
      )
    );
    assert.equal(r.status, 405);
    assertNoStore(r, 'webhook method');
  });
});

describe('entitlements route', () => {
  it('anonymous is 401; signed-in non-owner resolves free, caller-bound, no-store', async () => {
    setCaller('anon');
    const anon = await json(await entitlements.GET(nextReq('http://x/api/me/entitlements')));
    assert.equal(anon.status, 401);
    assertNoStore(anon, 'entitlements anon');

    setCaller('user');
    const uid = callerUid;
    const r = await json(
      await entitlements.GET(
        nextReq('http://x/api/me/entitlements?uid=victim-uid-marker&planId=institutional', {
          auth: true,
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.entitlement.uid, uid);
    assert.equal(r.body.entitlement.planId, 'free');
    assert.equal(r.body.entitlement.isOwner, false);
    assert.ok(!r.text.includes('victim-uid-marker'));
    assertNoStore(r, 'entitlements user');
  });

  it('live triple-flag env still reports paymentsEnabled false (no live provider)', async () => {
    setCaller('user');
    const r = await json(
      await withEnv(
        {
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        },
        () => entitlements.GET(nextReq('http://x/api/me/entitlements?paymentsEnabled=true', { auth: true }))
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.paymentsEnabled, false);
    assertNoStore(r, 'entitlements live-flag');
  });

  it('method guard: POST on entitlements handler is 405 no-store', async () => {
    setCaller('user');
    const r = await json(
      await entitlements.GET(nextReq('http://x/api/me/entitlements', { method: 'POST', auth: true, body: {} }))
    );
    assert.equal(r.status, 405);
    assertNoStore(r, 'entitlements method');
  });
});

describe('health route', () => {
  it('coarse posture only: commercialReady false, Gate 0 open, Level A 0, no secret echo', async () => {
    const r = await json(
      await withEnv({ CLPA_SANDBOX_WEBHOOK_SECRET: 'health-secret-marker' }, () =>
        health.GET(req('http://x/api/health?ready=true&commercialReady=true'))
      )
    );
    assert.equal(r.body.commercialReady, false);
    assert.equal(r.body.gates.gate0SourceLegality, 'open');
    assert.equal(r.body.gates.levelAVerifiedJudgments, 0);
    assert.equal(r.body.gates.firestoreRules, 'undeployed');
    assert.equal(r.body.gates.payments, 'off');
    assert.ok(!r.text.includes('health-secret-marker'));
    assertNoStore(r, 'health');
  });

  it('production requesting live payments / truthy flags: 503 not-ready', async () => {
    const live = await json(
      await withEnv(
        {
          NODE_ENV: 'production',
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        },
        () => health.GET(req('http://x/api/health'))
      )
    );
    assert.equal(live.status, 503);
    assert.equal(live.body.servingReady, false);
    assert.equal(live.body.commercialReady, false);
    assert.equal(live.body.gates.payments, 'requested-blocked');

    const truthy = await json(
      await withEnv({ CLPA_PAYMENTS_ENABLED: 'yes' }, () => health.GET(req('http://x/api/health')))
    );
    assert.equal(truthy.status, 503);
    assert.equal(truthy.body.servingReady, false);
    assertNoStore(truthy, 'health truthy');
  });

  it('alert failure never changes the probe response; POST is 405', async () => {
    alertsThrow = true;
    try {
      const r = await json(
        await withEnv({ CLPA_PAYMENTS_ENABLED: 'yes' }, () => health.GET(req('http://x/api/health')))
      );
      assert.equal(r.status, 503);
      assert.equal(r.body.servingReady, false);
      assert.ok(!r.text.includes('secret-marker'));
    } finally {
      alertsThrow = false;
    }
    const post = await json(await health.GET(req('http://x/api/health', { method: 'POST', body: {} })));
    assert.equal(post.status, 405);
    assertNoStore(post, 'health method');
  });
});

describe('release-readiness route', () => {
  it('anonymous GET/POST 401 before evaluation, denial served no-store', async () => {
    setCaller('anon');
    const get = await json(await release.GET(nextReq('http://x/api/release-readiness')));
    assert.equal(get.status, 401);
    assertNoStore(get, 'release anon get');
    const post = await json(
      await release.POST(
        nextReq('http://x/api/release-readiness', {
          body: { action: 'validate_override', readyForProductionDeploy: true },
        })
      )
    );
    assert.equal(post.status, 401);
    assert.ok(!post.text.includes('reasons'));
    assertNoStore(post, 'release anon post');
  });

  it('owner GET report never claims ready; policy locks stay false', async () => {
    setCaller('owner');
    const r = await json(await release.GET(nextReq('http://x/api/release-readiness?ready=true', { auth: true })));
    assert.equal(r.status, 200);
    assert.equal(r.body.policy.paymentProcessingEnabled, false);
    assert.equal(r.body.policy.paidAiEnabled, false);
    assertNoStore(r, 'release get');
  });

  it('truthy non-boolean flags are malformed, never stripped into an ok', async () => {
    setCaller('owner');
    for (const body of [
      { action: 'validate_override', paymentProcessingEnabled: 'true' },
      { action: 'validate_override', readyForProductionDeploy: 1 },
      { action: 'compile_dossier', filingReady: 'yes' },
      { action: 'compile_dossier', preparedFor: 42 },
      { action: 123 },
      { action: true },
      { action: 'compile_dossier', language: 'xx' },
      { action: 'compile_dossier', language: 7 },
      { action: 'compile_dossier', paymentProcessingEnabled: true },
      { action: 'validate_override', smuggledFlag: true },
      { action: 'validate_override', reviewerNote: 'x'.repeat(5000) },
      { action: 'compile_dossier', preparedFor: 'x'.repeat(500) },
    ]) {
      const r = await json(
        await release.POST(nextReq('http://x/api/release-readiness', { body, auth: true }))
      );
      assert.equal(r.status, 422, JSON.stringify(body).slice(0, 80));
      assert.equal(r.body.ok, false);
      assertNoStore(r, 'release malformed');
    }
  });

  it('owner valid validate/compile still work; unsafe boolean override rejected', async () => {
    setCaller('owner');
    const ok = await json(
      await release.POST(
        nextReq('http://x/api/release-readiness', {
          body: { action: 'validate_override', paymentProcessingEnabled: false },
          auth: true,
        })
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
    const unsafe = await json(
      await release.POST(
        nextReq('http://x/api/release-readiness', {
          body: { action: 'validate_override', readyForProductionDeploy: true },
          auth: true,
        })
      )
    );
    assert.equal(unsafe.status, 422);
    assert.equal(unsafe.body.ok, false);
    const dossier = await json(
      await release.POST(
        nextReq('http://x/api/release-readiness', {
          body: { action: 'compile_dossier', language: 'en-pa', preparedFor: 'Owner Review' },
          auth: true,
        })
      )
    );
    assert.equal(dossier.status, 200);
    assertNoStore(dossier, 'release dossier');
  });

  it('malformed JSON 422 generic; method guards 405', async () => {
    setCaller('owner');
    const bad = await json(
      await release.POST(
        nextReq('http://x/api/release-readiness', { rawBody: '{"action":"secret-marker"', auth: true })
      )
    );
    assert.equal(bad.status, 422);
    assert.ok(!bad.text.includes('secret-marker'));
    assertNoStore(bad, 'release bad json');
    const del = await json(
      await release.GET(nextReq('http://x/api/release-readiness', { method: 'DELETE', auth: true }))
    );
    assert.equal(del.status, 405);
    const put = await json(
      await release.POST(nextReq('http://x/api/release-readiness', { method: 'PUT', auth: true, body: {} }))
    );
    assert.equal(put.status, 405);
  });
});

describe('search route', () => {
  it('guest POST serves labelled samples only, Level A 0, no official badge', async () => {
    setCaller('anon');
    const r = await json(
      await search.POST(req('http://x/api/search', { body: { query: 'bail' } }))
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.corpus.kind, 'sample');
    assert.equal(r.body.corpus.levelACount, 0);
    for (const result of r.body.results ?? []) {
      assert.equal(result.officialVerifiedBadge, false);
      assert.notEqual(result.level, 'A');
    }
    assertNoStore(r, 'search guest');
  });

  it('smuggled principal/visibility fields and unbounded input fail closed', async () => {
    setCaller('anon');
    for (const body of [
      { query: 'bail', isOwner: true },
      { query: 'bail', visibility: 'all' },
      { query: 'bail', uid: 'victim-uid-marker' },
      { query: 'x'.repeat(501) },
      { query: 'bail', limit: 100000 },
      { query: 'bail', limit: '10' },
      { query: 'bail', levels: ['A', 'D'] },
      { query: '' },
      {},
    ]) {
      const r = await json(await search.POST(req('http://x/api/search', { body })));
      assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(body).slice(0, 60)} -> ${r.status}`);
      assert.ok(!r.text.includes('victim-uid-marker'));
      assertNoStore(r, 'search invalid');
    }
  });

  it('GET unknown/duplicate params rejected generically without raw echo', async () => {
    setCaller('anon');
    const unknown = await json(
      await search.GET(req('http://x/api/search?q=bail&verified=true&secretMarkerParam=1'))
    );
    assert.equal(unknown.status, 400);
    assert.ok(!unknown.text.includes('secretMarkerParam'));
    assertNoStore(unknown, 'search unknown param');
    const dup = await json(await search.GET(req('http://x/api/search?q=bail&q=quashing')));
    assert.equal(dup.status, 400);
    assertNoStore(dup, 'search duplicate param');
    const ok = await json(await search.GET(req('http://x/api/search?q=bail&limit=5')));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.corpus.levelACount, 0);
  });

  it('method guards: GET handler with POST body / POST handler with GET are 405', async () => {
    setCaller('anon');
    const a = await json(
      await search.GET(req('http://x/api/search', { method: 'POST', body: { query: 'bail' } }))
    );
    assert.equal(a.status, 405);
    const b = await json(await search.POST(req('http://x/api/search?q=bail')));
    assert.equal(b.status, 405);
    assertNoStore(a, 'search method a');
    assertNoStore(b, 'search method b');
  });
});

describe('judgment-search route', () => {
  it('GET valid search: disclaimer + verification policy, nothing verified/official', async () => {
    const r = await json(await judgment.GET(req('http://x/api/judgment-search?court=phhc&yearFrom=2024&yearTo=2025')));
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.verificationPolicy.goodLawForbidden, true);
    for (const result of r.body.results ?? []) {
      assert.notEqual(result.editorialStage, 'verified');
      assert.notEqual(result.precedentTreatment, 'good_law');
    }
    assertNoStore(r, 'judgment get');
  });

  it('GET malformed facets/years/params: 422 generic, no raw echo', async () => {
    for (const qs of [
      'court=secret-marker-court',
      'bench=secret-marker-bench',
      'treatment=secret-marker-treatment',
      'editorialStage=secret-marker-stage',
      'treatment=good_law',
      'yearFrom=0x7e8',
      'yearFrom=2e3',
      'yearFrom=%202024',
      'yearFrom=99999',
      'yearFrom=2026&yearTo=2023',
      'verified=true',
      'level=A',
      'q=bail&q=quashing',
      `q=${'x'.repeat(501)}`,
    ]) {
      const r = await json(await judgment.GET(req(`http://x/api/judgment-search?${qs}`)));
      assert.equal(r.status, 422, qs.slice(0, 60));
      assert.equal(r.body.ok, false);
      assert.ok(!r.text.includes('secret-marker'), qs);
      assertNoStore(r, 'judgment malformed');
    }
  });

  it('POST anonymous verified-involved submissions are 401 before evaluation', async () => {
    setCaller('anon');
    const incomplete = {
      recordId: 'sample-j-01',
      fromStage: 'legal_review',
      toStage: 'verified',
      actorIsSoleOwner: true,
      precedentTreatment: 'no_negative_treatment_found',
      verification: {
        officialSourceUrl: 'https://highcourtchd.gov.in/',
        documentVerified: false,
        caseIdentityVerified: false,
        relevantParagraphsVerified: false,
        subsequentTreatmentChecked: false,
        verifiedParagraphRefs: [],
        reviewerId: 'owner-1',
        reviewedAt: '2026-12-20T00:00:00.000Z',
      },
      precedentRelationships: [],
    };
    for (const body of [
      incomplete,
      { ...incomplete, precedentTreatment: 'good_law', verification: undefined },
      { ...incomplete, fromStage: 'verified', toStage: 'legal_review' },
      {
        recordId: 'sample-j-01',
        fromStage: 'draft',
        toStage: 'legal_review',
        precedentTreatment: 'positively_verified_with_evidence',
        precedentRelationships: [],
      },
    ]) {
      const r = await json(await judgment.POST(req('http://x/api/judgment-search', { body })));
      assert.equal(r.status, 401, JSON.stringify(body).slice(0, 80));
      assert.ok(!r.text.includes('isPositivelyVerified'));
      assert.ok(!r.text.includes('documentVerified'));
      assert.notEqual(r.body?.approvalGranted, true);
      assertNoStore(r, 'judgment anon verified');
    }
  });

  it('POST owner complete verified submission is a dry-run: approvalGranted false', async () => {
    setCaller('owner');
    const r = await json(
      await judgment.POST(
        req('http://x/api/judgment-search', {
          auth: true,
          body: {
            recordId: 'sample-j-01',
            fromStage: 'legal_review',
            toStage: 'verified',
            actorIsSoleOwner: true,
            precedentTreatment: 'positively_verified_with_evidence',
            verification: {
              officialSourceUrl: 'https://highcourtchd.gov.in/sample.pdf',
              documentVerified: true,
              caseIdentityVerified: true,
              relevantParagraphsVerified: true,
              subsequentTreatmentChecked: true,
              verifiedParagraphRefs: ['Para 14'],
              reviewerId: 'owner-sole-1',
              reviewedAt: '2026-12-20T00:00:00.000Z',
            },
            precedentRelationships: [
              {
                citingCaseId: 'citing-case-01',
                targetCaseId: 'sample-j-01',
                relationshipType: 'positively_verified_with_evidence',
                sourceReference: 'https://highcourtchd.gov.in/citing.pdf',
                paragraphOrExcerptRef: 'Para 9',
                verificationRecordId: 'ver-001',
                reviewerId: 'owner-sole-1',
                reviewedAt: '2026-12-20T00:00:00.000Z',
              },
            ],
          },
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.approvalGranted, false);
    assert.equal(r.body.stagingOnly, true);
    assert.equal(r.body.goodLawForbidden, true);
    assertNoStore(r, 'judgment owner verified');
  });

  it('POST truthy flags / smuggled keys / unbounded arrays fail closed', async () => {
    setCaller('owner');
    const base = {
      recordId: 'sample-j-01',
      fromStage: 'draft',
      toStage: 'legal_review',
      precedentTreatment: 'no_negative_treatment_found',
      precedentRelationships: [],
    };
    for (const body of [
      { ...base, actorIsSoleOwner: 'true' },
      { ...base, approvalGranted: true },
      { ...base, recordId: 'x'.repeat(500) },
      {
        ...base,
        precedentRelationships: Array.from({ length: 200 }, (_, i) => ({
          citingCaseId: `c-${i}`,
          targetCaseId: 'sample-j-01',
          relationshipType: 'distinguished',
          sourceReference: 'x',
          paragraphOrExcerptRef: 'Para 1',
          verificationRecordId: 'v',
          reviewerId: 'r',
          reviewedAt: '2026-12-20T00:00:00.000Z',
        })),
      },
    ]) {
      const r = await json(
        await judgment.POST(req('http://x/api/judgment-search', { body, auth: true }))
      );
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
      assertNoStore(r, 'judgment post invalid');
    }
  });

  it('kill switch blocks GET and POST; method guards 405', async () => {
    setCaller('anon');
    await withEnv({ CLPA_KILL_SEARCH: 'true' }, async () => {
      const get = await json(await judgment.GET(req('http://x/api/judgment-search?q=bail')));
      assert.equal(get.status, 503);
      const post = await json(
        await judgment.POST(
          req('http://x/api/judgment-search', {
            body: {
              recordId: 'sample-j-01',
              fromStage: 'draft',
              toStage: 'legal_review',
              precedentTreatment: 'unverified',
              precedentRelationships: [],
            },
          })
        )
      );
      assert.equal(post.status, 503);
      assertNoStore(post, 'judgment killed post');
    });
    const del = await json(await judgment.GET(req('http://x/api/judgment-search', { method: 'DELETE' })));
    assert.equal(del.status, 405);
    const put = await json(
      await judgment.POST(req('http://x/api/judgment-search', { method: 'PUT', body: {} }))
    );
    assert.equal(put.status, 405);
  });
});

describe('judgment-search grouped route', () => {
  it('fixture results only: prototype, officialVerifiedBadge false, no Level A/D', async () => {
    const r = await json(await grouped.GET(req('http://x/api/judgment-search/grouped?q=bail')));
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.prototype, true);
    for (const result of r.body.results ?? []) {
      assert.equal(result.officialVerifiedBadge, false);
      assert.equal(result.fixture, true);
      assert.notEqual(result.authenticationLevel, 'A');
      assert.notEqual(result.authenticationLevel, 'D');
    }
    assertNoStore(r, 'grouped ok');
    const levelA = await json(
      await grouped.GET(req('http://x/api/judgment-search/grouped?q=bail&level=A'))
    );
    assert.equal(levelA.status, 200);
    assert.deepEqual(levelA.body.results, []);
  });

  it('malformed params: 422 state error, no results field, no raw echo', async () => {
    for (const qs of [
      'q=bail&level=D',
      'q=bail&level=secret-marker',
      'q=bail&court=secret-marker',
      'q=bail&limit=0x10',
      'q=bail&limit=1e2',
      'q=bail&limit=-1',
      'q=bail&limit=2.5',
      'q=bail&dateFrom=2026-13-40',
      'q=bail&dateFrom=2026-01-02&dateTo=2026-01-01',
      'q=bail&verified=true',
      'q=bail&q=quashing',
      `q=${'x'.repeat(501)}`,
      '',
    ]) {
      const r = await json(await grouped.GET(req(`http://x/api/judgment-search/grouped?${qs}`)));
      assert.equal(r.status, 422, qs.slice(0, 60));
      assert.equal(r.body.ok, false);
      assert.equal(r.body.state, 'error');
      assert.equal('results' in r.body, false);
      assert.ok(!r.text.includes('secret-marker'), qs);
      assertNoStore(r, 'grouped malformed');
    }
  });

  it('kill switch 503 state error; POST method guard 405', async () => {
    const killed = await json(
      await withEnv({ CLPA_KILL_SEARCH: 'true' }, () =>
        grouped.GET(req('http://x/api/judgment-search/grouped?q=bail'))
      )
    );
    assert.equal(killed.status, 503);
    assert.equal(killed.body.state, 'error');
    assert.equal('results' in killed.body, false);
    const post = await json(
      await grouped.GET(
        req('http://x/api/judgment-search/grouped?q=bail', { method: 'POST', body: {} })
      )
    );
    assert.equal(post.status, 405);
    assertNoStore(post, 'grouped method');
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { evaluateOpsHealth } from '../../lib/ops-health.server';
import {
  evaluateStagingReadiness,
  isKillSwitchActive,
  resolveFeatureFlags,
} from '../../lib/staging-readiness.server';
import { withApiObservability } from '../../lib/api-observability.server';
import {
  AiGuardError,
  acquireAiQuotaLease,
  acquireAiQuotaLeaseShared,
  aiQuotaStoreSizesForTests,
  assertJsonContentType,
  createResearchPollToken,
  jsonNoStore,
  readBoundedRequestBytes,
  requireSoleOwner,
  resetAiQuotaStoresForTests,
  runAiWorkWithTimeout,
  verifyFirebaseIdToken,
  verifyResearchPollToken,
} from '../../lib/ai-route-guard.server';
import { ACADEMY_IDENTITY } from '../../lib/env';

const NOW = new Date('2026-12-26T00:00:00.000Z');
const PROCESS_KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
  'RESEARCH_TOKEN_SECRET',
] as const;

const mutableEnv = process.env as Record<string, string | undefined>;

function withProcessEnv(values: Record<string, string | undefined>, run: () => void): void {
  const prior = new Map(PROCESS_KEYS.map((k) => [k, mutableEnv[k]]));
  try {
    for (const key of PROCESS_KEYS) {
      const value = values[key];
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
    run();
  } finally {
    for (const key of PROCESS_KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
  }
}

const goodStaging: Record<string, string | undefined> = {
  NODE_ENV: 'production',
  CLPA_DEPLOYMENT_ENV: 'staging',
  APP_URL: 'https://staging.example.invalid',
  NEXT_PUBLIC_ACADEMY_ID: 'criminal-law-practice-academy',
  NEXT_PUBLIC_ACADEMY_JURISDICTION: 'IN-PB',
  CLPA_COMMERCIAL_MODE: 'preview',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_HTTPS_PRODUCTION: 'true',
  CLPA_TRUST_PROXY_HEADERS: 'false',
  CLPA_OWNER_UID: 'owner-uid-not-echoed',
  CLPA_OBSERVABILITY_PROVIDER: 'off',
  CLPA_KILL_EXTERNAL_AI: 'false',
  CLPA_KILL_PAYMENTS: 'false',
  CLPA_KILL_UPLOADS: 'false',
  CLPA_KILL_SEARCH: 'false',
};

describe('ops-health production fail-closed residuals', () => {
  test('env without NODE_ENV resolves production against process.env', () => {
    withProcessEnv({ NODE_ENV: 'production' }, () => {
      const h = evaluateOpsHealth(
        {
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        },
        NOW,
      );
      assert.equal(h.servingReady, false);
      assert.equal(h.gates.payments, 'requested-blocked');
    });
  });

  test('env:{} in a production process inherits requested gates from process.env', () => {
    withProcessEnv(
      {
        NODE_ENV: 'production',
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      () => {
        const h = evaluateOpsHealth({}, NOW);
        assert.equal(h.ok, false);
        assert.equal(h.servingReady, false);
        assert.equal(h.gates.payments, 'requested-blocked');
        assert.equal(h.gates.externalAi, 'requested-blocked');
        assert.equal(h.commercialReady, false);
      },
    );
  });

  test('explicit environment declaration still wins over process.env (locking)', () => {
    withProcessEnv(
      {
        NODE_ENV: 'production',
        CLPA_COMMERCIAL_MODE: 'live',
        CLPA_PAYMENTS_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
      },
      () => {
        const h = evaluateOpsHealth(
          {
            NODE_ENV: 'development',
            CLPA_COMMERCIAL_MODE: 'preview',
            CLPA_PAYMENTS_ENABLED: 'false',
            CLPA_EXTERNAL_AI_ENABLED: 'false',
            CLPA_OWNER_LIVE_APPROVAL: 'false',
          },
          NOW,
        );
        assert.equal(h.servingReady, true);
        assert.equal(h.gates.payments, 'off');
      },
    );
    withProcessEnv({ NODE_ENV: 'test' }, () => {
      const h = evaluateOpsHealth({ NODE_ENV: 'production' }, NOW);
      assert.equal(h.servingReady, true);
      assert.equal(h.commercialReady, false);
    });
  });

  test('malformed env / truthy-string / non-boolean flags never report healthy', () => {
    withProcessEnv({ NODE_ENV: 'production' }, () => {
      for (const env of [
        null,
        'production',
        [],
        { NODE_ENV: true },
        { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: true, CLPA_OWNER_LIVE_APPROVAL: 'true' },
        { NODE_ENV: 'production', CLPA_EXTERNAL_AI_ENABLED: 'yes', CLPA_OWNER_LIVE_APPROVAL: 'true' },
        { NODE_ENV: 'production', CLPA_OWNER_LIVE_APPROVAL: '1' },
        { NODE_ENV: 'production', CLPA_COMMERCIAL_MODE: 'live-ish' },
        { NODE_ENV: 'production', CLPA_COMMERCIAL_MODE: 42 },
        { NODE_ENV: 'production', NEXT_PUBLIC_API_KEY: 12345 },
      ]) {
        const h = evaluateOpsHealth(env as never, NOW);
        assert.equal(h.servingReady, false, JSON.stringify(env));
        assert.equal(h.ok, false);
        assert.ok(h.reasons.length > 0);
      }
    });
  });

  test('invalid checked-at date fails closed instead of throwing', () => {
    withProcessEnv({ NODE_ENV: 'test' }, () => {
      const h = evaluateOpsHealth({ NODE_ENV: 'production' }, new Date('not-a-date'));
      assert.equal(h.servingReady, false);
      assert.ok(!Number.isNaN(Date.parse(h.checkedAt)));
    });
  });
});

describe('staging-readiness / feature-flag fail-closed residuals', () => {
  // Updated for inheritance direction: kill switches still inherit
  // restrictively, but enable flags/approval no longer inherit into
  // this grant decision (previously requested became true from
  // ambient process state alone).
  test('resolveFeatureFlags({}) inherits kill switches, never enable flags, from process.env', () => {
    withProcessEnv(
      {
        NODE_ENV: 'production',
        CLPA_EXTERNAL_AI_ENABLED: 'true',
        CLPA_OWNER_LIVE_APPROVAL: 'true',
        CLPA_KILL_EXTERNAL_AI: 'true',
        CLPA_KILL_UPLOADS: 'true',
      },
      () => {
        const flags = resolveFeatureFlags({});
        assert.equal(flags.externalAi.requested, false);
        assert.equal(flags.externalAi.killed, true);
        assert.equal(flags.externalAi.effective, false);
        assert.equal(flags.uploads.killed, true);
        assert.equal(flags.uploads.effective, false);
        assert.equal(isKillSwitchActive('uploads', {}), true);
      },
    );
  });

  test('bogus kill-switch flag, null env and non-boolean kill values fail closed (killed)', () => {
    withProcessEnv({ NODE_ENV: 'test' }, () => {
      assert.equal(isKillSwitchActive('bogus' as never, {}), true);
      assert.equal(isKillSwitchActive('uploads', null as never), true);
      assert.equal(
        isKillSwitchActive('uploads', { CLPA_KILL_UPLOADS: true } as never),
        true,
      );
      assert.equal(isKillSwitchActive('uploads', { CLPA_KILL_UPLOADS: 'false' }), false);
      const flags = resolveFeatureFlags(null as never);
      assert.equal(flags.uploads.effective, false);
      assert.equal(flags.judgmentSearch.effective, false);
      assert.equal(flags.payments.effective, false);
      assert.equal(flags.externalAi.effective, false);
    });
  });

  test('malformed staging env never throws and never reports configReady', () => {
    withProcessEnv({ NODE_ENV: 'test' }, () => {
      for (const env of [
        null,
        'staging',
        [],
        { ...goodStaging, CLPA_DEPLOYMENT_ENV: 123 },
        { ...goodStaging, APP_URL: 123 },
        { ...goodStaging, CLPA_KILL_UPLOADS: true },
        { ...goodStaging, NEXT_PUBLIC_ACADEMY_ID: 123 },
        { ...goodStaging, CLPA_OBSERVABILITY_PROVIDER: 123 },
      ]) {
        const r = evaluateStagingReadiness(env as never, NOW);
        assert.equal(r.configReady, false, JSON.stringify(env));
        assert.equal(r.deploymentAuthorized, false);
        assert.equal(r.commercialReady, false);
      }
    });
  });

  test('development declaration cannot mask a production process', () => {
    withProcessEnv({ NODE_ENV: 'production' }, () => {
      const r = evaluateStagingReadiness(
        { ...goodStaging, CLPA_DEPLOYMENT_ENV: 'development', NODE_ENV: undefined },
        NOW,
      );
      assert.equal(r.configReady, false);
    });
  });

  test('staging env without NODE_ENV resolves production build from process.env', () => {
    withProcessEnv({ NODE_ENV: 'production' }, () => {
      const { NODE_ENV: _omit, ...withoutNodeEnv } = goodStaging;
      const r = evaluateStagingReadiness(withoutNodeEnv, NOW);
      assert.equal(
        r.checklist.find((c) => c.id === 'node-env-production-for-staging')?.status,
        'pass',
      );
      assert.equal(r.configReady, true);
    });
  });

  test('invalid checked-at date fails staging readiness; good staging still passes (locking)', () => {
    withProcessEnv({ NODE_ENV: 'test' }, () => {
      assert.equal(evaluateStagingReadiness(goodStaging, NOW).configReady, true);
      const r = evaluateStagingReadiness(goodStaging, new Date('not-a-date'));
      assert.equal(r.configReady, false);
      assert.ok(!Number.isNaN(Date.parse(r.checkedAt)));
    });
  });
});

describe('api-observability fail-closed residuals', () => {
  const req = () => new Request('http://localhost/api/example');

  test('malformed logger/now/options never break a healthy handler response', async () => {
    for (const options of [
      null,
      'bogus',
      { logger: 'bogus' },
      { logger: { info() { throw new Error('sink down'); }, warn() {}, error() {} } },
      { now: 'bogus' },
      { now: () => Number.NaN },
    ]) {
      const res = await withApiObservability(
        req(),
        async () => new Response('ok', { status: 200 }),
        options as never,
      );
      assert.equal(res.status, 200, JSON.stringify(options));
    }
  });

  test('throwing logger never masks the original handler error', async () => {
    const original = new Error('handler failed');
    await assert.rejects(
      withApiObservability(
        req(),
        async () => { throw original; },
        {
          logger: {
            debug() {}, info() {}, warn() {},
            error() { throw new Error('sink down'); },
          },
        } as never,
      ),
      (err: unknown) => err === original,
    );
  });

  test('malformed request shape and malformed alert dispatcher do not break handling', async () => {
    const fakeReq = { method: 123, url: 'http://localhost/api/example', headers: undefined };
    const res = await withApiObservability(
      fakeReq as never,
      async () => new Response('ok', { status: 200 }),
    );
    assert.equal(res.status, 200);

    const res500 = await withApiObservability(
      req(),
      async () => new Response('err', { status: 500 }),
      { alertDispatcher: { dispatch: 'bogus' } } as never,
    );
    assert.equal(res500.status, 500);
  });

  test('handler returning a non-response fails closed instead of passing it through', async () => {
    await assert.rejects(
      withApiObservability(req(), (async () => ({ status: 'ok' })) as never),
    );
    await assert.rejects(
      withApiObservability(req(), 'bogus' as never),
    );
  });
});

describe('ai-route-guard fail-closed residuals', () => {
  test('verifyFirebaseIdToken: non-string token and NaN nowSeconds cannot bypass expiry', async () => {
    await assert.rejects(
      verifyFirebaseIdToken(123 as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 401,
    );
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const nowSec = 1_800_000_000;
    const projectId = ACADEMY_IDENTITY.expectedFirebaseProjectId;
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64url');
    const header = enc({ alg: 'RS256', typ: 'JWT', kid: 'test-kid' });
    const payload = enc({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-expired',
      email: 'learner@example.com',
      email_verified: true,
      iat: nowSec - 7200,
      exp: nowSec - 3600,
    });
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const expired = `${header}.${payload}.${signer.sign(privateKey).toString('base64url')}`;
    for (const options of [
      { nowSeconds: Number.NaN, getPublicKeyByKid: async () => publicKey },
      { nowSeconds: 'soon', getPublicKeyByKid: async () => publicKey },
      null,
      { nowSeconds: nowSec, getPublicKeyByKid: 'bogus' },
    ]) {
      await assert.rejects(
        verifyFirebaseIdToken(expired, options as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 401,
      );
    }
  });

  test('acquireAiQuotaLease: bogus config/caller/now declarations are refused, nothing consumed', () => {
    resetAiQuotaStoresForTests();
    const cfg = {
      routeKey: 'ops-health-test',
      maxRequestsPerWindow: 2,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    const caller = { uid: 'u1', ip: 'unknown' };
    for (const [c, config, nowMs] of [
      [caller, { ...cfg, maxRequestsPerWindow: Number.NaN }, 1_000],
      [caller, { ...cfg, maxRequestsPerWindow: '2' }, 1_000],
      [caller, { ...cfg, windowMs: Number.NaN }, 1_000],
      [caller, { ...cfg, maxConcurrentPerUser: Number.POSITIVE_INFINITY }, 1_000],
      [caller, { ...cfg, routeKey: '' }, 1_000],
      [{ uid: '', ip: 'unknown' }, cfg, 1_000],
      [{ ip: 'unknown' }, cfg, 1_000],
      [null, cfg, 1_000],
      [caller, null, 1_000],
      [caller, cfg, Number.NaN],
    ] as const) {
      assert.throws(
        () => acquireAiQuotaLease(c as never, config as never, nowMs as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 503,
      );
    }
    assert.deepEqual(aiQuotaStoreSizesForTests(), { quota: 0, concurrency: 0 });
    const lease = acquireAiQuotaLease(caller, cfg, 1_000);
    lease.release();
    resetAiQuotaStoresForTests();
  });

  test('lease deferUntilSettled: non-thenable work / NaN grace neither throws nor frees slot early', () => {
    resetAiQuotaStoresForTests();
    const cfg = {
      routeKey: 'ops-health-defer',
      maxRequestsPerWindow: 10,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    const lease = acquireAiQuotaLease({ uid: 'u2', ip: 'unknown' }, cfg, 1_000);
    lease.deferUntilSettled('bogus' as never, Number.NaN);
    assert.throws(
      () => acquireAiQuotaLease({ uid: 'u2', ip: 'unknown' }, cfg, 1_001),
      (err: unknown) => err instanceof AiGuardError && err.status === 429,
    );
    resetAiQuotaStoresForTests();
  });

  test('acquireAiQuotaLeaseShared: explicit null / bogus kind / in-memory in production refused', async () => {
    const cfg = {
      routeKey: 'ops-health-shared',
      maxRequestsPerWindow: 2,
      windowMs: 60_000,
      maxConcurrentPerUser: 1,
    };
    const caller = { uid: 'u3', ip: 'unknown' };
    const fakeHandle = {
      leaseId: 'lease-1',
      expiresAtMs: Date.now() + 60_000,
      release: async () => {},
      deferUntilSettled: () => {},
    };
    const inMemoryStore = {
      kind: 'in-memory',
      durable: false,
      acquire: async () => fakeHandle,
      release: async () => {},
    };
    await assert.rejects(
      acquireAiQuotaLeaseShared(caller, cfg, { store: null } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
    await assert.rejects(
      acquireAiQuotaLeaseShared(caller, cfg, {
        store: { ...inMemoryStore, kind: 'bogus' },
      } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
    await assert.rejects(
      acquireAiQuotaLeaseShared(caller, cfg, {
        store: { ...inMemoryStore, durable: 'yes' },
      } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
    // Malformed handle from an otherwise well-declared store.
    await assert.rejects(
      acquireAiQuotaLeaseShared(caller, cfg, {
        store: { ...inMemoryStore, acquire: async () => ({}) },
      } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
    // In-memory store injected directly must not bypass production.
    const priorNodeEnv = mutableEnv.NODE_ENV;
    mutableEnv.NODE_ENV = 'production';
    try {
      await assert.rejects(
        acquireAiQuotaLeaseShared(caller, cfg, { store: inMemoryStore } as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 503,
      );
    } finally {
      if (priorNodeEnv === undefined) delete mutableEnv.NODE_ENV;
      else mutableEnv.NODE_ENV = priorNodeEnv;
    }
    // Locking: well-declared in-memory fake still works outside production.
    const lease = await acquireAiQuotaLeaseShared(caller, cfg, {
      store: inMemoryStore,
    } as never);
    lease.release();
  });

  test('runAiWorkWithTimeout: malformed declarations refused before work runs', async () => {
    let ran = false;
    const work = async () => { ran = true; return 'done'; };
    for (const [options, fn] of [
      [{ timeoutMs: Number.NaN, label: 'x' }, work],
      [{ timeoutMs: Number.POSITIVE_INFINITY, label: 'x' }, work],
      [{ timeoutMs: '1000', label: 'x' }, work],
      [{ timeoutMs: 1_000, label: 42 }, work],
      [{ timeoutMs: 1_000, label: 'x', clientSignal: { aborted: 'no' } }, work],
      [{ timeoutMs: 1_000, label: 'x', lease: { release: 'bogus' } }, work],
      [{ timeoutMs: 1_000, label: 'x', usage: { commit: 'bogus', release: async () => {} } }, work],
      [null, work],
      [{ timeoutMs: 1_000, label: 'x' }, 'bogus'],
    ] as const) {
      ran = false;
      await assert.rejects(
        runAiWorkWithTimeout(options as never, fn as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 503,
      );
      assert.equal(ran, false);
    }
    assert.equal(await runAiWorkWithTimeout({ timeoutMs: 1_000, label: 'x' }, work), 'done');
  });

  test('readBoundedRequestBytes: bogus maxBytes cannot unbound the read', async () => {
    const makeReq = () =>
      new Request('http://localhost/api/example', { method: 'POST', body: 'hello' });
    for (const maxBytes of [Number.NaN, -1, 0, '1024', Number.POSITIVE_INFINITY]) {
      await assert.rejects(
        readBoundedRequestBytes(makeReq(), maxBytes as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 503,
      );
    }
    const bytes = await readBoundedRequestBytes(makeReq(), 1024);
    assert.equal(new TextDecoder().decode(bytes), 'hello');
  });

  test('research poll token: bogus ttl/now declarations cannot mint or revive tokens', () => {
    withProcessEnv(
      { NODE_ENV: 'test', RESEARCH_TOKEN_SECRET: 'x'.repeat(40) },
      () => {
        const nowSec = 1_800_000_000;
        for (const [uid, interactionId, ttl, now] of [
          ['', 'int_1', 3600, nowSec],
          ['u1', '', 3600, nowSec],
          ['u1', 'int_1', Number.NaN, nowSec],
          ['u1', 'int_1', -5, nowSec],
          ['u1', 'int_1', 3600, Number.NaN],
        ] as const) {
          assert.throws(
            () => createResearchPollToken(uid, interactionId, ttl, now),
            (err: unknown) => err instanceof AiGuardError,
          );
        }
        const token = createResearchPollToken('u1', 'int_1', 3600, nowSec);
        assert.equal(verifyResearchPollToken(token, 'u1', nowSec + 10).uid, 'u1');
        assert.throws(
          () => verifyResearchPollToken(token, 'u1', Number.NaN),
          (err: unknown) => err instanceof AiGuardError,
        );
        assert.throws(
          () => verifyResearchPollToken(123 as never, 'u1', nowSec),
          (err: unknown) => err instanceof AiGuardError,
        );
      },
    );
  });

  test('jsonNoStore / assertJsonContentType / requireSoleOwner malformed declarations fail closed', async () => {
    assert.throws(
      () => jsonNoStore({ ok: true }, { status: 9999 }),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
    assert.throws(
      () => assertJsonContentType({ headers: undefined } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 415,
    );
    await assert.rejects(
      requireSoleOwner(new Request('http://localhost/api/example'), {
        verifyCaller: 'bogus',
      } as never),
      (err: unknown) => err instanceof AiGuardError && err.status === 403,
    );
  });
});

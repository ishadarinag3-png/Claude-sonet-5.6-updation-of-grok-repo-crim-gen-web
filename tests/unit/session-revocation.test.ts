import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  InMemorySessionRevocationStore,
  SessionRevocationUnavailableError,
  SessionRevokedError,
  checkSessionRevocation,
  evaluateSessionFreshness,
  makeOwnerRevocationChecker,
  registerSessionRevocationStore,
  resetSessionRevocationStoreForTests,
  sessionPolicyFromEnv,
  type SessionRevocationStore,
} from '../../lib/session-revocation.server';
import {
  requireEntitlementForCaller,
  resolveEntitlementForCaller,
} from '../../lib/commercial/entitlements.server';
import { verifyFirebaseIdToken } from '../../lib/ai-route-guard.server';
import { ACADEMY_IDENTITY } from '../../lib/env';

const NOW = 1_800_000_000;
const fresh = { uid: 'user-1', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 120 };

describe('session freshness evaluation (pure, fail-closed)', () => {
  it('fresh user token with no revocation record passes', () => {
    const r = evaluateSessionFreshness(fresh, null, { role: 'user', nowSeconds: NOW });
    assert.equal(r.ok, true);
    assert.deepEqual(r.reasons, []);
  });

  it('revoked-before denies by auth_time even when iat was refreshed after revocation', () => {
    // Refresh-token revocation semantics: a silently refreshed ID token has a
    // new iat but the original auth_time; it must still be denied.
    const r = evaluateSessionFreshness(
      { uid: 'user-1', issuedAtSeconds: NOW - 10, authTimeSeconds: NOW - 3600 },
      NOW - 1800,
      { role: 'user', nowSeconds: NOW },
    );
    assert.equal(r.ok, false);
    assert.ok(r.reasons.includes('session-revoked'));
  });

  it('revoked-before denies by iat; boundary iat/auth_time == revokedBefore passes', () => {
    assert.equal(
      evaluateSessionFreshness(fresh, NOW - 30, { role: 'user', nowSeconds: NOW }).ok,
      false,
    );
    const boundary = evaluateSessionFreshness(
      { uid: 'user-1', issuedAtSeconds: NOW - 30, authTimeSeconds: NOW - 30 },
      NOW - 30,
      { role: 'user', nowSeconds: NOW },
    );
    assert.equal(boundary.ok, true);
  });

  it('clock skew never excuses revocation', () => {
    const r = evaluateSessionFreshness(
      { uid: 'user-1', issuedAtSeconds: NOW - 100, authTimeSeconds: NOW - 100 },
      NOW - 50,
      { role: 'user', nowSeconds: NOW, clockSkewSeconds: 300 },
    );
    assert.equal(r.ok, false);
    assert.ok(r.reasons.includes('session-revoked'));
  });

  it('missing/malformed iat or auth_time fails closed', () => {
    for (const caller of [
      { uid: 'user-1', authTimeSeconds: NOW - 60 },
      { uid: 'user-1', issuedAtSeconds: NOW - 60 },
      { uid: 'user-1', issuedAtSeconds: 0, authTimeSeconds: NOW - 60 },
      { uid: 'user-1', issuedAtSeconds: NOW - 60.5, authTimeSeconds: NOW - 60 },
      { uid: 'user-1', issuedAtSeconds: Number.NaN, authTimeSeconds: NOW - 60 },
      { uid: '', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 60 },
    ]) {
      assert.equal(
        evaluateSessionFreshness(caller, null, { role: 'user', nowSeconds: NOW }).ok,
        false,
        JSON.stringify(caller),
      );
    }
  });

  it('future iat/auth_time beyond skew denied; within skew allowed', () => {
    assert.equal(
      evaluateSessionFreshness(
        { uid: 'u', issuedAtSeconds: NOW + 61, authTimeSeconds: NOW },
        null,
        { role: 'user', nowSeconds: NOW },
      ).ok,
      false,
    );
    assert.equal(
      evaluateSessionFreshness(
        { uid: 'u', issuedAtSeconds: NOW + 60, authTimeSeconds: NOW + 60 },
        null,
        { role: 'user', nowSeconds: NOW },
      ).ok,
      true,
    );
  });

  it('auth_time after iat beyond skew is impossible and denied', () => {
    const r = evaluateSessionFreshness(
      { uid: 'u', issuedAtSeconds: NOW - 3600, authTimeSeconds: NOW - 60 },
      null,
      { role: 'user', nowSeconds: NOW },
    );
    assert.equal(r.ok, false);
    assert.ok(r.reasons.includes('auth-time-after-issue'));
  });

  it('owner freshness is stricter than delegated-admin, which is stricter than user', () => {
    const aged = { uid: 'u', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 1800 };
    assert.equal(evaluateSessionFreshness(aged, null, { role: 'owner', nowSeconds: NOW }).ok, false);
    assert.equal(
      evaluateSessionFreshness(aged, null, { role: 'delegated-admin', nowSeconds: NOW }).ok,
      true,
    );
    const older = { uid: 'u', issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 7200 };
    assert.equal(
      evaluateSessionFreshness(older, null, { role: 'delegated-admin', nowSeconds: NOW }).ok,
      false,
    );
    assert.equal(evaluateSessionFreshness(older, null, { role: 'user', nowSeconds: NOW }).ok, true);
  });

  it('invalid policy (skew out of bounds, non-positive max age) fails closed', () => {
    for (const policy of [
      { role: 'user' as const, nowSeconds: NOW, clockSkewSeconds: 301 },
      { role: 'user' as const, nowSeconds: NOW, clockSkewSeconds: -1 },
      { role: 'owner' as const, nowSeconds: NOW, maxAuthAgeSeconds: 0 },
    ]) {
      assert.equal(evaluateSessionFreshness(fresh, null, policy).ok, false);
    }
  });

  it('malformed revocation record value fails closed', () => {
    for (const bad of [0, -5, NOW + 10_000, 1.5, Number.NaN]) {
      assert.equal(
        evaluateSessionFreshness(fresh, bad, { role: 'user', nowSeconds: NOW }).ok,
        false,
        String(bad),
      );
    }
  });
});

describe('in-memory revocation store (dev/test boundary)', () => {
  it('revoke is monotonic: a later smaller value never un-revokes', async () => {
    const store = new InMemorySessionRevocationStore();
    assert.equal(await store.getRevokedBeforeSeconds('user-1'), null);
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW - 100), NOW - 100);
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW - 500), NOW - 100);
    assert.equal(await store.getRevokedBeforeSeconds('user-1'), NOW - 100);
    assert.equal(store.durable, false);
  });

  it('revokeAllSessions kills tokens issued in the current second too', async () => {
    const store = new InMemorySessionRevocationStore();
    await store.revokeAllSessions('user-1', NOW);
    const r = await checkSessionRevocation(
      { uid: 'user-1', issuedAtSeconds: NOW, authTimeSeconds: NOW },
      { store, role: 'user', nowSeconds: NOW },
    ).catch((e: unknown) => e);
    assert.ok(r instanceof SessionRevokedError);
    assert.equal((r as SessionRevokedError).status, 401);
  });

  it('bounded capacity fails closed instead of evicting revocations', async () => {
    const store = new InMemorySessionRevocationStore({ maxEntries: 1 });
    await store.revokeSessionsIssuedBefore('user-1', NOW);
    await assert.rejects(
      store.revokeSessionsIssuedBefore('user-2', NOW),
      SessionRevocationUnavailableError,
    );
    // Existing entry can still be advanced at capacity.
    assert.equal(await store.revokeSessionsIssuedBefore('user-1', NOW + 10), NOW + 10);
  });

  it('invalid uid/timestamp rejected', async () => {
    const store = new InMemorySessionRevocationStore();
    await assert.rejects(store.revokeSessionsIssuedBefore('', NOW));
    await assert.rejects(store.revokeSessionsIssuedBefore('u', 0));
    await assert.rejects(store.getRevokedBeforeSeconds('x'.repeat(129)));
  });
});

describe('checkSessionRevocation wiring semantics', () => {
  it('not required and no store: unchecked pass (preview default, explicit)', async () => {
    const r = await checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW });
    assert.equal(r.ok, true);
    assert.equal(r.checked, false);
  });

  it('required but no store: 503 fail-closed', async () => {
    await assert.rejects(
      checkSessionRevocation(fresh, { role: 'user', nowSeconds: NOW, required: true }),
      (e: unknown) =>
        e instanceof SessionRevocationUnavailableError && e.status === 503,
    );
  });

  it('required in production with non-durable store: 503', async () => {
    await assert.rejects(
      checkSessionRevocation(fresh, {
        store: new InMemorySessionRevocationStore(),
        role: 'user',
        nowSeconds: NOW,
        required: true,
        production: true,
      }),
      SessionRevocationUnavailableError,
    );
  });

  it('store error or malformed record fails closed, never passes', async () => {
    const broken: SessionRevocationStore = {
      kind: 'durable',
      durable: true,
      getRevokedBeforeSeconds: async () => {
        throw new Error('down');
      },
      revokeSessionsIssuedBefore: async () => NOW,
    };
    await assert.rejects(
      checkSessionRevocation(fresh, { store: broken, role: 'user', nowSeconds: NOW }),
      SessionRevocationUnavailableError,
    );
    const malformed: SessionRevocationStore = {
      ...broken,
      getRevokedBeforeSeconds: async () => 'soon' as unknown as number,
    };
    await assert.rejects(
      checkSessionRevocation(fresh, { store: malformed, role: 'user', nowSeconds: NOW }),
      SessionRevokedError,
    );
  });

  it('owner revocation-checker adapter reports revoked for stale owner auth', async () => {
    const store = new InMemorySessionRevocationStore();
    const checker = makeOwnerRevocationChecker(store, { nowSeconds: NOW });
    const stale = await checker({
      uid: 'owner-uid',
      email: ACADEMY_IDENTITY.soleOwnerEmail,
      emailVerified: true,
      issuedAtSeconds: NOW - 60,
      authTimeSeconds: NOW - 3600,
    });
    assert.equal(stale.revoked, true);
    const ok = await checker({
      uid: 'owner-uid',
      email: ACADEMY_IDENTITY.soleOwnerEmail,
      emailVerified: true,
      issuedAtSeconds: NOW - 60,
      authTimeSeconds: NOW - 120,
    });
    assert.equal(ok.revoked, false);
  });

  it('env policy parses bounded values and requirement flag', () => {
    const p = sessionPolicyFromEnv({
      CLPA_REQUIRE_SESSION_REVOCATION: 'true',
      CLPA_SESSION_CLOCK_SKEW_SECONDS: '30',
      CLPA_OWNER_MAX_AUTH_AGE_SECONDS: '600',
      CLPA_DELEGATED_ADMIN_MAX_AUTH_AGE_SECONDS: '1800',
    });
    assert.equal(p.required, true);
    assert.equal(p.clockSkewSeconds, 30);
    assert.equal(p.maxAuthAgeSecondsByRole.owner, 600);
    assert.equal(p.maxAuthAgeSecondsByRole['delegated-admin'], 1800);
    const bad = sessionPolicyFromEnv({ CLPA_SESSION_CLOCK_SKEW_SECONDS: '9999' });
    assert.equal(bad.clockSkewSeconds, undefined);
    assert.equal(bad.required, false);
  });
});

describe('entitlement gate honours revocation', () => {
  const user = {
    uid: 'user-1',
    email: 'student@example.com',
    emailVerified: true,
    issuedAtSeconds: NOW - 3600,
    authTimeSeconds: NOW - 3600,
  };
  const nowDate = new Date(NOW * 1000);

  it('revoked user cannot resolve even a free entitlement snapshot', async () => {
    const store = new InMemorySessionRevocationStore();
    await store.revokeAllSessions('user-1', NOW - 60);
    await assert.rejects(
      resolveEntitlementForCaller(user, {
        env: { NODE_ENV: 'test' },
        now: nowDate,
        sessionRevocationStore: store,
      }),
      SessionRevokedError,
    );
    await assert.rejects(
      requireEntitlementForCaller(user, 'judgment.search.basic', 0, {
        env: { NODE_ENV: 'test' },
        now: nowDate,
        sessionRevocationStore: store,
      }),
      SessionRevokedError,
    );
  });

  it('fresh user with an unrelated revocation record still resolves free', async () => {
    const store = new InMemorySessionRevocationStore();
    await store.revokeAllSessions('someone-else', NOW - 60);
    const snap = await resolveEntitlementForCaller(
      { ...user, issuedAtSeconds: NOW - 60, authTimeSeconds: NOW - 120 },
      { env: { NODE_ENV: 'test' }, now: nowDate, sessionRevocationStore: store },
    );
    assert.equal(snap.planId, 'free');
  });

  it('revoked owner loses the owner bypass', async () => {
    const store = new InMemorySessionRevocationStore();
    await store.revokeAllSessions('owner-uid', NOW - 60);
    await assert.rejects(
      requireEntitlementForCaller(
        {
          uid: 'owner-uid',
          email: ACADEMY_IDENTITY.soleOwnerEmail,
          emailVerified: true,
          issuedAtSeconds: NOW - 3600,
          authTimeSeconds: NOW - 3600,
        },
        'ai.deep_research',
        10,
        {
          env: { NODE_ENV: 'test', CLPA_OWNER_UID: 'owner-uid' },
          now: nowDate,
          sessionRevocationStore: store,
        },
      ),
      SessionRevokedError,
    );
  });

  it('registered store applies without explicit option; reset clears it', async () => {
    const store = new InMemorySessionRevocationStore();
    await store.revokeAllSessions('user-1', NOW - 60);
    registerSessionRevocationStore(store);
    try {
      await assert.rejects(
        resolveEntitlementForCaller(user, { env: { NODE_ENV: 'test' }, now: nowDate }),
        SessionRevokedError,
      );
    } finally {
      resetSessionRevocationStoreForTests();
    }
    const snap = await resolveEntitlementForCaller(user, {
      env: { NODE_ENV: 'test' },
      now: nowDate,
    });
    assert.equal(snap.planId, 'free');
  });

  it('env-required revocation without a store fails closed 503 in entitlement', async () => {
    resetSessionRevocationStoreForTests();
    await assert.rejects(
      resolveEntitlementForCaller(user, {
        env: { NODE_ENV: 'test', CLPA_REQUIRE_SESSION_REVOCATION: 'true' },
        now: nowDate,
      }),
      SessionRevocationUnavailableError,
    );
  });
});

describe('Firebase token iat/auth_time validation', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  function sign(payload: Record<string, unknown>): string {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const s = crypto.createSign('RSA-SHA256');
    s.update(`${h}.${p}`);
    s.end();
    return `${h}.${p}.${s.sign(privateKey).toString('base64url')}`;
  }
  const base = {
    aud: ACADEMY_IDENTITY.expectedFirebaseProjectId,
    iss: `https://securetoken.google.com/${ACADEMY_IDENTITY.expectedFirebaseProjectId}`,
    sub: 'uid-1',
    email: 'learner@example.com',
    email_verified: true,
    iat: NOW - 60,
    exp: NOW + 3600,
    auth_time: NOW - 120,
  };
  const opts = { nowSeconds: NOW, getPublicKeyByKid: async () => publicKey };

  it('exposes issuedAtSeconds and authTimeSeconds to callers', async () => {
    const v = await verifyFirebaseIdToken(sign(base), opts);
    assert.equal(v.issuedAtSeconds, NOW - 60);
    assert.equal(v.authTimeSeconds, NOW - 120);
  });

  it('rejects malformed auth_time and auth_time after iat', async () => {
    await assert.rejects(verifyFirebaseIdToken(sign({ ...base, auth_time: 'x' }), opts));
    await assert.rejects(
      verifyFirebaseIdToken(sign({ ...base, auth_time: NOW - 10, iat: NOW - 3600 }), opts),
    );
    await assert.rejects(verifyFirebaseIdToken(sign({ ...base, iat: NOW - 60.5 }), opts));
  });
});

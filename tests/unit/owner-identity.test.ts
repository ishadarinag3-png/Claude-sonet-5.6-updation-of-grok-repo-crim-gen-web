import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateOwnerIdentity,
  ownerIdentityConfigFromEnv,
  verifyOwnerIdentity,
  type OwnerIdentityCaller,
} from '../../lib/owner-identity.server';
import { resolveEntitlement } from '../../lib/commercial/entitlements';

const owner: OwnerIdentityCaller = {
  uid: 'owner-uid-1',
  email: 'babbushergill73@gmail.com',
  emailVerified: true,
  authTimeSeconds: 1_700_000_000,
  ownerClaim: true,
  secondFactor: 'phone',
  signInProvider: 'google.com',
};
const now = 1_700_000_600;

describe('owner identity hardening', () => {
  test('production email alone is not owner evidence (fail closed)', () => {
    const r = evaluateOwnerIdentity(owner, { ownerEmail: owner.email }, { production: true, nowSeconds: now });
    assert.equal(r.isOwner, false);
    assert.ok(r.reasons.includes('production-requires-uid-pin-or-owner-claim-config'));
  });

  test('UID pin mismatch denies even with owner email and claim (bypass audit)', () => {
    const r = evaluateOwnerIdentity({ ...owner, uid: 'attacker' },
      { ownerEmail: owner.email, ownerUid: 'owner-uid-1' }, { production: true, nowSeconds: now });
    assert.equal(r.isOwner, false);
    assert.ok(r.reasons.includes('uid-pin-mismatch'));
  });

  test('matching UID pin + claim + MFA passes with evidence flags', () => {
    const r = evaluateOwnerIdentity(owner,
      { ownerEmail: owner.email, ownerUid: 'owner-uid-1', requireOwnerClaim: true, requireMfa: true },
      { production: true, nowSeconds: now });
    assert.equal(r.isOwner, true);
    assert.equal(r.evidence.uidPinned, true); assert.equal(r.evidence.ownerClaim, true); assert.equal(r.evidence.mfa, true);
  });

  test('required claim/MFA absent denies; malformed claim values deny', () => {
    for (const caller of [
      { ...owner, ownerClaim: undefined },
      { ...owner, ownerClaim: 'true' as unknown as boolean },
      { ...owner, secondFactor: undefined },
    ]) {
      const r = evaluateOwnerIdentity(caller,
        { ownerEmail: owner.email, ownerUid: 'owner-uid-1', requireOwnerClaim: true, requireMfa: true },
        { production: true, nowSeconds: now });
      assert.equal(r.isOwner, false);
    }
  });

  test('stale auth_time denies when max age configured; future auth_time denies', () => {
    const cfg = { ownerEmail: owner.email, ownerUid: 'owner-uid-1', maxAuthAgeSeconds: 300 };
    assert.equal(evaluateOwnerIdentity(owner, cfg, { production: true, nowSeconds: now }).isOwner, false);
    assert.ok(evaluateOwnerIdentity({ ...owner, authTimeSeconds: now + 9999 }, cfg,
      { production: true, nowSeconds: now }).reasons.includes('auth-time-in-future'));
  });

  test('revocation required: no checker, revoked, and checker error all fail closed', async () => {
    const cfg = { ownerEmail: owner.email, ownerUid: 'owner-uid-1', requireRevocationCheck: true };
    assert.equal((await verifyOwnerIdentity(owner, cfg, { production: true, nowSeconds: now })).isOwner, false);
    assert.ok((await verifyOwnerIdentity(owner, cfg, { production: true, nowSeconds: now,
      revocationChecker: async () => ({ revoked: true }) })).reasons.includes('token-revoked'));
    assert.ok((await verifyOwnerIdentity(owner, cfg, { production: true, nowSeconds: now,
      revocationChecker: async () => { throw new Error('down'); } })).reasons.includes('revocation-check-failed'));
    const ok = await verifyOwnerIdentity(owner, cfg, { production: true, nowSeconds: now,
      revocationChecker: async () => ({ revoked: false, checkedAtSeconds: now }) });
    assert.equal(ok.isOwner, true);
    assert.equal(ok.evidence.revocationChecked, true);
  });

  test('env config parses pins/flags without exposing values in reasons', () => {
    const cfg = ownerIdentityConfigFromEnv({
      CLPA_OWNER_UID: ' owner-uid-1 ', CLPA_OWNER_REQUIRE_CLAIM: 'true',
      CLPA_OWNER_REQUIRE_MFA: '1', CLPA_OWNER_REQUIRE_REVOCATION_CHECK: 'true',
      CLPA_OWNER_MAX_AUTH_AGE_SECONDS: '900',
    }, owner.email);
    assert.equal(cfg.ownerUid, 'owner-uid-1');
    assert.equal(cfg.requireOwnerClaim, true);
    assert.equal(cfg.requireMfa, true);
    assert.equal(cfg.requireRevocationCheck, true);
    assert.equal(cfg.maxAuthAgeSeconds, 900);
    const bad = ownerIdentityConfigFromEnv({ CLPA_OWNER_MAX_AUTH_AGE_SECONDS: '-5' }, owner.email);
    assert.equal(bad.maxAuthAgeSeconds, undefined);
  });

  test('entitlement owner bypass denied when identity not verified', () => {
    const snap = resolveEntitlement(owner, { ownerEmail: owner.email, ownerIdentityVerified: false });
    assert.equal(snap.isOwner, false);
    assert.equal(snap.planId, 'free');
  });

  test('non-owner email and unverified email never owner', () => {
    const cfg = { ownerEmail: owner.email, ownerUid: 'owner-uid-1' };
    assert.equal(evaluateOwnerIdentity({ ...owner, email: 'x@example.com' }, cfg,
      { production: false, nowSeconds: now }).isOwner, false);
    assert.equal(evaluateOwnerIdentity({ ...owner, emailVerified: false }, cfg,
      { production: false, nowSeconds: now }).isOwner, false);
  });
});

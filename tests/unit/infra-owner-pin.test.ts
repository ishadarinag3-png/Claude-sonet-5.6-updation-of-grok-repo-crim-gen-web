import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOwnerUidPin,
  evaluateOwnerIdentity,
  ownerAssuranceSummary,
  ownerIdentityConfigFromEnv,
  type OwnerIdentityCaller,
} from '../../lib/owner-identity.server';

const owner: OwnerIdentityCaller = {
  uid: 'AbC123xYz_-ownerPin01',
  email: 'babbushergill73@gmail.com',
  emailVerified: true,
  authTimeSeconds: 1_700_000_000,
  ownerClaim: true,
  secondFactor: 'totp',
};
const now = 1_700_000_600;
const prod = { production: true, nowSeconds: now };

describe('owner UID pin classification', () => {
  test('absent, malformed, placeholder and configured are distinct', () => {
    assert.equal(classifyOwnerUidPin(undefined).status, 'absent');
    assert.equal(classifyOwnerUidPin('   ').status, 'absent');
    assert.equal(classifyOwnerUidPin('has space in it').status, 'malformed');
    assert.equal(classifyOwnerUidPin('uid@example.com').status, 'placeholder');
    assert.equal(classifyOwnerUidPin('ab').status, 'malformed');
    assert.equal(classifyOwnerUidPin('x'.repeat(129)).status, 'malformed');
    assert.equal(classifyOwnerUidPin('your-owner-uid').status, 'placeholder');
    assert.equal(classifyOwnerUidPin('CHANGE_ME').status, 'placeholder');
    assert.equal(classifyOwnerUidPin('example-owner-uid').status, 'placeholder');
    assert.equal(classifyOwnerUidPin('<owner-uid>').status, 'placeholder');
    assert.equal(classifyOwnerUidPin('aaaaaaaaaaaa').status, 'placeholder');
    assert.equal(classifyOwnerUidPin(owner.uid).status, 'configured');
    assert.equal(classifyOwnerUidPin('owner-uid-1').status, 'configured');
  });

  test('classification never echoes the configured value', () => {
    const secretish = 'placeholder-value-do-not-echo';
    assert.ok(!JSON.stringify(classifyOwnerUidPin(secretish)).includes(secretish));
  });
});

describe('production owner pin enforcement', () => {
  test('email-only refused in production with typed reason', () => {
    const r = evaluateOwnerIdentity(owner, { ownerEmail: owner.email }, prod);
    assert.equal(r.isOwner, false);
    assert.ok(r.reasons.includes('owner-uid-pin-absent'));
  });

  test('claim-only refused in production: UID pin is required', () => {
    const r = evaluateOwnerIdentity(owner,
      { ownerEmail: owner.email, requireOwnerClaim: true }, prod);
    assert.equal(r.isOwner, false);
    assert.ok(r.reasons.includes('owner-uid-pin-absent'));
  });

  test('malformed and placeholder pins fail closed even if caller uid equals them', () => {
    for (const [pin, reason] of [
      ['bad pin!', 'owner-uid-pin-malformed'],
      ['your-owner-uid', 'owner-uid-pin-placeholder'],
    ] as const) {
      const r = evaluateOwnerIdentity({ ...owner, uid: pin },
        { ownerEmail: owner.email, ownerUid: pin }, prod);
      assert.equal(r.isOwner, false);
      assert.ok(r.reasons.includes(reason), reason);
      assert.equal(r.evidence.uidPinned, false);
      assert.ok(!r.reasons.join(' ').includes(pin));
    }
  });

  test('well-formed matching pin passes; mismatch still denied', () => {
    const cfg = { ownerEmail: owner.email, ownerUid: owner.uid };
    assert.equal(evaluateOwnerIdentity(owner, cfg, prod).isOwner, true);
    const bad = evaluateOwnerIdentity({ ...owner, uid: 'SomeOtherUid123456' }, cfg, prod);
    assert.equal(bad.isOwner, false);
    assert.ok(bad.reasons.includes('uid-pin-mismatch'));
  });

  test('env parser preserves malformed pin for classification instead of dropping it', () => {
    const cfg = ownerIdentityConfigFromEnv({ CLPA_OWNER_UID: ' bad pin! ' }, owner.email);
    assert.equal(classifyOwnerUidPin(cfg.ownerUid).status, 'malformed');
    const r = evaluateOwnerIdentity(owner, cfg, prod);
    assert.ok(r.reasons.includes('owner-uid-pin-malformed'));
  });
});

describe('non-production behaviour preserved, status surfaced', () => {
  test('no pin in development keeps existing email behaviour', () => {
    const r = evaluateOwnerIdentity(owner, { ownerEmail: owner.email },
      { production: false, nowSeconds: now });
    assert.equal(r.isOwner, true);
    assert.equal(r.assurance.pin.status, 'absent');
    assert.equal(r.assurance.pin.required, false);
  });

  test('summary is status/counts only and never echoes UID or email', () => {
    const s = ownerAssuranceSummary(
      { ownerEmail: owner.email, ownerUid: owner.uid }, { production: true });
    const text = JSON.stringify(s);
    assert.ok(!text.includes(owner.uid));
    assert.ok(!text.includes(owner.email));
    assert.equal(s.pin.status, 'configured');
    assert.equal(s.pin.required, true);
    assert.equal(typeof s.counts.gatesUnproven, 'number');
  });
});

describe('MFA / App Check owner-decision flags', () => {
  test('default in production: required but unproven/not-wired, not silently satisfied', () => {
    const s = ownerAssuranceSummary(
      { ownerEmail: owner.email, ownerUid: owner.uid }, { production: true });
    assert.equal(s.mfa.requirement, 'required');
    assert.equal(s.mfa.source, 'default-production');
    assert.equal(s.mfa.proven, false);
    assert.equal(s.appCheck.requirement, 'required');
    assert.equal(s.appCheck.enforcement, 'not-wired');
    assert.equal(s.appCheck.proven, false);
    // Modelled defaults do not fake-block or fake-pass: pin alone still
    // decides, and the summary keeps both gates visibly unproven.
    const r = evaluateOwnerIdentity({ ...owner, secondFactor: undefined },
      { ownerEmail: owner.email, ownerUid: owner.uid }, prod);
    assert.equal(r.isOwner, true);
    assert.equal(r.assurance.mfa.proven, false);
    assert.equal(r.assurance.appCheck.proven, false);
  });

  test('explicit MFA requirement enforces second factor; explicit waiver is recorded', () => {
    const cfg = { ownerEmail: owner.email, ownerUid: owner.uid, requireMfa: true };
    assert.equal(evaluateOwnerIdentity({ ...owner, secondFactor: undefined }, cfg, prod).isOwner, false);
    assert.equal(evaluateOwnerIdentity(owner, cfg, prod).isOwner, true);
    const waived = ownerAssuranceSummary(
      { ownerEmail: owner.email, ownerUid: owner.uid, requireMfa: false }, { production: true });
    assert.equal(waived.mfa.requirement, 'waived-by-owner-decision');
    assert.equal(waived.mfa.source, 'explicit');
  });

  test('explicit App Check requirement fails closed while not wired', () => {
    const r = evaluateOwnerIdentity(owner,
      { ownerEmail: owner.email, ownerUid: owner.uid, requireAppCheck: true }, prod);
    assert.equal(r.isOwner, false);
    assert.ok(r.reasons.includes('app-check-unproven-not-wired'));
  });

  test('env flags are tri-state: absent is undecided, false is explicit waiver', () => {
    const absent = ownerIdentityConfigFromEnv({}, owner.email);
    assert.equal(absent.requireMfa, undefined);
    assert.equal(absent.requireAppCheck, undefined);
    const explicit = ownerIdentityConfigFromEnv(
      { CLPA_OWNER_REQUIRE_MFA: 'false', CLPA_OWNER_REQUIRE_APP_CHECK: 'true' }, owner.email);
    assert.equal(explicit.requireMfa, false);
    assert.equal(explicit.requireAppCheck, true);
  });
});

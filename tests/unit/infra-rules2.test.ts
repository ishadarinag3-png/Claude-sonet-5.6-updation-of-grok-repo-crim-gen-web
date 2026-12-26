import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Static rules invariants (rules are UNDEPLOYED; no emulator proof claimed).
// Emulator needs Java, unavailable locally — these parse rules text only.
const root = process.cwd();
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');

function block(marker: string): string {
  const start = rules.indexOf(marker);
  assert.ok(start >= 0, `missing ${marker}`);
  const open = rules.indexOf('{', start + marker.length);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(start, i + 1);
  }
  throw new Error(`unclosed ${marker}`);
}

describe('infra-rules2: firestore fail-closed invariants', () => {
  it('global default deny, rules_version 2, no wildcard allow-true write', () => {
    assert.match(rules, /rules_version = '2';/);
    assert.match(block('match /{document=**}'), /allow read, write: if false;/);
    // No unconditional write anywhere; only documented public-read lists may be `if true`.
    assert.ok(!/allow (create|update|delete|write)[^;]*:\s*if true/.test(rules));
    const trueAllows = rules.match(/allow [^;:]+: if true;/g) ?? [];
    assert.ok(trueAllows.every((a) => a.startsWith('allow list')), trueAllows.join(','));
  });

  it('every allow write is gated (auth/owner/admin/false), never bare isValidId', () => {
    for (const m of rules.matchAll(/allow (create|update|delete)[^;]*;/g)) {
      assert.match(
        m[0],
        /isSignedIn|isVerifiedUser|isOwner|isAdmin|isBootstrappedOwner|if false/,
        m[0].slice(0, 120),
      );
    }
  });

  it('owner/admin identity is strict: verified email, string-typed, exact match', () => {
    assert.match(block('function isVerifiedUser()'), /email_verified == true/);
    const owner = block('function isBootstrappedOwner()');
    assert.match(owner, /isVerifiedUser\(\)/);
    assert.match(owner, /request\.auth\.token\.email is string/);
    const admin = block('function isAdmin()');
    assert.match(admin, /isVerifiedUser\(\)/);
    // Admin-grant email must be a string before .lower() comparison (no type confusion).
    assert.match(admin, /\.data\.email is string/);
    assert.match(admin, /admins\/\$\(request\.auth\.uid\)/);
  });

  it('private learner/commercial data is owner-only; commercial writes server-only', () => {
    for (const marker of [
      'match /notes/{noteId}',
      'match /progress/{lessonId}',
      'match /practiceAttempts/{attemptId}',
      'match /researchCards/{cardId}',
      'match /readerAlertSubscriptions/{userId}',
    ]) {
      assert.ok(!block(marker).includes('isAdmin()'), marker);
    }
    for (const marker of [
      'match /subscriptions/{subscriptionId}',
      'match /entitlements/{entitlementId}',
      'match /usageLedger/{entryId}',
      'match /usageCounters/{counterId}',
      'match /orgs/{orgId}',
    ]) {
      assert.match(block(marker), /allow create, update, delete: if false;/, marker);
    }
    // Self-grant of admin role / audit tampering stay impossible.
    assert.match(block('match /users/{userId}'), /incoming\(\)\.role == 'student' \|\| isBootstrappedOwner\(\)/);
    assert.match(block('match /admins/{adminUid}'), /allow update: if false;/);
    assert.match(block('match /auditEvents/{eventId}'), /allow update: if false;[\s\S]*allow delete: if false;/);
  });

  it('verified/Level-A claims cannot be self-asserted by non-owner clients', () => {
    // Verified-stage collections are sole-owner write.
    for (const marker of [
      'match /verifiedLegalRecords/{recordId}',
      'match /statutoryMappings/{mappingId}',
      'match /precedentRelationships/{linkId}',
      'match /legalUpdates/{updateId}',
      'match /practiceBulletins/{bulletinId}',
      'match /editorialReviews/{reviewId}',
    ]) {
      assert.match(block(marker), /allow create, update: if isBootstrappedOwner\(\)/, marker);
    }
    assert.match(rules, /value != 'good_law'/);
    // The one user-writable alert rule must reject stuffed claim fields and cap key count,
    // so a client cannot attach verified/levelA/badge/entitlement assertions to its doc.
    const alert = block('function isValidCitationAlertRule(data, ruleId)');
    assert.match(alert, /data\.keys\(\)\.size\(\) <= \d+/);
    for (const key of ['verified', 'officialVerified', 'levelA', 'verificationLevel', 'badge', 'role', 'isAdmin', 'entitlement']) {
      assert.ok(alert.includes(`!('${key}' in data)`), `citationAlertRules must forbid ${key}`);
    }
  });

  it('hidden published plans are not publicly readable (visibility honoured)', () => {
    const plans = block('match /plans/{planId}');
    assert.match(plans, /allow get:[\s\S]*?existing\(\)\.status == 'published' && existing\(\)\.visibility == 'public'/);
    assert.match(plans, /allow list: if \(existing\(\)\.status == 'published' && existing\(\)\.visibility == 'public'\)/);
    assert.ok(!plans.includes('isAdmin()'), 'delegated admins must not price/read plans');
  });

  it('field validation: validators bound types/sizes and updates pin immutable fields', () => {
    const validators = [...rules.matchAll(/function (isValid\w+)\(/g)].map((m) => m[1]);
    assert.ok(validators.length >= 25, validators.join(','));
    // Core (pre-Phase-41) validators use strict key allowlists.
    assert.ok((rules.match(/keys\(\)\.hasOnly\(/g) ?? []).length >= 20);
    assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
    assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
    assert.match(block('function isValidId(id)'), /id\.size\(\) <= 128/);
  });

  it('storage is fail-closed: deny-all storage.rules wired in firebase.json', () => {
    const storagePath = path.join(root, 'storage.rules');
    assert.ok(fs.existsSync(storagePath), 'storage.rules must exist (deny-all until designed)');
    const storage = fs.readFileSync(storagePath, 'utf8');
    assert.match(storage, /service firebase\.storage/);
    assert.match(storage, /match \/\{allPaths=\*\*\} \{\s*allow read, write: if false;/);
    assert.ok(!/allow [^;:]+: if true/.test(storage));
    const firebase = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
    assert.equal(firebase.storage?.rules, 'storage.rules');
    assert.equal(firebase.firestore?.rules, 'firestore.rules');
  });
});

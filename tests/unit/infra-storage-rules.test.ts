import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Locks the deny-all Storage rules, their loopback emulator wiring and the
// fail-closed CI step shape. This proves shape only: behavioural proof still
// requires a green GitHub emulator run at the exact head (the local VM has
// no Java for the storage rules runtime). Rules stay undeployed either way.
const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const storageRules = read('storage.rules');
const ci = read('.github/workflows/clpav4-quality.yml');
const suite = read('tests/storage-rules/rules.test.mjs');

function ciStep(name: string): string {
  const start = ci.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `missing CI step: ${name}`);
  const rest = ci.slice(start + 1);
  const next = rest.search(/\n {6}- (?:name|uses):/);
  return next >= 0 ? rest.slice(0, next) : rest;
}

describe('infra-storage-rules: deny-all invariants and emulator CI', () => {
  it('storage.rules is a single deny-all allow with no identity exception', () => {
    assert.match(storageRules, /rules_version = '2';/);
    assert.match(storageRules, /service firebase\.storage \{/);
    assert.match(storageRules, /match \/b\/\{bucket\}\/o \{/);
    assert.match(storageRules, /match \/\{allPaths=\*\*\} \{\s*allow read, write: if false;\s*\}/);
    // Exactly one allow statement in the whole file, and it denies: no
    // request.auth / owner / if-true carve-out can creep in unreviewed.
    const allows = storageRules.match(/allow [^;]+;/g) ?? [];
    assert.deepEqual(allows, ['allow read, write: if false;']);
    assert.doesNotMatch(storageRules, /request\.auth|if true/);
  });

  it('firebase.json wires storage.rules to a loopback-only storage emulator', () => {
    const firebase = JSON.parse(read('firebase.json'));
    assert.equal(firebase.storage?.rules, 'storage.rules');
    assert.equal(firebase.firestore?.rules, 'firestore.rules');
    assert.deepEqual(firebase.emulators?.storage, { host: '127.0.0.1', port: 19199 });
    assert.deepEqual(firebase.emulators?.firestore, { host: '127.0.0.1', port: 18080 });
    assert.equal(firebase.emulators?.ui?.enabled, false);
  });

  it('CI runs the storage suite on the demo project, fail-closed, never deploying', () => {
    const step = ciStep('Deny-all Storage rules behavioural tests (emulator, demo project)');
    assert.match(step, /timeout-minutes: 8/);
    // Java absence fails the step; it never skips silently.
    assert.match(step, /test -n "\$\{JAVA_HOME_21_X64:-\}" \|\| \{ echo .*failing closed"; exit 1; \}/);
    assert.match(step, /test -s storage\.rules && test -s tests\/storage-rules\/rules\.test\.mjs/);
    assert.match(
      step,
      /emulators:exec --project demo-clpa-storage --only storage --non-interactive "node --test tests\/storage-rules\/rules\.test\.mjs"/,
    );
    // Parsed summary required: pass>0, fail=0, skipped=0 (storage-scoped vars,
    // so this cannot be satisfied by the Firestore rules step's summary).
    assert.match(step, /storage_pass_count.*-gt 0/);
    assert.match(step, /test "\$storage_fail_count" = 0 && test "\$storage_skipped_count" = 0/);
    assert.doesNotMatch(step, /continue-on-error|firebase deploy|\|\| true/);
    // The only project this step may touch is the demo project.
    for (const m of step.matchAll(/--project (\S+)/g)) {
      assert.ok(m[1].startsWith('demo-'), `non-demo project ${m[1]}`);
    }
  });

  it('emulator suite is dependency-free REST with admin positive controls', () => {
    const imports = [...suite.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    assert.deepEqual(imports.sort(), ['node:assert/strict', 'node:test']);
    // Refuses anything but a loopback emulator: can never hit a real bucket.
    assert.match(suite, /FIREBASE_STORAGE_EMULATOR_HOST/);
    assert.match(suite, /\^127\\\.0\\\.0\\\.1:\\d\+\$/);
    // Admin seed/read/list/delete controls prove ruleset loaded + objects exist,
    // so caller 403s are rules denial, not 404/no-ruleset masking.
    assert.match(suite, /Bearer owner/);
    assert.match(suite, /positive control: admin can read and list/);
    assert.match(suite, /cleanup control: admin delete succeeds/);
    assert.match(suite, /Permission denied\. No \$\{permission\} permission\./);
  });

  it('emulator suite denies unauthenticated and authenticated read/list/write/delete', () => {
    for (const needle of [
      "'unauthenticated'",
      "'authenticated learner'",
      "'authenticated owner-email'",
      'read denied: unauthenticated and authenticated',
      'list denied: unauthenticated and authenticated',
      'write denied: create and overwrite',
      'metadata update and delete denied',
      // Denied writes/deletes are verified not to have landed, not just 403s.
      'denied create must not create the object',
      'denied overwrite must not change seeded content',
      'denied delete/update must leave the object in place',
    ]) assert.ok(suite.includes(needle), needle);
    // Authenticated identity is a real emulator token shape (user_id claim
    // maps to request.auth.uid), not a missing/garbage header.
    assert.match(suite, /user_id: uid/);
    assert.match(suite, /email_verified: true/);
  });
});

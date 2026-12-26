// Deny-all Storage rules behavioural tests (emulator only, demo project).
//
// storage.rules is UNDEPLOYED and fail-closed: the app has no client uploads,
// so every read/write must be denied until an owner-approved storage design
// exists. This suite proves that behaviour against the real rules file loaded
// by firebase-tools from the root firebase.json (storage.rules), via the
// Storage emulator REST API only — no extra dependencies.
//
// Run (CI / any host with Java 21+ for the storage rules runtime):
//   firebase emulators:exec --project demo-clpa-storage --only storage \
//     "node --test tests/storage-rules/rules.test.mjs"
// emulators:exec sets FIREBASE_STORAGE_EMULATOR_HOST; this suite refuses to
// run against anything but a loopback emulator, so it can never touch a real
// bucket. Rules are loaded read-only and never deployed by this suite.
//
// Positive controls matter: a 403 alone could mean "no ruleset loaded" or a
// missing bucket/object. The admin seed (`Bearer owner`, the emulator's
// documented rules-bypass credential) must succeed first — the emulator
// returns 403 for every request, admin included, when no ruleset is loaded —
// and admin read/list must see the seeded objects. Only then do 403s for
// unauthenticated/authenticated callers prove the deny-all rules, and the
// final admin delete proves delete denial was rules, not a broken endpoint.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const PROJECT_ID = 'demo-clpa-storage';
const BUCKET = 'demo-clpa-storage.appspot.com';
const SEEDED = 'seeded/secret.txt';
const SEEDED_NESTED = 'seeded/nested/deep/secret.txt';
const SECRET = 'clpa-storage-rules-fixture-do-not-leak';

const emulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '';
assert.match(
  emulatorHost,
  /^127\.0\.0\.1:\d+$/,
  `FIREBASE_STORAGE_EMULATOR_HOST must be a loopback emulator (got "${emulatorHost}"); ` +
    'run via firebase emulators:exec --only storage, never against a real bucket',
);
const BASE = `http://${emulatorHost}/v0/b/${BUCKET}/o`;

// Emulator auth tokens are decoded (not signature-verified) by the storage
// rules runtime, which maps the `user_id` claim to request.auth.uid — the
// same unsigned-token shape @firebase/rules-unit-testing mints. Deny-all
// rules must reject these identities exactly like unauthenticated callers,
// including a verified owner-email identity: there is no storage exception.
function authToken(uid, email) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'none', typ: 'JWT' });
  const payload = encode({
    user_id: uid,
    sub: uid,
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    email,
    email_verified: true,
    firebase: { identities: { email: [email] }, sign_in_provider: 'password' },
  });
  return `${header}.${payload}.`;
}

const ADMIN = { authorization: 'Bearer owner' };
const CALLERS = [
  ['unauthenticated', {}],
  ['authenticated learner', { authorization: `Bearer ${authToken('learnerUid', 'learner@example.com')}` }],
  ['authenticated owner-email', { authorization: `Bearer ${authToken('ownerUid', 'babbushergill73@gmail.com')}` }],
];

async function request(path, { method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(BASE + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers,
    ...(body !== undefined ? { body } : {}),
  });
  return { status: response.status, text: await response.text() };
}

const objectPath = (name, query = '') => `/${encodeURIComponent(name)}${query}`;
const uploadPath = (name) => `?name=${encodeURIComponent(name)}`;

async function assertDenied(label, promise, permission) {
  const { status, text } = await promise;
  assert.equal(status, 403, `${label}: expected 403, got ${status}: ${text}`);
  // Rules denial, not "no ruleset loaded" (different message) or 404 masking.
  assert.ok(
    text.includes(`Permission denied. No ${permission} permission.`),
    `${label}: expected rules denial for ${permission}, got: ${text}`,
  );
  assert.ok(!text.includes(SECRET), `${label}: denied response leaked object content`);
}

before(async () => {
  for (const name of [SEEDED, SEEDED_NESTED]) {
    const seed = await request(uploadPath(name), {
      method: 'POST',
      headers: { ...ADMIN, 'content-type': 'text/plain' },
      body: SECRET,
    });
    assert.equal(
      seed.status,
      200,
      `admin seed of ${name} must succeed (proves ruleset loaded + bucket writable by admin): ` +
        `${seed.status} ${seed.text}`,
    );
    assert.equal(JSON.parse(seed.text).name, name);
  }
});

test('positive control: admin can read and list the seeded objects', async () => {
  const metadata = await request(objectPath(SEEDED), { headers: ADMIN });
  assert.equal(metadata.status, 200, metadata.text);
  assert.equal(JSON.parse(metadata.text).bucket, BUCKET);

  const media = await request(objectPath(SEEDED, '?alt=media'), { headers: ADMIN });
  assert.equal(media.status, 200, media.text);
  assert.equal(media.text, SECRET);

  const list = await request('', { headers: ADMIN });
  assert.equal(list.status, 200, list.text);
  const names = (JSON.parse(list.text).items ?? []).map((item) => item.name);
  assert.ok(names.includes(SEEDED) && names.includes(SEEDED_NESTED), `admin list: ${names}`);
});

test('read denied: unauthenticated and authenticated, metadata and media, nested path', async () => {
  for (const [label, headers] of CALLERS) {
    await assertDenied(`${label} metadata read`, request(objectPath(SEEDED), { headers }), 'READ');
    await assertDenied(`${label} media read`, request(objectPath(SEEDED, '?alt=media'), { headers }), 'READ');
    await assertDenied(`${label} nested read`, request(objectPath(SEEDED_NESTED), { headers }), 'READ');
  }
});

test('list denied: unauthenticated and authenticated, root and prefix', async () => {
  for (const [label, headers] of CALLERS) {
    await assertDenied(`${label} root list`, request('', { headers }), 'LIST');
    await assertDenied(
      `${label} prefix list`,
      request(`?prefix=${encodeURIComponent('seeded/')}`, { headers }),
      'LIST',
    );
  }
});

test('write denied: create and overwrite, unauthenticated and authenticated', async () => {
  for (const [label, headers] of CALLERS) {
    await assertDenied(
      `${label} create`,
      request(uploadPath('attacker/new.txt'), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'text/plain' },
        body: 'attacker content',
      }),
      'WRITE',
    );
    await assertDenied(
      `${label} overwrite seeded`,
      request(uploadPath(SEEDED), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'text/plain' },
        body: 'tampered content',
      }),
      'WRITE',
    );
  }
  // Denied writes really did not land: no new object, seeded content intact.
  const created = await request(objectPath('attacker/new.txt'), { headers: ADMIN });
  assert.equal(created.status, 404, `denied create must not create the object: ${created.text}`);
  const media = await request(objectPath(SEEDED, '?alt=media'), { headers: ADMIN });
  assert.equal(media.text, SECRET, 'denied overwrite must not change seeded content');
});

test('metadata update and delete denied: unauthenticated and authenticated', async () => {
  for (const [label, headers] of CALLERS) {
    await assertDenied(
      `${label} metadata update`,
      request(objectPath(SEEDED), {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ contentType: 'text/html' }),
      }),
      'WRITE',
    );
    await assertDenied(
      `${label} delete`,
      request(objectPath(SEEDED), { method: 'DELETE', headers }),
      'WRITE',
    );
    await assertDenied(
      `${label} nested delete`,
      request(objectPath(SEEDED_NESTED), { method: 'DELETE', headers }),
      'WRITE',
    );
  }
  const metadata = await request(objectPath(SEEDED), { headers: ADMIN });
  assert.equal(metadata.status, 200, 'denied delete/update must leave the object in place');
  assert.equal(JSON.parse(metadata.text).contentType, 'text/plain');
});

test('cleanup control: admin delete succeeds, then object is gone', async () => {
  for (const name of [SEEDED, SEEDED_NESTED]) {
    const deleted = await request(objectPath(name), { method: 'DELETE', headers: ADMIN });
    assert.ok([200, 204].includes(deleted.status), `admin delete ${name}: ${deleted.status} ${deleted.text}`);
    const after = await request(objectPath(name), { headers: ADMIN });
    assert.equal(after.status, 404, `admin read after delete ${name}: ${after.status} ${after.text}`);
  }
});

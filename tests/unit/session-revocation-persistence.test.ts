import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CasSessionRevocationStore,
  InMemorySessionRevocationCasBackend,
  buildSessionRevocationEnvelope,
  parseSessionRevocationEnvelope,
  registerCasSessionRevocationStore,
  sessionRevocationGlobalKey,
  sessionRevocationUidKey,
  type SessionRevocationCasBackend,
  type SessionRevocationEnvelope,
} from '../../lib/session-revocation-persistence.server';
import {
  SessionRevocationUnavailableError,
  SessionRevokedError,
  checkSessionRevocation,
  getSessionRevocationStore,
  resetSessionRevocationStoreForTests,
} from '../../lib/session-revocation.server';

const NOW = 1_800_000_000;
const UID = 'user-secret-uid-1';

function makeStore(backend: SessionRevocationCasBackend = new InMemorySessionRevocationCasBackend()) {
  return { backend, store: new CasSessionRevocationStore(backend, { nowSeconds: NOW }) };
}

/** Same in-memory mechanics, but declaring itself durable (adapter stand-in). */
function durableBackend(inner = new InMemorySessionRevocationCasBackend()): SessionRevocationCasBackend {
  return {
    kind: 'durable',
    durable: true,
    read: (key) => inner.read(key),
    compareAndSwap: (key, expected, next) => inner.compareAndSwap(key, expected, next),
  };
}

async function assertUnavailable(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof SessionRevocationUnavailableError, `expected unavailable, got ${String(error)}`);
    assert.equal((error as SessionRevocationUnavailableError).status, 503);
    assert.ok(!error.message.includes(UID), 'error must not echo the uid');
    return error;
  }
  assert.fail('expected SessionRevocationUnavailableError');
}

describe('CAS session-revocation persistence (per-uid)', () => {
  it('no record reads as null; revoke round-trips and survives a new wrapper instance', async () => {
    const { backend, store } = makeStore();
    assert.equal(await store.getRevokedBeforeSeconds(UID), null);
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 100), NOW - 100);
    assert.equal(await store.getRevokedBeforeSeconds(UID), NOW - 100);
    assert.equal(await store.getRevokedBeforeSeconds('someone-else'), null);
    // Simulated restart: fresh wrapper over the same backend sees the watermark.
    const restarted = new CasSessionRevocationStore(backend, { nowSeconds: NOW });
    assert.equal(await restarted.getRevokedBeforeSeconds(UID), NOW - 100);
  });

  it('stored record and key contain no raw uid', async () => {
    const { backend, store } = makeStore();
    await store.revokeSessionsIssuedBefore(UID, NOW - 100);
    const key = sessionRevocationUidKey(UID);
    assert.ok(!key.includes(UID));
    const raw = await backend.read(key);
    assert.ok(raw !== null);
    assert.ok(!JSON.stringify(raw).includes(UID));
    const envelope = parseSessionRevocationEnvelope(raw);
    assert.equal(envelope.scope, 'uid');
    assert.equal(envelope.version, 1);
    assert.equal(envelope.revokedBeforeSeconds, NOW - 100);
  });

  it('watermark is monotonic: smaller/equal revocations never move it backwards or rewrite', async () => {
    const { backend, store } = makeStore();
    await store.revokeSessionsIssuedBefore(UID, NOW - 100);
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 500), NOW - 100);
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 100), NOW - 100);
    const raw = parseSessionRevocationEnvelope(await backend.read(sessionRevocationUidKey(UID)));
    assert.equal(raw.version, 1, 'no-op revocation must not bump the CAS version');
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 50), NOW - 50);
    const next = parseSessionRevocationEnvelope(await backend.read(sessionRevocationUidKey(UID)));
    assert.equal(next.version, 2);
  });

  it('revokeAllSessions kills tokens from the current second too (now + 1)', async () => {
    const { store } = makeStore();
    assert.equal(await store.revokeAllSessions(UID, NOW), NOW + 1);
    assert.equal(await store.getRevokedBeforeSeconds(UID), NOW + 1);
  });

  it('invalid uid/timestamp rejected and nothing is written', async () => {
    const { backend, store } = makeStore();
    await assertUnavailable(store.getRevokedBeforeSeconds(''));
    await assertUnavailable(store.revokeSessionsIssuedBefore('x'.repeat(129), NOW));
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, 0));
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 0.5));
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, Number.NaN));
    // A millisecond timestamp passed as seconds would brick the account
    // forever (monotonic), so far-future watermarks are refused.
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW * 1000));
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW + 10_000));
    assert.equal(await backend.read(sessionRevocationUidKey(UID)), null);
  });
});

describe('CAS session-revocation persistence (global watermark)', () => {
  it('global revocation applies to every uid; higher per-uid watermark wins', async () => {
    const { store } = makeStore();
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), null);
    assert.equal(await store.revokeAllUsersSessionsIssuedBefore(NOW - 200), NOW - 200);
    assert.equal(await store.getGlobalRevokedBeforeSeconds(), NOW - 200);
    assert.equal(await store.getRevokedBeforeSeconds(UID), NOW - 200);
    assert.equal(await store.getRevokedBeforeSeconds('anyone'), NOW - 200);
    // Per-uid revoke below the global floor still records per-uid, but the
    // effective watermark reported is the global floor.
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 300), NOW - 200);
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 10), NOW - 10);
    assert.equal(await store.getRevokedBeforeSeconds('anyone'), NOW - 200);
  });

  it('global watermark is monotonic and revokeAllUsersSessions uses now + 1', async () => {
    const { backend, store } = makeStore();
    assert.equal(await store.revokeAllUsersSessions(NOW), NOW + 1);
    assert.equal(await store.revokeAllUsersSessionsIssuedBefore(NOW - 999), NOW + 1);
    const raw = parseSessionRevocationEnvelope(await backend.read(sessionRevocationGlobalKey()));
    assert.equal(raw.scope, 'global');
    assert.equal(raw.uidHash, null);
    assert.equal(raw.version, 1);
  });
});

describe('CAS conflicts', () => {
  it('conflict with a higher concurrent watermark: retry observes it, never un-revokes', async () => {
    const inner = new InMemorySessionRevocationCasBackend();
    let sabotaged = false;
    const backend: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: (key) => inner.read(key),
      compareAndSwap: async (key, expected, next) => {
        if (!sabotaged) {
          sabotaged = true;
          // Concurrent instance commits a higher watermark first.
          const competing = buildSessionRevocationEnvelope({
            scope: 'uid',
            uidHash: next.uidHash,
            revokedBeforeSeconds: NOW - 10,
            version: 1,
            updatedAtSeconds: NOW,
          });
          await inner.compareAndSwap(key, null, competing);
          return false;
        }
        return inner.compareAndSwap(key, expected, next);
      },
    };
    const store = new CasSessionRevocationStore(backend, { nowSeconds: NOW });
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 100), NOW - 10);
    assert.equal(await store.getRevokedBeforeSeconds(UID), NOW - 10);
  });

  it('conflict then success: retry re-reads and commits the higher requested watermark', async () => {
    const inner = new InMemorySessionRevocationCasBackend();
    let sabotaged = false;
    const backend: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: (key) => inner.read(key),
      compareAndSwap: async (key, expected, next) => {
        if (!sabotaged) {
          sabotaged = true;
          const competing = buildSessionRevocationEnvelope({
            scope: 'uid',
            uidHash: next.uidHash,
            revokedBeforeSeconds: NOW - 500,
            version: 1,
            updatedAtSeconds: NOW,
          });
          await inner.compareAndSwap(key, null, competing);
          return false;
        }
        return inner.compareAndSwap(key, expected, next);
      },
    };
    const store = new CasSessionRevocationStore(backend, { nowSeconds: NOW });
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 100), NOW - 100);
    const raw = parseSessionRevocationEnvelope(await inner.read(sessionRevocationUidKey(UID)));
    assert.equal(raw.version, 2);
    assert.equal(raw.revokedBeforeSeconds, NOW - 100);
  });

  it('persistent CAS conflict fails closed after bounded attempts, writing nothing', async () => {
    let attempts = 0;
    const backend: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: false,
      read: async () => null,
      compareAndSwap: async () => {
        attempts += 1;
        return false;
      },
    };
    const store = new CasSessionRevocationStore(backend, { nowSeconds: NOW, maxAttempts: 3 });
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 100));
    assert.equal(attempts, 3);
  });
});

describe('corruption and backend failure fail closed', () => {
  async function seededStore(raw: unknown) {
    const backend = new InMemorySessionRevocationCasBackend();
    backend.seedRawForTests(sessionRevocationUidKey(UID), raw);
    return new CasSessionRevocationStore(backend, { nowSeconds: NOW });
  }

  function validEnvelope(): SessionRevocationEnvelope {
    return buildSessionRevocationEnvelope({
      scope: 'uid',
      uidHash: sessionRevocationUidKey(UID).split(':').pop() as string,
      revokedBeforeSeconds: NOW - 100,
      version: 1,
      updatedAtSeconds: NOW,
    });
  }

  it('checksum tampering, wrong schema, and structural corruption are refused', async () => {
    const good = validEnvelope();
    const cases: unknown[] = [
      { ...good, revokedBeforeSeconds: NOW - 1 }, // checksum now stale
      { ...good, checksum: '0'.repeat(64) },
      { ...good, schemaVersion: 2 },
      { ...good, version: 0 },
      { ...good, revokedBeforeSeconds: 0 },
      { ...good, revokedBeforeSeconds: NOW - 0.5 },
      { ...good, extraField: 'smuggled' },
      'not-an-object',
      42,
      [],
    ];
    for (const raw of cases) {
      const store = await seededStore(raw);
      await assertUnavailable(store.getRevokedBeforeSeconds(UID));
      await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 10));
    }
  });

  it('a record belonging to another uid or the global scope under a uid key is refused', async () => {
    const other = buildSessionRevocationEnvelope({
      scope: 'uid',
      uidHash: sessionRevocationUidKey('other-user').split(':').pop() as string,
      revokedBeforeSeconds: NOW - 100,
      version: 1,
      updatedAtSeconds: NOW,
    });
    await assertUnavailable((await seededStore(other)).getRevokedBeforeSeconds(UID));
    const global = buildSessionRevocationEnvelope({
      scope: 'global',
      uidHash: null,
      revokedBeforeSeconds: NOW - 100,
      version: 1,
      updatedAtSeconds: NOW,
    });
    await assertUnavailable((await seededStore(global)).getRevokedBeforeSeconds(UID));
  });

  it('corrupt global record fails closed even when the per-uid record is fine', async () => {
    const backend = new InMemorySessionRevocationCasBackend();
    const store = new CasSessionRevocationStore(backend, { nowSeconds: NOW });
    await store.revokeSessionsIssuedBefore(UID, NOW - 100);
    backend.seedRawForTests(sessionRevocationGlobalKey(), { bogus: true });
    await assertUnavailable(store.getRevokedBeforeSeconds(UID));
  });

  it('backend read/write errors become 503 without leaking backend error text', async () => {
    const throwing: SessionRevocationCasBackend = {
      kind: 'durable',
      durable: true,
      read: async () => {
        throw new Error(`backend exploded for ${UID} with credential hunter2`);
      },
      compareAndSwap: async () => {
        throw new Error(`backend exploded for ${UID} with credential hunter2`);
      },
    };
    const store = new CasSessionRevocationStore(throwing, { nowSeconds: NOW });
    const readError = await assertUnavailable(store.getRevokedBeforeSeconds(UID));
    assert.ok(!readError.message.includes('hunter2'));
    const writeError = await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 10));
    assert.ok(!writeError.message.includes('hunter2'));
  });
});

describe('construction guards', () => {
  it('missing or malformed backend is refused at construction (no silent fallback)', () => {
    for (const bad of [undefined, null, {}, { read: async () => null }]) {
      assert.throws(
        () => new CasSessionRevocationStore(bad as never, { nowSeconds: NOW }),
        SessionRevocationUnavailableError,
      );
    }
  });

  it('kind/durable mismatch is refused', () => {
    const inner = new InMemorySessionRevocationCasBackend();
    const lying: SessionRevocationCasBackend = {
      kind: 'in-memory',
      durable: true,
      read: (key) => inner.read(key),
      compareAndSwap: (key, expected, next) => inner.compareAndSwap(key, expected, next),
    };
    assert.throws(
      () => new CasSessionRevocationStore(lying, { nowSeconds: NOW }),
      SessionRevocationUnavailableError,
    );
  });

  it('production refuses a non-durable backend; a durable backend is accepted', async () => {
    assert.throws(
      () =>
        new CasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
          nowSeconds: NOW,
          env: { NODE_ENV: 'production' },
        }),
      SessionRevocationUnavailableError,
    );
    const store = new CasSessionRevocationStore(durableBackend(), {
      nowSeconds: NOW,
      env: { NODE_ENV: 'production' },
    });
    assert.equal(store.kind, 'durable');
    assert.equal(store.durable, true);
    assert.equal(await store.revokeSessionsIssuedBefore(UID, NOW - 10), NOW - 10);
  });

  it('in-memory backend stays explicitly non-durable outside production', () => {
    const { store } = makeStore();
    assert.equal(store.kind, 'in-memory');
    assert.equal(store.durable, false);
  });

  it('invalid injected clock fails closed instead of writing an unparseable record', async () => {
    const backend = new InMemorySessionRevocationCasBackend();
    const store = new CasSessionRevocationStore(backend, { nowSeconds: Number.NaN });
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 10));
    assert.equal(await backend.read(sessionRevocationUidKey(UID)), null);
  });

  it('CAS version exhaustion fails closed without overwriting', async () => {
    const backend = new InMemorySessionRevocationCasBackend();
    backend.seedRawForTests(
      sessionRevocationUidKey(UID),
      buildSessionRevocationEnvelope({
        scope: 'uid',
        uidHash: sessionRevocationUidKey(UID).split(':').pop() as string,
        revokedBeforeSeconds: NOW - 500,
        version: Number.MAX_SAFE_INTEGER,
        updatedAtSeconds: NOW,
      }),
    );
    const store = new CasSessionRevocationStore(backend, { nowSeconds: NOW });
    await assertUnavailable(store.revokeSessionsIssuedBefore(UID, NOW - 10));
    assert.equal(await store.getRevokedBeforeSeconds(UID), NOW - 500);
  });

  it('invalid maxAttempts is refused', () => {
    for (const maxAttempts of [0, -1, 1.5, 10_000]) {
      assert.throws(
        () =>
          new CasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
            nowSeconds: NOW,
            maxAttempts,
          }),
        SessionRevocationUnavailableError,
      );
    }
  });
});

describe('wiring into checkSessionRevocation / registry', () => {
  it('revoked token denied, fresh token passes, through the CAS store', async () => {
    const { store } = makeStore();
    await store.revokeSessionsIssuedBefore(UID, NOW - 100);
    await assert.rejects(
      checkSessionRevocation(
        { uid: UID, issuedAtSeconds: NOW - 10, authTimeSeconds: NOW - 200 },
        { store, role: 'user', nowSeconds: NOW, required: true },
      ),
      SessionRevokedError,
    );
    const ok = await checkSessionRevocation(
      { uid: UID, issuedAtSeconds: NOW - 10, authTimeSeconds: NOW - 50 },
      { store, role: 'user', nowSeconds: NOW, required: true },
    );
    assert.equal(ok.checked, true);
  });

  it('required in production: in-memory backend 503s, durable backend checks', async () => {
    const { store: memoryStore } = makeStore();
    await assertUnavailable(
      checkSessionRevocation(
        { uid: UID, issuedAtSeconds: NOW - 10, authTimeSeconds: NOW - 20 },
        { store: memoryStore, role: 'user', nowSeconds: NOW, required: true, production: true },
      ),
    );
    const durableStore = new CasSessionRevocationStore(durableBackend(), { nowSeconds: NOW });
    const ok = await checkSessionRevocation(
      { uid: UID, issuedAtSeconds: NOW - 10, authTimeSeconds: NOW - 20 },
      { store: durableStore, role: 'user', nowSeconds: NOW, required: true, production: true },
    );
    assert.equal(ok.checked, true);
  });

  it('register helper wires the registry; failed construction leaves it untouched', async () => {
    resetSessionRevocationStoreForTests();
    try {
      assert.throws(
        () => registerCasSessionRevocationStore(undefined as never, { nowSeconds: NOW }),
        SessionRevocationUnavailableError,
      );
      assert.equal(getSessionRevocationStore(), undefined);
      const store = registerCasSessionRevocationStore(new InMemorySessionRevocationCasBackend(), {
        nowSeconds: NOW,
      });
      assert.equal(getSessionRevocationStore(), store);
      await store.revokeAllUsersSessionsIssuedBefore(NOW - 100);
      await assert.rejects(
        checkSessionRevocation(
          { uid: 'anyone', issuedAtSeconds: NOW - 200, authTimeSeconds: NOW - 200 },
          { role: 'user', nowSeconds: NOW, required: true },
        ),
        SessionRevokedError,
      );
    } finally {
      resetSessionRevocationStoreForTests();
    }
  });
});

describe('envelope build/parse', () => {
  it('round-trips and rejects tampering', () => {
    const envelope = buildSessionRevocationEnvelope({
      scope: 'global',
      uidHash: null,
      revokedBeforeSeconds: NOW - 100,
      version: 3,
      updatedAtSeconds: NOW,
    });
    assert.deepEqual(parseSessionRevocationEnvelope(structuredClone(envelope)), envelope);
    assert.throws(
      () => parseSessionRevocationEnvelope({ ...envelope, version: 4 }),
      SessionRevocationUnavailableError,
    );
    assert.throws(() => parseSessionRevocationEnvelope(null), SessionRevocationUnavailableError);
  });
});

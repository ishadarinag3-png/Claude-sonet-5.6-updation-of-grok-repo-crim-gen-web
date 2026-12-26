import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { authHeaders, gatedRequestMessage, jsonAuthHeaders } from '../../lib/client-auth';
import {
  OperationType,
  SOLE_OWNER_EMAIL,
  handleFirestoreError,
  isSoleOwnerUser,
} from '../../lib/firebase';
import {
  addAuditEventToBatch,
  commitAtomicAdminWrite,
  ensureParentCourseDoc,
  formatFirestoreTimestamp,
} from '../../lib/admin-firestore';
import { publicFirestoreClient } from '../../lib/public-firestore-client';
import { academyFirebaseClient } from '../../lib/academy-firebase-client';

const as = <T,>(v: unknown): T => v as T;

describe('client-auth fail-closed residuals', () => {
  it('rejects blank, whitespace, non-string and header-unsafe tokens', async () => {
    for (const token of ['', '   ', 'tok en', 'tok\r\nX-Injected: 1', null, 42, {}, ['tok']]) {
      const user = { getIdToken: async () => token };
      assert.deepEqual(await authHeaders(as(user)), {}, JSON.stringify(token));
    }
    assert.deepEqual(
      await jsonAuthHeaders(as({ getIdToken: async () => '  ' })),
      { 'Content-Type': 'application/json' }
    );
    // Valid token behaviour preserved (surrounding whitespace trimmed).
    assert.deepEqual(await authHeaders({ getIdToken: async () => ' tok123 ' }), {
      Authorization: 'Bearer tok123',
    });
  });

  it('rejects malformed user declarations and throwing getIdToken getters', async () => {
    for (const bad of ['user', 42, [], { getIdToken: 'tok' }, { getIdToken: null }]) {
      assert.deepEqual(await authHeaders(as(bad)), {});
    }
    const throwing = {};
    Object.defineProperty(throwing, 'getIdToken', {
      get() { throw new Error('boom'); },
    });
    assert.deepEqual(await authHeaders(as(throwing)), {});
    // Prototype-carried getIdToken (Firebase User class) still works.
    class FakeUser { async getIdToken() { return 'proto-tok'; } }
    assert.deepEqual(await authHeaders(new FakeUser()), {
      Authorization: 'Bearer proto-tok',
    });
  });

  it('gatedRequestMessage ignores bogus/array/prototype/throwing code declarations', () => {
    const owner = /Access is restricted/;
    const upgrade = /not included in your current plan/;
    assert.match(gatedRequestMessage(403, { code: 'ENTITLEMENT_REQUIRED' }) ?? '', upgrade);
    // Non-string code whose toString claims entitlement must not be trusted.
    assert.match(
      gatedRequestMessage(403, { code: { toString: () => 'ENTITLEMENT_REQUIRED' } }) ?? '',
      owner
    );
    // Array payload carrying a code property is not a server payload record.
    const arr: unknown[] = [];
    (arr as { code?: string }).code = 'ENTITLEMENT_REQUIRED';
    assert.match(gatedRequestMessage(403, arr) ?? '', owner);
    // Prototype-carried code is not an own server declaration.
    assert.match(
      gatedRequestMessage(403, Object.create({ code: 'INSUFFICIENT_CREDITS' })) ?? '',
      owner
    );
    // Throwing code getter must not propagate; fail to the owner message.
    const throwing = {};
    Object.defineProperty(throwing, 'code', { get() { throw new Error('boom'); } });
    assert.match(gatedRequestMessage(403, throwing) ?? '', owner);
    // Flipping code getter read once: first read decides.
    let reads = 0;
    const flipping = {};
    Object.defineProperty(flipping, 'code', {
      get() { reads += 1; return reads === 1 ? 'ENTITLEMENT_REQUIRED' : 'OTHER'; },
    });
    assert.match(gatedRequestMessage(403, flipping) ?? '', upgrade);
    assert.equal(reads, 1);
    // Bogus status/language stay fail-closed to null / English.
    assert.equal(gatedRequestMessage(as('403'), { code: 'ENTITLEMENT_REQUIRED' }), null);
    assert.match(gatedRequestMessage(401, {}, as('xx')) ?? '', /Sign in/);
  });
});

describe('firebase sole-owner + error-info fail-closed residuals', () => {
  it('isSoleOwnerUser requires strict boolean emailVerified and string email', () => {
    const owner = { email: SOLE_OWNER_EMAIL, emailVerified: true };
    assert.equal(isSoleOwnerUser(as(owner)), true);
    assert.equal(
      isSoleOwnerUser(as({ email: SOLE_OWNER_EMAIL.toUpperCase(), emailVerified: true })),
      true
    );
    for (const verified of ['true', 'false', 1, {}, [], 'yes']) {
      assert.equal(
        isSoleOwnerUser(as({ email: SOLE_OWNER_EMAIL, emailVerified: verified })),
        false,
        JSON.stringify(verified)
      );
    }
    for (const email of ['', '   ', null, 42, { toLowerCase: () => SOLE_OWNER_EMAIL }]) {
      assert.equal(isSoleOwnerUser(as({ email, emailVerified: true })), false);
    }
    assert.equal(isSoleOwnerUser(as([])), false);
    assert.equal(isSoleOwnerUser(as('owner')), false);
    // Throwing / flipping getters fail closed and are read at most once.
    const throwing = {};
    Object.defineProperty(throwing, 'email', { get() { throw new Error('boom'); } });
    assert.equal(isSoleOwnerUser(as(throwing)), false);
    let emailReads = 0;
    const flipping = { emailVerified: true };
    Object.defineProperty(flipping, 'email', {
      get() { emailReads += 1; return emailReads === 1 ? SOLE_OWNER_EMAIL : 'evil@example.com'; },
    });
    assert.equal(isSoleOwnerUser(as(flipping)), true);
    assert.equal(emailReads, 1);
  });

  it('handleFirestoreError snapshots safely and rejects bogus operation/path', () => {
    const capture = (fn: () => void): Record<string, unknown> => {
      try { fn(); } catch (e) { return JSON.parse((e as Error).message); }
      throw new Error('expected throw');
    };
    const ok = capture(() => handleFirestoreError(new Error('denied'), OperationType.GET, 'courses/x'));
    assert.equal(ok.error, 'denied');
    assert.equal(ok.operationType, 'get');
    assert.equal(ok.path, 'courses/x');
    // Bogus operation type / non-string path are not echoed as trusted values.
    const bogus = capture(() =>
      handleFirestoreError(new Error('denied'), as('drop-everything'), as(42))
    );
    assert.notEqual(bogus.operationType, 'drop-everything');
    assert.equal(bogus.path, null);
    // Error object with throwing toString / message getter must not mask handling.
    const evil = { toString() { throw new Error('secret-config-value'); } };
    const safe = capture(() => handleFirestoreError(evil, OperationType.GET, null));
    assert.equal(typeof safe.error, 'string');
    assert.ok(!(safe.error as string).includes('secret-config-value'));
    const throwingMessage = new Error('x');
    Object.defineProperty(throwingMessage, 'message', {
      get() { throw new Error('secret-config-value'); },
    });
    const safe2 = capture(() => handleFirestoreError(throwingMessage, OperationType.GET, null));
    assert.ok(!(safe2.error as string).includes('secret-config-value'));
  });

  it('OperationType enum cannot be mutated by callers', () => {
    assert.equal(Object.isFrozen(OperationType), true);
    assert.equal(OperationType.CREATE, 'create');
  });
});

describe('admin-firestore fail-closed residuals', () => {
  it('formatFirestoreTimestamp only echoes genuine timestamps', () => {
    assert.equal(
      formatFirestoreTimestamp({ toDate: () => new Date('2026-01-02T03:04:05Z') }),
      '2026-01-02 03:04 UTC'
    );
    assert.equal(formatFirestoreTimestamp('2026-01-02T03:04:05.000Z'), '2026-01-02T03:04:05');
    for (const bad of ['', '   ', 'not a timestamp', 'secret-config-value', 42, true, [], {}]) {
      assert.equal(formatFirestoreTimestamp(bad), 'Timestamp recorded', JSON.stringify(bad));
    }
    assert.equal(formatFirestoreTimestamp(null), 'Just now');
    assert.equal(formatFirestoreTimestamp(undefined), 'Just now');
    assert.equal(formatFirestoreTimestamp({ toDate: 'nope' }), 'Timestamp recorded');
    assert.equal(formatFirestoreTimestamp({ toDate: () => 'nope' }), 'Timestamp recorded');
    assert.equal(
      formatFirestoreTimestamp({ toDate: () => new Date('invalid') }),
      'Timestamp recorded'
    );
    const throwing = {};
    Object.defineProperty(throwing, 'toDate', { get() { throw new Error('boom'); } });
    assert.equal(formatFirestoreTimestamp(throwing), 'Timestamp recorded');
  });

  const validParams = {
    action: 'create',
    entityType: 'course',
    entityId: 'course-1',
    summary: 'Created course',
  } as const;

  it('addAuditEventToBatch snapshots actor/params once and rejects malformed declarations', () => {
    const sets: Array<Record<string, unknown>> = [];
    const batch = { set: (_ref: unknown, data: Record<string, unknown>) => sets.push(data) };
    const id = addAuditEventToBatch(as(batch), { uid: 'owner-1', email: ' Owner@Example.com ' }, as(validParams));
    assert.match(id, /^aud-/);
    assert.equal(sets.length, 1);
    assert.equal(sets[0].actorUid, 'owner-1');
    assert.equal(sets[0].actorEmail, 'owner@example.com');

    for (const [actor, params] of [
      [null, validParams],
      ['actor', validParams],
      [[], validParams],
      [{ uid: '   ', email: 'a@b.co' }, validParams],
      [{ uid: 'owner-1', email: '   ' }, validParams],
      [{ uid: 42, email: 'a@b.co' }, validParams],
      [{ uid: 'owner-1', email: 42 }, validParams],
      [{ uid: 'owner-1', email: 'a@b.co' }, null],
      [{ uid: 'owner-1', email: 'a@b.co' }, []],
      [{ uid: 'owner-1', email: 'a@b.co' }, { ...validParams, action: 'bogus' }],
    ] as const) {
      assert.throws(
        () => addAuditEventToBatch(as(batch), as(actor), as(params)),
        Error,
        JSON.stringify([actor, params])
      );
    }
    assert.equal(sets.length, 1, 'no batch write for malformed declarations');

    // Flipping uid getter: snapshot once, audit attribution cannot flip.
    let uidReads = 0;
    const flippingActor = { email: 'a@b.co' };
    Object.defineProperty(flippingActor, 'uid', {
      get() { uidReads += 1; return uidReads === 1 ? 'owner-1' : 'attacker-9'; },
    });
    addAuditEventToBatch(as(batch), as(flippingActor), as(validParams));
    assert.equal(uidReads, 1);
    assert.equal(sets[sets.length - 1].actorUid, 'owner-1');

    // Throwing params getter rejects cleanly without a batch write.
    const before = sets.length;
    const throwingParams = { ...validParams };
    Object.defineProperty(throwingParams, 'summary', {
      get() { throw new Error('boom'); },
    });
    assert.throws(
      () => addAuditEventToBatch(as(batch), { uid: 'owner-1', email: 'a@b.co' }, as(throwingParams)),
      Error
    );
    assert.equal(sets.length, before);
  });

  it('commitAtomicAdminWrite validates actor/audit before applying the mutation', async () => {
    let applied = 0;
    const apply = () => { applied += 1; };
    await assert.rejects(
      commitAtomicAdminWrite(as({ uid: '  ', email: 'a@b.co' }), as(validParams), apply),
      Error
    );
    await assert.rejects(
      commitAtomicAdminWrite(
        { uid: 'owner-1', email: 'a@b.co' },
        as({ ...validParams, action: 'bogus' }),
        apply
      ),
      Error
    );
    await assert.rejects(
      commitAtomicAdminWrite({ uid: 'owner-1', email: 'a@b.co' }, as(validParams), as('nope')),
      Error
    );
    assert.equal(applied, 0, 'mutation must not run before audit validation passes');
  });

  it('ensureParentCourseDoc rejects path-unsafe course ids and blank uids before Firestore', async () => {
    for (const courseId of ['', '   ', 'a/b/c', '..', '.', as(42), as(null)]) {
      await assert.rejects(
        ensureParentCourseDoc(as(courseId), as({ uid: 'owner-1' })),
        /Invalid course/
      );
    }
    await assert.rejects(
      ensureParentCourseDoc('course-1', as({ uid: '   ' })),
      /Invalid course|actor|UID/i
    );
    await assert.rejects(ensureParentCourseDoc('course-1', as(null)), Error);
  });
});

describe('lazy firebase client singletons are frozen', () => {
  it('public/academy client objects cannot be mutated by callers', () => {
    assert.equal(Object.isFrozen(publicFirestoreClient), true);
    assert.equal(Object.isFrozen(academyFirebaseClient), true);
    assert.equal(typeof publicFirestoreClient.readPages, 'function');
    assert.equal(typeof academyFirebaseClient.isSoleOwnerUser, 'function');
  });

  it('readPages budget guard still rejects malformed budgets without Firestore', async () => {
    for (const [size, maxPages] of [[0, 20], [101, 20], [1.5, 20], [10, 0], [10, 41], [as('10'), 20]]) {
      await assert.rejects(
        publicFirestoreClient.readPages(as({}), as(size), as(maxPages)),
        /Invalid read budget/
      );
    }
  });
});

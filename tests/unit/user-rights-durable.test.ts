import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_RIGHTS_POLICY,
  createInMemoryUserRightsStore,
  resolveUserRightsStore,
  UserRightsUnavailableError,
  type UserRightsStore,
} from '../../lib/user-rights.server';

function durableStore(): UserRightsStore {
  return { ...createInMemoryUserRightsStore(), kind: 'durable', durable: true };
}

function assertUnavailable(fn: () => unknown): void {
  assert.throws(
    fn,
    (err: unknown) =>
      err instanceof UserRightsUnavailableError &&
      err.status === 503 &&
      err.code === 'USER_RIGHTS_STORE_UNAVAILABLE',
  );
}

describe('user rights store durable boundary', () => {
  it('policy declares injected store required and no fallback', () => {
    assert.equal(USER_RIGHTS_POLICY.requiresInjectedStore, true);
    assert.equal(USER_RIGHTS_POLICY.fallbackStore, false);
    assert.equal(Object.isFrozen(USER_RIGHTS_POLICY), true);
  });

  it('missing store fails closed in every environment (no silent in-memory singleton)', () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'development' },
      { NODE_ENV: 'test' },
      {},
      { NODE_ENV: 'development', CLPA_USER_RIGHTS_STORE: 'firestore' },
    ]) {
      assertUnavailable(() => resolveUserRightsStore({ env }));
    }
    assertUnavailable(() => resolveUserRightsStore());
  });

  it('injected in-memory store is returned as-is outside production', () => {
    const injected = createInMemoryUserRightsStore();
    assert.equal(
      resolveUserRightsStore({ env: { NODE_ENV: 'development' }, store: injected }),
      injected,
    );
  });

  it('requireDurable refuses in-memory store even outside production', () => {
    assertUnavailable(() =>
      resolveUserRightsStore({
        env: { NODE_ENV: 'development' },
        store: createInMemoryUserRightsStore(),
        requireDurable: true,
      }),
    );
  });

  it('production refuses in-memory store; durable store passes production + requireDurable', () => {
    assertUnavailable(() =>
      resolveUserRightsStore({
        env: { NODE_ENV: 'production' },
        store: createInMemoryUserRightsStore(),
      }),
    );
    const durable = durableStore();
    assert.equal(
      resolveUserRightsStore({
        env: { NODE_ENV: 'production' },
        store: durable,
        requireDurable: true,
      }),
      durable,
    );
  });

  it('malformed injected store fails closed', () => {
    const base = createInMemoryUserRightsStore();
    for (const store of [
      { ...base, kind: 'durable', durable: false },
      { ...base, kind: 'in-memory', durable: true },
      { ...base, kind: 'bogus', durable: false },
      { ...base, saveConsent: undefined },
      { ...base, getDeletionRequest: 'nope' },
      null,
    ]) {
      assertUnavailable(() =>
        resolveUserRightsStore({
          env: { NODE_ENV: 'development' },
          store: store as unknown as UserRightsStore,
        }),
      );
    }
  });

  it('non-boolean requireDurable fails closed rather than being ignored', () => {
    assertUnavailable(() =>
      resolveUserRightsStore({
        env: { NODE_ENV: 'development' },
        store: createInMemoryUserRightsStore(),
        requireDurable: 'yes' as unknown as boolean,
      }),
    );
  });
});

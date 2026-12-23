import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { authHeaders, gatedRequestMessage, jsonAuthHeaders } from '../../lib/client-auth';

describe('client-auth gated POST helpers', () => {
  it('attaches Bearer ID token when signed in, none when anonymous', async () => {
    assert.deepEqual(await authHeaders(null), {});
    assert.deepEqual(await authHeaders({ getIdToken: async () => 'tok123' }), {
      Authorization: 'Bearer tok123',
    });
    assert.deepEqual(await jsonAuthHeaders(undefined), { 'Content-Type': 'application/json' });
    assert.deepEqual(
      await authHeaders({ getIdToken: async () => { throw new Error('nope'); } }),
      {}
    );
  });

  it('401 gives honest sign-in message in EN/PA/HI/bilingual', () => {
    assert.match(gatedRequestMessage(401, { error: 'x' }, 'en') ?? '', /Sign in/);
    assert.match(gatedRequestMessage(401, {}, 'pa') ?? '', /ਸਾਈਨ ਇਨ/);
    assert.match(gatedRequestMessage(401, {}, 'hi') ?? '', /साइन इन/);
    const bi = gatedRequestMessage(401, {}, 'bilingual') ?? '';
    assert.match(bi, /Sign in/);
    assert.match(bi, /ਸਾਈਨ ਇਨ/);
  });

  it('403 distinguishes entitlement upgrade from sole-owner gate', () => {
    assert.match(
      gatedRequestMessage(403, { code: 'ENTITLEMENT_REQUIRED' }, 'en') ?? '',
      /not included in your current plan/
    );
    assert.match(gatedRequestMessage(403, { error: 'owner only' }, 'en') ?? '', /Access is restricted/);
    assert.equal(gatedRequestMessage(422, { errors: [] }, 'en'), null);
    assert.equal(gatedRequestMessage(200, { ok: true }, 'en'), null);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AiGuardError,
  assertJsonContentType as assertAiJsonContentType,
  requireAiEntitlement,
} from '../../lib/ai-route-guard.server';
import { assertJsonContentType as assertBodyJsonContentType } from '../../lib/request-body.server';
import { evaluateOwnerIdentity } from '../../lib/owner-identity.server';
import { EntitlementError } from '../../lib/commercial/entitlements';

/**
 * Slice S residuals:
 * 1. Strict owner-identity UID validation (87d3c0c, UID_RE {6,128} in
 *    lib/owner-identity.server.ts) rejected the unrealistic single-char
 *    owner fixture uid 'o' in commercial-entitlements, so the owner
 *    snapshot was never granted. Production validation stays strict;
 *    fixtures use realistic Firebase-shaped UIDs. These tests pin both
 *    sides so the fixture cannot silently regress to a short UID.
 * 2. The duplicate assertJsonContentType in lib/ai-route-guard.server.ts
 *    accepted bogus kinds (text/foo+json, application/+json) and
 *    duplicate/bogus charset params that lib/request-body.server.ts
 *    already refuses. The AI guard must match that strictness exactly
 *    (while still throwing AiGuardError for route error mapping).
 */

// Realistic Firebase-shaped UID (28 chars, [A-Za-z0-9]); not a real account.
const OWNER_UID = 'xK9mQ2vLp8Rt4Zw7Nc3Hd6Fs1Bj5';
const OWNER_EMAIL = 'babbushergill73@gmail.com';

describe('owner UID strictness (fixture regression pin)', () => {
  it('single-char owner uid is uid-malformed, realistic Firebase uid passes', () => {
    const short = evaluateOwnerIdentity(
      { uid: 'o', email: OWNER_EMAIL, emailVerified: true },
      { ownerEmail: OWNER_EMAIL },
      { production: false }
    );
    assert.equal(short.isOwner, false);
    assert.ok(short.reasons.includes('uid-malformed'), short.reasons.join(','));

    const realistic = evaluateOwnerIdentity(
      { uid: OWNER_UID, email: OWNER_EMAIL, emailVerified: true },
      { ownerEmail: OWNER_EMAIL },
      { production: false }
    );
    assert.equal(realistic.isOwner, true, realistic.reasons.join(','));
  });

  it('AI guard allows realistic owner uid and denies short-uid owner claim', async () => {
    const snap = await requireAiEntitlement(
      { uid: OWNER_UID, email: OWNER_EMAIL, emailVerified: true, ip: '127.0.0.1' },
      'ai.deep_research'
    );
    assert.equal(snap.source, 'owner');

    await assert.rejects(
      () =>
        requireAiEntitlement(
          { uid: 'o', email: OWNER_EMAIL, emailVerified: true, ip: '127.0.0.1' },
          'ai.deep_research'
        ),
      (err: unknown) => err instanceof EntitlementError && err.code === 'ENTITLEMENT_REQUIRED'
    );
  });
});

function reqWithContentType(contentType: string): Request {
  return new Request('https://example.test/', {
    method: 'POST',
    body: '{}',
    headers: { 'content-type': contentType },
  });
}

const BOGUS_CONTENT_TYPES = [
  'text/foo+json',
  'application/+json',
  '+json',
  '/+json',
  'application/jsonx',
  'application/json; charset=latin1',
  'application/json; charset = latin1',
  'application/json; charset=utf-8; charset=latin1',
  'application/json; charset=latin1; charset=utf-8',
  'application/json; charset=utf-8; charset=utf-8',
  'application/json; version=1; version=2',
  'application/json; charset',
  'application/json;;',
  'application/json;',
  'application/json; =utf-8',
  'application/json; charset="utf-8',
  'application/json; charset=utf-8"',
  'application/json; charset=',
  'application/json; charset="utf 8"',
  'application /json',
  'text/plain',
  '',
];

const VALID_CONTENT_TYPES = [
  'application/json',
  'application/json; charset=utf-8',
  'application/json;charset=UTF-8',
  'application/json; charset = "UTF-8"',
  'application/vnd.clpa+json; charset=utf-8',
  'application/json; version=1',
  'Application/JSON; Charset=UTF-8',
];

describe('ai-route-guard assertJsonContentType strictness parity', () => {
  it('refuses bogus kinds and duplicate/bogus params with AiGuardError 415', () => {
    for (const ct of BOGUS_CONTENT_TYPES) {
      assert.throws(
        () => assertAiJsonContentType(reqWithContentType(ct)),
        (err: unknown) => err instanceof AiGuardError && err.status === 415,
        ct
      );
    }
  });

  it('keeps valid JSON kinds and params', () => {
    for (const ct of VALID_CONTENT_TYPES) {
      assert.doesNotThrow(() => assertAiJsonContentType(reqWithContentType(ct)), ct);
    }
  });

  it('matches request-body accept/refuse outcome for every case', () => {
    for (const ct of [...BOGUS_CONTENT_TYPES, ...VALID_CONTENT_TYPES]) {
      const bodyOk = (() => {
        try {
          assertBodyJsonContentType(reqWithContentType(ct));
          return true;
        } catch {
          return false;
        }
      })();
      const aiOk = (() => {
        try {
          assertAiJsonContentType(reqWithContentType(ct));
          return true;
        } catch {
          return false;
        }
      })();
      assert.equal(aiOk, bodyOk, ct);
    }
  });

  it('malformed request/headers declarations throw AiGuardError 415, never accept', () => {
    for (const req of [
      null,
      undefined,
      'x',
      42,
      {},
      { headers: null },
      { headers: {} },
      { headers: { get: 'x' } },
      { headers: { get: () => { throw new Error('boom'); } } },
      { headers: { get: () => 42 } },
      { headers: { get: () => ({ toString: () => 'application/json' }) } },
      { headers: { get: () => null } },
    ]) {
      assert.throws(
        () => assertAiJsonContentType(req as never),
        (err: unknown) => err instanceof AiGuardError && err.status === 415,
        JSON.stringify(req)
      );
    }
  });

  it('reads the header exactly once (flipping getter cannot change the verdict)', () => {
    let calls = 0;
    const req = {
      headers: {
        get: () => (++calls === 1 ? 'application/json; charset=utf-8' : 'text/plain'),
      },
    };
    assert.doesNotThrow(() => assertAiJsonContentType(req as never));
    assert.equal(calls, 1);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBranchStore } from '../../lib/practice-lab/branch-store';
import { createInitialBranchState } from '../../lib/practice-lab/matter-workflow';
import {
  AiGuardError,
  createResearchPollToken,
  verifyResearchPollToken,
} from '../../lib/ai-route-guard.server';

// sec-next5 residual audit: sibling persisted-state parsers
// (learner-progress, last-visited, advanced progress/study-time) all bound
// the raw string before JSON.parse, but parseBranchStore parsed an
// unbounded localStorage/storage-event value, and verifyResearchPollToken
// HMAC'd/decoded an unbounded caller token (the JWT verifier caps at
// 16,384). Both must fail closed on oversized input before parsing.
describe('security sec-next5: oversized persisted branch store fails closed', () => {
  function validStore() {
    const main = createInitialBranchState('branch-main', 'Primary Bail & Filing Journey');
    return { activeBranchId: main.branchId, branches: { [main.branchId]: main } };
  }

  it('still round-trips a legitimate store', () => {
    const store = validStore();
    assert.deepEqual(parseBranchStore(JSON.stringify(store)), store);
  });

  it('rejects a valid store padded beyond the raw-size bound without parsing it', () => {
    const store = validStore();
    // Whitespace padding is legal JSON, so only a pre-parse size bound
    // rejects this; a value this large could never have been written by
    // the app into localStorage (browser quota) in the first place.
    const padded = JSON.stringify(store) + ' '.repeat(8_000_001);
    assert.equal(parseBranchStore(padded), null);
  });

  it('rejects deeply nested oversized JSON instead of recursing into it', () => {
    const nested = '['.repeat(8_000_001);
    assert.equal(parseBranchStore(nested), null);
  });
});

describe('security sec-next5: oversized research poll token fails closed', () => {
  it('still verifies a maximum-size legitimate token', () => {
    const nowSec = 1_800_000_000;
    const uid = 'u'.repeat(128);
    const interactionId = 'i'.repeat(200);
    const token = createResearchPollToken(uid, interactionId, 1800, nowSec);
    assert.ok(token.length <= 2048, `legit token is ${token.length} chars`);
    assert.equal(verifyResearchPollToken(token, uid, nowSec + 10).interactionId, interactionId);
  });

  it('rejects an oversized token as malformed (400) before signature work', () => {
    const nowSec = 1_800_000_000;
    const oversized = `${'a'.repeat(4096)}.${'b'.repeat(43)}`;
    assert.throws(
      () => verifyResearchPollToken(oversized, 'uid-owner-a', nowSec),
      (err: unknown) => err instanceof AiGuardError && err.status === 400,
    );
  });
});

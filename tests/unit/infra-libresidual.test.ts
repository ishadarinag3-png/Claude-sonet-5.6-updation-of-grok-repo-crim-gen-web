import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAuditChain,
  verifyAuditChain,
} from '../../lib/audit-log.server';
import {
  evaluateDeletionEligibility,
  verifyConsentChain,
} from '../../lib/consent-retention.server';
import { transitionDeletionRequest } from '../../lib/user-rights.server';
import { createQuarantinedDisposition } from '../../lib/privacy-disposition.server';
import {
  createBackupManifest,
  verifyBackupManifest,
} from '../../lib/backup-restore.server';
import {
  applyBranchOperation,
  createInitialBranchState,
  evaluatePracticeBranchStoragePolicy,
} from '../../lib/practice-lab/matter-workflow';
import { validateBilingualAudioRequest } from '../../lib/bilingual-audio-parity';

// Lib/server residual audit (libresidual): systematic grep over the
// 77 lib/**/*.server.ts files plus the 57 lib modules imported by
// app/api routes (116-file union) for unbounded array/string
// processing, error internals leaking to callers, silent catch /
// catch-return-success, NaN/Infinity pass-through, invalid-Date
// pass-through, unguarded JSON.parse and unbounded recursion.
// Counts: JSON.parse 10 sites (all guarded or JSON round-trip of
// internal seed data), catch 429 sites (10 empty-with-comment, 12
// .catch-noop — all TTL/lock/cleanup reconciliation, intentional),
// Number/parseInt/parseFloat 59, new Date/Date.parse 138,
// isFinite/isNaN guards 128, Math.min/max clamps 59 (all upstream-
// validated), Object.keys/entries/values 154, error.message returns
// 13 (typed safe-message errors, intentional).
//
// Intentional patterns checked and NOT changed:
// - catch-return-true in bilingual-audio-parity findGoodLaw and
//   legal-verification hasBogusVerificationClaim: fail-closed claim
//   detection, not success.
// - Empty/.catch-noop release, lock-vanished and listener-cleanup
//   catches: TTL/lock reconciliation owns recovery.
// - deepFreeze recursion over module-level static constants and
//   JSON-cloned seed data: fixed internal shape, no caller input.
// - canonicalJson in consent-vocabulary over snapshot-validated
//   flat mapping entries: bounded by snapshotTable.
// - Typed AiGuardError/SearchCursorError/ApiRateLimitError messages
//   echoed by ai-route-guard/search-route/api-rate-limit: messages
//   are constructed safe strings, never provider internals.
//
// Parallel auditor counts: commercial/search/corpus/rag 36 files
// (124 catch, 4 JSON.parse, 13 Math.min/max, 27 Date.parse);
// core server 45 files; route-lib 24 files (51 catch, 3 JSON.parse).
// Remaining low residuals (cap-after-copy breadth, slice-after-
// process strings, stored-state shape looseness in sandbox/file
// stores, adapter-result trust) are recorded for later slices;
// the medium/semantic ones are fixed here.
//
// Genuine residuals fixed here: session freshness NaN clock /
// unknown role skipping staleness; owner-decision summary
// '__proto__' category prototype pollution; prototype-key rule
// lookups (courtroom rubrics, privacy disposition, user-rights
// deletion transition); billing envelope canonical-JSON stack
// overflow on deep stored payloads; webhook raw-body parse
// without a length cap; chain verifiers (audit/consent)
// recursed unboundedly over caller-supplied nested entry fields
// (stack-overflow RangeError instead of a failure result), threw
// TypeError on non-array/null entries, and echoed unbounded
// caller strings into failure messages; deletion eligibility
// echoed an unbounded category and threw RangeError when the
// retention expiry overflowed the Date range; deletion transition
// resolved prototype keys ('constructor') as rules; privacy
// disposition and backup path errors echoed unbounded caller
// strings. Payments/external AI stay OFF; Gate 0 open, Level A 0.

function deepNest(depth: number): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let cur = root;
  for (let i = 0; i < depth; i += 1) {
    const next: Record<string, unknown> = {};
    cur.n = next;
    cur = next;
  }
  return root;
}

describe('libresidual: audit chain verifier fails closed, bounded', () => {
  it('non-array / null entries return a failure result, never throw', () => {
    for (const bad of [null, undefined, 'chain', 42, {}]) {
      const result = verifyAuditChain(bad as never);
      assert.equal(result.ok, false);
      assert.equal(result.length, 0);
      assert.ok(result.failures.length > 0);
    }
  });

  it('null / malformed entries are failures, not TypeErrors', () => {
    const result = verifyAuditChain([null, 'x', 7] as never);
    assert.equal(result.ok, false);
    assert.equal(result.length, 3);
    assert.ok(result.failures.length >= 3);
  });

  it('deeply nested entry metadata cannot stack-overflow the verifier', () => {
    const [entry] = createAuditChain([
      {
        eventId: 'evt-1',
        actorRef: 'actor-1',
        action: 'test.action',
        entityType: 'test',
        entityId: 'entity-1',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const tampered = [{ ...entry, metadata: deepNest(20_000) }];
    const result = verifyAuditChain(tampered as never);
    assert.equal(result.ok, false);
    assert.match(result.failures.join(' '), /hash|malformed|too large/i);
  });

  it('duplicate eventId echo in failures is bounded', () => {
    const longId = 'e'.repeat(100_000);
    const result = verifyAuditChain([
      { seq: 0, eventId: longId, prevHash: '0'.repeat(64), entryHash: 'a'.repeat(64), occurredAt: '2026-01-01' },
      { seq: 1, eventId: longId, prevHash: 'a'.repeat(64), entryHash: 'b'.repeat(64), occurredAt: '2026-01-01' },
    ] as never);
    assert.equal(result.ok, false);
    for (const failure of result.failures) assert.ok(failure.length <= 300, String(failure.length));
  });

  it('a valid chain still verifies', () => {
    const chain = createAuditChain([
      {
        eventId: 'evt-1',
        actorRef: 'actor-1',
        action: 'test.action',
        entityType: 'test',
        entityId: 'entity-1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        metadata: { nested: { ok: true } },
      },
    ]);
    assert.equal(verifyAuditChain(chain).ok, true);
  });
});

describe('libresidual: consent chain verifier fails closed, bounded', () => {
  it('non-array events return a failure result, never throw', () => {
    for (const bad of [null, undefined, 'events', {}]) {
      const result = verifyConsentChain(bad as never);
      assert.equal(result.ok, false);
      assert.equal(result.length, 0);
    }
  });

  it('deeply nested extra event fields cannot stack-overflow', () => {
    const result = verifyConsentChain([
      {
        seq: 0,
        prevHash: '0'.repeat(64),
        eventHash: 'a'.repeat(64),
        purpose: 'learning_progress',
        action: 'grant',
        eventId: 'evt-1',
        extra: deepNest(20_000),
      },
    ] as never);
    assert.equal(result.ok, false);
  });

  it('unknown purpose/action echo in failures is bounded', () => {
    const result = verifyConsentChain([
      {
        seq: 0,
        prevHash: '0'.repeat(64),
        eventHash: 'a'.repeat(64),
        purpose: 'p'.repeat(100_000),
        action: 'a'.repeat(100_000),
        eventId: 'evt-1',
      },
    ] as never);
    assert.equal(result.ok, false);
    for (const failure of result.failures) assert.ok(failure.length <= 300, String(failure.length));
  });
});

describe('libresidual: deletion eligibility bounded, overflow-safe', () => {
  it('unknown category echo is bounded', () => {
    const result = evaluateDeletionEligibility({
      category: 'x'.repeat(100_000),
      createdAt: '2026-01-01T00:00:00.000Z',
      now: '2026-01-01T00:00:00.000Z',
    } as never);
    assert.equal(result.eligible, false);
    assert.ok(result.category.length <= 128, String(result.category.length));
  });

  it('expiry overflowing the Date range fails closed, never throws', () => {
    const result = evaluateDeletionEligibility({
      category: 'learning_progress',
      createdAt: '+275760-09-13T00:00:00.000Z',
      now: '2026-01-01T00:00:00.000Z',
    } as never);
    assert.equal(result.eligible, false);
    assert.deepEqual(result.reasons, ['invalid_input']);
    assert.equal(result.expiresAt, null);
  });

  it('hostile category object cannot throw through String()', () => {
    const hostile = { toString() { throw new Error('boom'); } };
    const result = evaluateDeletionEligibility({
      category: hostile,
      createdAt: '2026-01-01T00:00:00.000Z',
      now: '2026-01-01T00:00:00.000Z',
    } as never);
    assert.equal(result.eligible, false);
    assert.ok(result.category.length <= 128);
  });
});

describe('libresidual: deletion transition prototype keys are not rules', () => {
  const request = { status: 'pending_verification' } as never;
  it("'constructor' / '__proto__' / 'toString' are unknown actions", () => {
    for (const action of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      assert.throws(
        () => transitionDeletionRequest(request, {
          action,
          actor: 'user',
          now: '2026-01-01T00:00:00.000Z',
        } as never),
        /unknown deletion action/,
        action,
      );
    }
  });

  it('unknown action echo is bounded and null input is a typed error', () => {
    assert.throws(
      () => transitionDeletionRequest(request, {
        action: 'a'.repeat(100_000),
        actor: 'user',
        now: '2026-01-01T00:00:00.000Z',
      } as never),
      (error: Error) => error.message.length <= 300,
    );
    assert.throws(
      () => transitionDeletionRequest(null as never, null as never),
      /unknown deletion action|requires/,
    );
  });
});

describe('libresidual: privacy disposition error echo bounded', () => {
  it('role/reason echo in errors is bounded', () => {
    assert.throws(
      () => createQuarantinedDisposition({
        itemId: 'item-1',
        reviewerId: 'rev-1',
        reviewerRole: 'r'.repeat(100_000),
        reasonCode: 'privacy-holdout-flagged',
        at: '2026-01-01T00:00:00.000Z',
      } as never),
      (error: Error) => error.message.length <= 300,
    );
  });
});

describe('libresidual: backup path error echo bounded', () => {
  it('oversized invalid path is not echoed in full', () => {
    assert.throws(
      () => createBackupManifest([{ path: `/${'x'.repeat(100_000)}`, content: 'data' }]),
      (error: Error) => error.message.length <= 300,
    );
  });

  it('verify failures do not echo an oversized path in full', () => {
    const manifest = createBackupManifest([{ path: 'a.txt', content: 'data' }]);
    const result = verifyBackupManifest(manifest, [
      { path: `/${'x'.repeat(100_000)}`, content: 'data' },
    ]);
    assert.equal(result.ok, false);
    for (const failure of result.failures) assert.ok(failure.length <= 300, String(failure.length));
  });
});

describe('libresidual: practice branch storage/operation fail closed', () => {
  it("truthy-string isEncrypted ('false') never allows confidential storage", () => {
    const branch = createInitialBranchState('branch-x', 'Synthetic');
    for (const bogus of ['false', 'true', 1, {}]) {
      const decision = evaluatePracticeBranchStoragePolicy(branch, {
        containsConfidentialClientData: true,
        isEncrypted: bogus,
      } as never);
      assert.equal(decision.allowed, false, String(bogus));
      assert.equal(decision.storageMode, 'memory-only');
    }
    const ok = evaluatePracticeBranchStoragePolicy(branch, {
      containsConfidentialClientData: true,
      isEncrypted: true,
    });
    assert.equal(ok.allowed, true);
    assert.equal(ok.storageMode, 'encrypted-allowed');
  });

  it('unknown / incomplete operations report failure, not silent success', () => {
    const branch = createInitialBranchState('branch-y', 'Synthetic');
    for (const op of [
      { type: 'bogus-op' },
      { type: 'toggle-task', payload: {} },
      { type: 'record-courtroom-order', payload: {} },
    ]) {
      const result = applyBranchOperation(branch, {
        operationId: `op-${op.type}`,
        expectedVersion: branch.branchVersion,
        ...op,
      } as never);
      assert.equal(result.ok, false, op.type);
    }
  });
});

describe('libresidual: good-law scan bound cannot be evaded by nesting/breadth', () => {
  it('good_law nested beyond the scan depth is still forbidden', () => {
    const nested = { a: { b: { c: { d: { e: { good_law: true } } } } } };
    assert.equal(validateBilingualAudioRequest(nested).ok, false);
  });

  it('good_law beyond the scanned entry count is still forbidden', () => {
    const wide: Record<string, unknown> = {};
    for (let i = 0; i < 150; i += 1) wide[`k${i}`] = i;
    wide.good_law = true;
    assert.equal(validateBilingualAudioRequest(wide).ok, false);
  });

  it('a plain request without good-law claims still passes the scan', () => {
    assert.equal(validateBilingualAudioRequest({ action: 'noop' }).ok, true);
  });
});

import { evaluateSessionFreshness } from '../../lib/session-revocation.server';
import { summarizeOwnerDecisions } from '../../lib/owner-decisions.server';
import { evaluateCourtroomSubmission } from '../../lib/practice-lab/courtroom-rubrics.server';
import {
  createQuarantinedDisposition as createQuarantine2,
  transitionPrivacyDisposition,
} from '../../lib/privacy-disposition.server';
import {
  BillingStateError,
  parseBillingStateEnvelope,
} from '../../lib/commercial/billing-state-persistence.server';
import { parseBillingWebhook } from '../../lib/commercial/webhook';

describe('libresidual: session freshness NaN clock / bogus role fail closed', () => {
  const caller = { uid: 'u1', issuedAtSeconds: 1, authTimeSeconds: 1 };
  it('NaN nowSeconds never reports an ancient owner session ok', () => {
    const result = evaluateSessionFreshness(caller, null, {
      role: 'owner',
      nowSeconds: Number.NaN,
    });
    assert.equal(result.ok, false);
  });
  it('unknown role never silently drops the max-auth-age cap', () => {
    for (const role of ['constructor', 'bogus-role']) {
      const result = evaluateSessionFreshness(caller, null, {
        role,
        nowSeconds: 2_000_000_000,
      } as never);
      assert.equal(result.ok, false, role);
    }
  });
  it('valid owner session within max age still passes', () => {
    const now = 2_000_000_000;
    const result = evaluateSessionFreshness(
      { uid: 'u1', issuedAtSeconds: now - 60, authTimeSeconds: now - 60 },
      null,
      { role: 'owner', nowSeconds: now },
    );
    assert.equal(result.ok, true);
  });
});

describe('libresidual: owner decision summary cannot pollute prototypes', () => {
  it("'__proto__' / 'constructor' categories are inert buckets", () => {
    const summary = summarizeOwnerDecisions({
      entries: [
        { decisionId: 'd1', category: '__proto__', status: 'pending', blockingRefs: [] },
        { decisionId: 'd2', category: 'constructor', status: 'pending', blockingRefs: [] },
      ],
      launchGateClosed: false,
    } as never);
    assert.equal(({} as Record<string, unknown>).total, undefined);
    assert.equal((Object.prototype as Record<string, unknown>).pending, undefined);
    assert.equal(summary.total, 2);
    assert.equal(summary.byCategory['__proto__']?.total, 1);
  });
});

describe('libresidual: prototype keys are not rubric/disposition rules', () => {
  it('courtroom eventId/choiceId constructor is a clean refusal', () => {
    const result = evaluateCourtroomSubmission({
      eventId: 'constructor',
      scenarioRevision: 'x',
      rubricRevision: 'y',
      choiceId: 'constructor',
    } as never);
    assert.equal(result.ok, false);
    assert.equal(evaluateCourtroomSubmission(null as never).ok, false);
  });
  it('privacy disposition action constructor is UNKNOWN_ACTION, not TypeError', () => {
    const entry = createQuarantine2({
      itemId: 'item-1',
      reviewerId: 'rev-1',
      reviewerRole: 'privacy-reviewer',
      reasonCode: 'privacy-holdout-flagged',
      at: '2026-01-01T00:00:00.000Z',
    } as never);
    assert.throws(
      () => transitionPrivacyDisposition(entry, {
        action: 'constructor',
        reviewerId: 'rev-2',
        reviewerRole: 'privacy-reviewer',
        reasonCode: 'privacy-holdout-flagged',
        at: '2026-01-02T00:00:00.000Z',
      } as never),
      /Unknown disposition action/,
    );
  });
});

describe('libresidual: billing envelope deep payload is a typed error', () => {
  it('deeply nested stored payload cannot stack-overflow the parser', () => {
    const envelope = {
      schemaVersion: 1,
      version: 1,
      savedAt: '2026-01-01T00:00:00.000Z',
      mode: 'sandbox',
      sandboxOnly: true,
      liveIssuance: false,
      paymentsEnabled: false,
      provider: 'off',
      checksum: 'a'.repeat(64),
      payload: deepNest(20_000),
    };
    assert.throws(
      () => parseBillingStateEnvelope(envelope as never),
      (error: unknown) => error instanceof BillingStateError,
    );
  });
});

describe('libresidual: webhook raw body bounded before JSON.parse', () => {
  it('oversized raw body is MALFORMED_JSON, never parsed', () => {
    const huge = JSON.stringify({
      id: 'evt-1',
      type: 'payment.succeeded',
      subscriptionId: 'sub-1',
      padding: 'x'.repeat(2_000_000),
    });
    const result = parseBillingWebhook(huge);
    assert.equal(result.ok, false);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_RIGHTS_POLICY,
  DATA_CATEGORIES,
  evaluateConsent,
  buildUserDataExport,
  createDeletionRequest,
  transitionDeletionRequest,
  createInMemoryUserRightsStore,
  resolveUserRightsStore,
  UserRightsUnavailableError,
  type ConsentRecord,
} from '../../lib/user-rights.server';

const NOW = '2026-12-25T12:00:00.000Z';

function consent(over: Partial<ConsentRecord> = {}): ConsentRecord {
  return {
    uid: 'user-1',
    purpose: 'external_ai_processing',
    granted: true,
    version: '2026-12-25',
    capturedAt: '2026-12-25T11:00:00.000Z',
    source: 'settings',
    locale: 'pa',
    ...over,
  };
}

describe('user rights policy', () => {
  it('is preview, owner-unapproved and live deletion is disabled', () => {
    assert.equal(USER_RIGHTS_POLICY.mode, 'preview');
    assert.equal(USER_RIGHTS_POLICY.ownerApproved, false);
    assert.equal(USER_RIGHTS_POLICY.liveDeletionEnabled, false);
    assert.equal(USER_RIGHTS_POLICY.liveExportDeliveryEnabled, false);
  });

  it('registry marks billing and audit as retained, never self-service deletable', () => {
    const billing = DATA_CATEGORIES.find((c) => c.id === 'subscriptions_billing');
    const audit = DATA_CATEGORIES.find((c) => c.id === 'security_audit');
    assert.equal(billing?.selfServiceDeletable, false);
    assert.equal(audit?.selfServiceDeletable, false);
    assert.ok(DATA_CATEGORIES.every((c) => c.id && c.retentionNote));
  });
});

describe('consent evaluation fails closed', () => {
  it('grants only on latest matching-version record for that uid and purpose', () => {
    const records = [
      consent({ capturedAt: '2026-12-25T10:00:00.000Z', granted: false }),
      consent(),
      consent({ uid: 'user-2', granted: false, capturedAt: '2026-12-25T11:30:00.000Z' }),
      consent({ purpose: 'marketing_communications', granted: false, capturedAt: '2026-12-25T11:30:00.000Z' }),
    ];
    const r = evaluateConsent(records, {
      uid: 'user-1',
      purpose: 'external_ai_processing',
      requiredVersion: '2026-12-25',
      now: NOW,
    });
    assert.equal(r.allowed, true);
    assert.equal(r.reason, 'granted');
  });

  it('denies missing, withdrawn, stale-version, future-dated and malformed consent', () => {
    const base = { uid: 'user-1', purpose: 'external_ai_processing' as const, requiredVersion: '2026-12-25', now: NOW };
    assert.equal(evaluateConsent([], base).allowed, false);
    assert.equal(evaluateConsent([consent({ granted: false })], base).reason, 'withdrawn');
    assert.equal(evaluateConsent([consent({ version: '2025-01-01' })], base).reason, 'version_mismatch');
    assert.equal(
      evaluateConsent([consent({ capturedAt: '2026-12-26T12:00:00.000Z' })], base).allowed,
      false,
    );
    assert.equal(
      evaluateConsent([consent({ capturedAt: 'not-a-date' })], base).allowed,
      false,
    );
    // Withdrawal after grant wins.
    const withdrawnLater = evaluateConsent(
      [consent(), consent({ granted: false, capturedAt: '2026-12-25T11:30:00.000Z' })],
      base,
    );
    assert.equal(withdrawnLater.allowed, false);
    // Conflicting records at the same instant fail closed.
    const conflict = evaluateConsent([consent(), consent({ granted: false })], base);
    assert.equal(conflict.allowed, false);
    assert.equal(conflict.reason, 'conflicting_records');
  });
});

describe('user data export manifest', () => {
  it('builds deterministic hashed export, redacting secret-shaped keys', () => {
    const input = {
      uid: 'user-1',
      generatedAt: NOW,
      categories: {
        learning_progress: [
          { uid: 'user-1', lesson: 'bail', score: 8, apiToken: 'should-not-leak' },
          { uid: 'user-1', lesson: 'fir', score: 9 },
        ],
        profile: [{ uid: 'user-1', displayName: 'Test', passwordHash: 'nope' }],
      },
    };
    const a = buildUserDataExport(input);
    const b = buildUserDataExport({
      ...input,
      categories: {
        profile: input.categories.profile,
        learning_progress: [...input.categories.learning_progress].reverse(),
      },
    });
    assert.equal(a.manifestSha256, b.manifestSha256);
    assert.equal(a.recordCount, 3);
    assert.equal(a.liveDelivery, false);
    const text = JSON.stringify(a);
    assert.equal(text.includes('should-not-leak'), false);
    assert.equal(text.includes('nope'), false);
    assert.match(a.manifestSha256, /^[a-f0-9]{64}$/);
    for (const section of a.sections) assert.match(section.sha256, /^[a-f0-9]{64}$/);
  });

  it('refuses other-user records, unknown categories and oversize exports', () => {
    assert.throws(
      () =>
        buildUserDataExport({
          uid: 'user-1',
          generatedAt: NOW,
          categories: { profile: [{ uid: 'user-2', displayName: 'Other' }] },
        }),
      /another user/i,
    );
    assert.throws(
      () =>
        buildUserDataExport({
          uid: 'user-1',
          generatedAt: NOW,
          categories: { not_a_category: [{ uid: 'user-1' }] } as never,
        }),
      /unknown/i,
    );
    assert.throws(
      () =>
        buildUserDataExport({
          uid: 'user-1',
          generatedAt: NOW,
          categories: {
            profile: Array.from({ length: USER_RIGHTS_POLICY.maxExportRecords + 1 }, () => ({
              uid: 'user-1',
            })),
          },
        }),
      /cap/i,
    );
  });
});

describe('deletion request lifecycle never deletes live data', () => {
  it('creates pending-review request splitting eligible and retained categories', () => {
    const req = createDeletionRequest({
      uid: 'user-1',
      authenticatedUid: 'user-1',
      confirmation: 'DELETE MY DATA',
      requestedCategories: ['learning_progress', 'subscriptions_billing', 'security_audit'],
      now: NOW,
    });
    assert.equal(req.status, 'pending_verification');
    assert.deepEqual(req.eligibleCategories, ['learning_progress']);
    assert.deepEqual(
      req.retainedCategories.map((c) => c.id),
      ['security_audit', 'subscriptions_billing'],
    );
    assert.equal(req.liveDeletion, false);
    assert.equal(req.scheduledDeletionAt, null);
  });

  it('requires same authenticated user and exact confirmation', () => {
    assert.throws(
      () =>
        createDeletionRequest({
          uid: 'user-1',
          authenticatedUid: 'user-2',
          confirmation: 'DELETE MY DATA',
          requestedCategories: ['profile'],
          now: NOW,
        }),
      /authenticated/i,
    );
    assert.throws(
      () =>
        createDeletionRequest({
          uid: 'user-1',
          authenticatedUid: 'user-1',
          confirmation: 'delete',
          requestedCategories: ['profile'],
          now: NOW,
        }),
      /confirmation/i,
    );
    assert.throws(
      () =>
        createDeletionRequest({
          uid: 'user-1',
          authenticatedUid: 'user-1',
          confirmation: 'DELETE MY DATA',
          requestedCategories: [],
          now: NOW,
        }),
      /categor/i,
    );
  });

  it('transitions are guarded; completion needs owner manual evidence', () => {
    const req = createDeletionRequest({
      uid: 'user-1',
      authenticatedUid: 'user-1',
      confirmation: 'DELETE MY DATA',
      requestedCategories: ['profile'],
      now: NOW,
    });
    assert.throws(
      () => transitionDeletionRequest(req, { action: 'approve_for_manual_processing', actor: 'owner', now: NOW }),
      /transition/i,
    );
    const verified = transitionDeletionRequest(req, {
      action: 'verify_identity',
      actor: 'owner',
      now: NOW,
    });
    const approved = transitionDeletionRequest(verified, {
      action: 'approve_for_manual_processing',
      actor: 'owner',
      now: NOW,
    });
    assert.equal(approved.status, 'approved_for_manual_processing');
    assert.equal(approved.liveDeletion, false);
    assert.throws(
      () => transitionDeletionRequest(approved, { action: 'mark_completed_manual', actor: 'owner', now: NOW }),
      /evidence/i,
    );
    assert.throws(
      () =>
        transitionDeletionRequest(approved, {
          action: 'mark_completed_manual',
          actor: 'user',
          evidenceRef: 'ticket-1',
          now: NOW,
        }),
      /owner/i,
    );
    const done = transitionDeletionRequest(approved, {
      action: 'mark_completed_manual',
      actor: 'owner',
      evidenceRef: 'manual-ticket-1',
      now: NOW,
    });
    assert.equal(done.status, 'completed_manual');
    assert.equal(done.systemDeleted, false);
    assert.equal(done.history.length, 4);
  });
});

describe('user rights store boundary', () => {
  it('in-memory store is bounded and uid-scoped', async () => {
    const store = createInMemoryUserRightsStore();
    await store.saveConsent(consent());
    await store.saveConsent(consent({ uid: 'user-2', granted: false }));
    assert.equal((await store.listConsent('user-1')).length, 1);
    const req = createDeletionRequest({
      uid: 'user-1',
      authenticatedUid: 'user-1',
      confirmation: 'DELETE MY DATA',
      requestedCategories: ['profile'],
      now: NOW,
    });
    await store.saveDeletionRequest(req);
    assert.equal((await store.getDeletionRequest('user-1', req.id))?.id, req.id);
    assert.equal(await store.getDeletionRequest('user-2', req.id), null);
  });

  it('production without injected durable store fails closed 503', () => {
    assert.throws(
      () => resolveUserRightsStore({ env: { NODE_ENV: 'production', CLPA_USER_RIGHTS_STORE: 'firestore' } }),
      (err: unknown) => err instanceof UserRightsUnavailableError && err.status === 503,
    );
    assert.throws(
      () => resolveUserRightsStore({ env: { NODE_ENV: 'development' } }),
      (err: unknown) => err instanceof UserRightsUnavailableError && err.status === 503,
    );
    const injected = createInMemoryUserRightsStore();
    assert.throws(
      () => resolveUserRightsStore({ env: { NODE_ENV: 'production' }, store: injected }),
      /durable/i,
    );
  });
});

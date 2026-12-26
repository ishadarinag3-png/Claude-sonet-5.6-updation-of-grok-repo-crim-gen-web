import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateLessonAssessment,
  summarizeCanonicalProgress,
} from '../../lib/learner-progress';
import {
  createInitialProgressSyncState,
  enqueueProgressRetry,
  flushProgressRetryQueue,
  markProgressWriteSaved,
  clearUserRetryQueue,
  rollbackProgressMapEntry,
  type ProgressEntryPayload,
  type ProgressSyncState,
} from '../../lib/progress-sync';
import {
  DIARY_COURT_FORUMS,
  SEEDED_DIARY_MATTERS,
  createSyntheticDiaryMatter,
  recordMatterAdjournment,
  addPracticeTask,
  togglePracticeTask,
  groupMattersForCauseList,
  validateDiaryPersistenceRequest,
  formatLocalizedField,
} from '../../lib/advocate-diary';
import {
  COMMERCIAL_SAFETY_POLICY,
  DEFAULT_COMMERCIAL_TIERS,
  PHASE33_BASELINE_PRODUCTS,
  SEEDED_CHAMBER_MEMBERS,
  SEEDED_CHAMBER_TASKS,
  SEEDED_RESEARCH_FOLDERS,
  compilePrintableResearchBrief,
  createChamberDelegationTask,
  createResearchFolder,
  formatChamberText,
  validateCommercialTierConfig,
  validateFolderStoragePolicy,
} from '../../lib/chamber-workspace';

const asAny = (v: unknown) => v as never;

function flipping<T>(first: T, rest: T) {
  let reads = 0;
  return {
    get value() {
      reads += 1;
      return reads === 1 ? first : rest;
    },
    reads: () => reads,
  };
}

const payload: ProgressEntryPayload = {
  lessonId: 'm00-l01',
  courseSlug: 'module-0',
  completed: true,
  mcqScore: 2,
  mcqTotal: 2,
};

describe('infra-learner2 learner-progress fail-closed', () => {
  it('reads flipping/throwing getters once and rejects prototype answers', () => {
    const flip = flipping(1, 0);
    const answers: Record<string, unknown> = {};
    Object.defineProperty(answers, 'q1', { enumerable: true, get: () => flip.value });
    const r = evaluateLessonAssessment([{ id: 'q1', correctIndex: 1 }], asAny(answers));
    assert.equal(r.passed, true);
    assert.equal(flip.reads(), 1);

    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'q1', {
      enumerable: true,
      get() { throw new Error('boom'); },
    });
    assert.equal(evaluateLessonAssessment([{ id: 'q1', correctIndex: 1 }], asAny(throwing)).passed, false);

    const protoAnswers = Object.create({ q1: 1 });
    assert.equal(evaluateLessonAssessment([{ id: 'q1', correctIndex: 1 }], protoAnswers).answeredCount, 0);

    const protoQ = Object.create({ id: 'q1', correctIndex: 1 });
    assert.equal(evaluateLessonAssessment([protoQ], { q1: 1 }).passed, false);
  });

  it('rejects malformed/duplicate questions and non-integer answers', () => {
    const dup = evaluateLessonAssessment(
      [{ id: 'q1', correctIndex: 1 }, { id: 'q1', correctIndex: 1 }],
      { q1: 1 }
    );
    assert.equal(dup.passed, false);
    assert.equal(
      evaluateLessonAssessment([{ id: 'q1', correctIndex: 1 }], asAny({ q1: 1.5 })).answeredCount,
      0
    );
    assert.equal(
      evaluateLessonAssessment(asAny([{ id: '', correctIndex: 0 }]), { '': 0 }).passed,
      false
    );
    assert.equal(evaluateLessonAssessment(asAny(null), asAny(null)).passed, false);
    assert.equal(
      evaluateLessonAssessment([{ id: 'q1', correctIndex: -1 }], { q1: -1 }).passed,
      false
    );
  });

  it('counts only strict-true own completions; truthy/prototype/throwing rejected', () => {
    const courses = [{ lessons: [{ id: 'l1' }, { id: 'l2' }, { id: 'l1' }, { id: '' }] }];
    const throwingEntry: Record<string, unknown> = {};
    Object.defineProperty(throwingEntry, 'completed', { enumerable: true, get() { throw new Error('x'); } });
    const summary = summarizeCanonicalProgress(asAny(courses), asAny({
      l1: { completed: 'yes' },
      l2: Object.create({ completed: true }),
      'retired-1': { completed: 1 },
      'retired-2': throwingEntry,
    }));
    assert.equal(summary.totalLessons, 2);
    assert.equal(summary.completedLessons, 0);
    assert.deepEqual(summary.retiredCompletedIds, []);

    const protoCourse = Object.create({ lessons: [{ id: 'l9' }] });
    assert.equal(summarizeCanonicalProgress(asAny([protoCourse]), {}).totalLessons, 0);
    assert.equal(summarizeCanonicalProgress(asAny(null), asAny(null)).status, 'pending');
  });
});

describe('infra-learner2 progress-sync fail-closed', () => {
  it('bounds queue size and rejects bogus uid/payload declarations', () => {
    assert.equal(createInitialProgressSyncState(asAny(NaN)).maxQueueSize, 25);
    assert.equal(createInitialProgressSyncState(asAny(2.5)).maxQueueSize, 25);
    assert.equal(createInitialProgressSyncState(999999).maxQueueSize, 1000);

    const s0 = createInitialProgressSyncState();
    // uid containing ':' could collide with another user's queue id
    assert.equal(enqueueProgressRetry(s0, 'a:b', payload, 'err').pendingQueue.length, 0);
    assert.equal(enqueueProgressRetry(s0, '', payload, 'err').pendingQueue.length, 0);
    assert.equal(
      enqueueProgressRetry(s0, 'user-a', asAny({ ...payload, completed: 'yes' }), 'err').pendingQueue.length,
      0
    );
    assert.equal(
      enqueueProgressRetry(s0, 'user-a', { ...payload, mcqScore: 3 }, 'err').pendingQueue.length,
      0
    );
    assert.equal(
      enqueueProgressRetry(s0, 'user-a', asAny(Object.create(payload)), 'err').pendingQueue.length,
      0
    );
  });

  it('snapshots payload once; later mutation/getter flip cannot change queued write', () => {
    const flip = flipping('m00-l01', 'm99-l99');
    const evil: Record<string, unknown> = { ...payload };
    Object.defineProperty(evil, 'lessonId', { enumerable: true, get: () => flip.value });
    const s = enqueueProgressRetry(createInitialProgressSyncState(), 'user-a', asAny(evil), 'err', 3, 1000);
    assert.equal(s.pendingQueue[0].payload.lessonId, 'm00-l01');
    assert.equal(flip.reads(), 1);
    (payload as { lessonId: string }).lessonId = 'm00-l01';
  });

  it('never flushes another user\'s write, even with forged queue id/uid mismatch', async () => {
    let s = enqueueProgressRetry(createInitialProgressSyncState(), 'user-a', payload, 'err', 3, 1000);
    s = enqueueProgressRetry(s, 'user-b', { ...payload, lessonId: 'm01-l01' }, 'err', 3, 1000);
    const forged: ProgressSyncState = {
      ...s,
      status: asAny('bogus-status'),
      pendingQueue: [
        ...s.pendingQueue,
        // id claims user-a but uid is user-b: must be dropped, never written as user-a
        { id: 'user-a:m02-l01', uid: 'user-b', payload: { ...payload, lessonId: 'm02-l01' }, attempts: 1, maxAttempts: 3, lastError: 'x', queuedAt: 1 },
        { id: 'user-a:m03-l01', uid: 'user-a', payload: asAny({ ...payload, lessonId: 'm03-l01', completed: 'yes' }), attempts: 1, maxAttempts: 3, lastError: 'x', queuedAt: 1 },
      ],
    };
    const written: string[] = [];
    const res = await flushProgressRetryQueue(forged, 'user-a', async (p) => { written.push(p.lessonId); });
    assert.deepEqual(written, ['m00-l01']);
    assert.equal(res.nextState.pendingQueue.length, 1);
    assert.equal(res.nextState.pendingQueue[0].uid, 'user-b');
    assert.notEqual(res.nextState.status, 'bogus-status' as never);

    const noUid = await flushProgressRetryQueue(s, 'a:b', async () => { written.push('leak'); });
    assert.equal(noUid.succeededPayloads.length, 0);
    assert.deepEqual(written, ['m00-l01']);
  });

  it('markSaved/clear/rollback fail closed and do not leak across users', () => {
    let s = enqueueProgressRetry(createInitialProgressSyncState(), 'user-a', payload, 'err', 3, 1000);
    s = enqueueProgressRetry(s, 'user-b', { ...payload, lessonId: 'm01-l01' }, 'err', 3, 1000);
    const savedB = markProgressWriteSaved(s, 'user-b', 'm01-l01');
    assert.equal(savedB.pendingQueue.length, 1);
    assert.equal(savedB.pendingQueue[0].uid, 'user-a');
    assert.equal(savedB.status, 'saved'); // status is per-user; user-a entry remains queued untouched
    const bogus = markProgressWriteSaved(s, 'a:b', 'm00-l01');
    assert.equal(bogus.pendingQueue.length, 2);

    const clearedA = clearUserRetryQueue(s, 'user-a');
    assert.deepEqual(clearedA.pendingQueue.map((q) => q.uid), ['user-b']);
    assert.equal(clearedA.lastSavedLessonId, null);
    // invalid uid on sign-out clears everything rather than leaking
    assert.equal(clearUserRetryQueue(s, asAny(42)).pendingQueue.length, 0);

    const rolled = rollbackProgressMapEntry({ l1: { completed: true } }, '__proto__', asAny({ polluted: true }));
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf(rolled), Object.prototype);
  });
});

describe('infra-learner2 advocate-diary fail-closed', () => {
  const validMatter = {
    caseRefPlaceholder: 'SYN-2026-01',
    caseTitle: 'Synthetic Practice Matter',
    forumId: 'sangrur-sessions' as const,
    stage: 'Bail Arguments',
    nextHearingDate: '2026-12-28',
    linkedStatutoryId: 'map-crpc-438-bnss-482',
  };

  it('freezes seeded constants deeply', () => {
    assert.ok(Object.isFrozen(SEEDED_DIARY_MATTERS));
    assert.ok(Object.isFrozen(SEEDED_DIARY_MATTERS[0]));
    assert.ok(Object.isFrozen(SEEDED_DIARY_MATTERS[0].tasks));
    assert.ok(Object.isFrozen(SEEDED_DIARY_MATTERS[0].tasks[0]));
    assert.ok(Object.isFrozen(DIARY_COURT_FORUMS));
    assert.ok(Object.isFrozen(DIARY_COURT_FORUMS[0]));
    assert.ok(Object.isFrozen(DIARY_COURT_FORUMS[0].shortLabel));
  });

  it('rejects truthy flags, bogus status/owner declarations, impossible dates, prototype input', () => {
    assert.equal(createSyntheticDiaryMatter(asAny({ ...validMatter, containsConfidentialClientData: 'yes' })).ok, false);
    assert.equal(createSyntheticDiaryMatter(asAny({ ...validMatter, syntheticPracticeRecord: 'yes' })).ok, false);
    assert.equal(createSyntheticDiaryMatter(asAny({ ...validMatter, status: 'disposed_practice' })).ok, false);
    assert.equal(createSyntheticDiaryMatter(asAny({ ...validMatter, ownerUid: 'user-b' })).ok, false);
    assert.equal(createSyntheticDiaryMatter({ ...validMatter, nextHearingDate: '2026-02-30' }).ok, false);
    assert.equal(createSyntheticDiaryMatter(asAny(Object.create(validMatter))).ok, false);
    assert.equal(validateDiaryPersistenceRequest(asAny({ syntheticPracticeRecord: 1 })).ok, false);
    assert.equal(validateDiaryPersistenceRequest(asAny({ recordType: 'bogus', persistToUnencryptedLocalStorage: true })).ok, false);
    assert.equal(validateDiaryPersistenceRequest(asAny(null)).ok, false);
  });

  it('reads flipping getters once on create', () => {
    const flip = flipping('2026-12-28', '2026-02-30');
    const input: Record<string, unknown> = { ...validMatter };
    Object.defineProperty(input, 'nextHearingDate', { enumerable: true, get: () => flip.value });
    const r = createSyntheticDiaryMatter(asAny(input));
    assert.equal(r.ok, true);
    assert.equal(flip.reads(), 1);
  });

  it('rejects bogus matter status/synthetic declarations in adjournment/task/toggle/group', () => {
    const base = SEEDED_DIARY_MATTERS[0];
    const adj = { previousDate: '2026-12-20', nextDate: '2027-01-12', courtDirection: 'Adjourned synthetic', updatedStage: 'Arguments' };
    assert.equal(recordMatterAdjournment(asAny({ ...base, status: 'bogus' }), adj).ok, false);
    assert.equal(recordMatterAdjournment(asAny({ ...base, syntheticPracticeRecord: 'yes' }), adj).ok, false);
    assert.equal(recordMatterAdjournment(base, { ...adj, nextDate: '2027-02-30' }).ok, false);
    assert.equal(addPracticeTask(base, asAny({ title: 'Task title', dueDate: '2026-12-26', category: 'bogus' })).ok, false);
    assert.equal(addPracticeTask(base, { title: 'Task title', dueDate: '2026-13-01', category: 'filing_prep' }).ok, false);

    const toggled = togglePracticeTask(
      asAny({ ...base, tasks: [{ ...base.tasks[0], completed: 'yes' }] }),
      base.tasks[0].id
    );
    assert.equal(toggled.tasks.length, 0); // truthy completion invalidates the task

    const grouped = groupMattersForCauseList(
      asAny([base, { ...base, id: 'x-1', nextHearingDate: 'not-a-date' }, { ...base, id: base.id }]),
      '2026-12-20'
    );
    assert.equal(grouped.overdue.length + grouped.today.length + grouped.upcoming.length, 1);
    const badRef = groupMattersForCauseList(SEEDED_DIARY_MATTERS, '2026-02-30');
    assert.equal(badRef.overdue.length + badRef.today.length + badRef.upcoming.length, 0);
  });

  it('formatLocalizedField rejects prototype-carried text', () => {
    assert.equal(formatLocalizedField(asAny(Object.create({ en: 'X', pa: 'Y', hi: 'Z' })), 'en'), '');
    assert.equal(formatLocalizedField({ en: 'X', pa: 'Y', hi: 'Z' }, asAny('bogus')), 'X');
  });
});

describe('infra-learner2 chamber-workspace fail-closed', () => {
  it('freezes shared constants deeply', () => {
    for (const c of [SEEDED_RESEARCH_FOLDERS, SEEDED_CHAMBER_MEMBERS, SEEDED_CHAMBER_TASKS, DEFAULT_COMMERCIAL_TIERS, PHASE33_BASELINE_PRODUCTS]) {
      assert.ok(Object.isFrozen(c));
      assert.ok(Object.isFrozen(c[0]));
    }
    assert.ok(Object.isFrozen(SEEDED_RESEARCH_FOLDERS[0].bookmarks));
    assert.ok(Object.isFrozen(SEEDED_RESEARCH_FOLDERS[0].bookmarks[0].title));
    assert.ok(Object.isFrozen(DEFAULT_COMMERCIAL_TIERS[0].highlights));
    assert.ok(Object.isFrozen(COMMERCIAL_SAFETY_POLICY));
    assert.ok(Object.isFrozen(COMMERCIAL_SAFETY_POLICY.bciRule36Notice));
  });

  it('storage policy: truthy/bogus declarations never widen', () => {
    assert.equal(validateFolderStoragePolicy(asAny({ recordType: 'folder_id', containsConfidentialClientData: 'no' })).allowed, false);
    assert.equal(validateFolderStoragePolicy(asAny({ recordType: 'bogus', containsConfidentialClientData: false })).allowed, false);
    assert.equal(validateFolderStoragePolicy(asAny({ recordType: 'client_note', containsConfidentialClientData: false, isEncrypted: 'yes' })).allowed, false);
    assert.equal(validateFolderStoragePolicy(asAny(null)).allowed, false);
    assert.equal(validateFolderStoragePolicy({ recordType: 'folder_id', containsConfidentialClientData: false }).allowed, true);
  });

  it('folder/task creation rejects truthy flags, bogus role/priority, owner declarations, prototype input', () => {
    assert.equal(createResearchFolder(asAny({ nameEn: 'Valid Folder', containsConfidentialClientData: 'no' })).ok, false);
    assert.equal(createResearchFolder(asAny({ nameEn: 'Valid Folder', ownerUid: 'user-b' })).ok, false);
    assert.equal(createResearchFolder(asAny(Object.create({ nameEn: 'Valid Folder' }))).ok, false);
    assert.equal(createResearchFolder(asAny({ nameEn: 42 })).ok, false);

    const task = { titleEn: 'Verify checklist', assignedMemberId: SEEDED_CHAMBER_MEMBERS[0].id, courtVenueEn: 'Sangrur' };
    assert.equal(createChamberDelegationTask(asAny({ ...task, assignedMemberId: 'owner' })).ok, false);
    assert.equal(createChamberDelegationTask(asAny({ ...task, priority: 'urgent' })).ok, false);
    assert.equal(createChamberDelegationTask(asAny({ ...task, containsRealClientPii: 'no' })).ok, false);
    assert.equal(createChamberDelegationTask(asAny({ ...task, status: 'completed' })).ok, false);
    assert.equal(createChamberDelegationTask(asAny({ ...task, linkedStatuteId: 'map-bogus' })).ok, false);
    assert.equal(createChamberDelegationTask(task).ok, true);
  });

  it('brief never filing-ready; bogus verified bookmarks excluded; flipping getters read once', () => {
    const folder = SEEDED_RESEARCH_FOLDERS[0];
    const flip = flipping(folder.id, 'folder-other');
    const evil: Record<string, unknown> = { ...folder, filingReady: true };
    Object.defineProperty(evil, 'id', { enumerable: true, get: () => flip.value });
    const brief = compilePrintableResearchBrief(asAny(evil));
    assert.equal(brief.filingReady, false);
    assert.equal(brief.folderId, folder.id);
    assert.equal(flip.reads(), 1);

    const bogus = compilePrintableResearchBrief(asAny({
      ...folder,
      bookmarks: [
        { ...folder.bookmarks[0], id: 'bm-1', editorialStage: 'verified' },
        { ...folder.bookmarks[0], id: 'bm-2', isPublicReference: 'yes' },
        { ...folder.bookmarks[0], id: 'bm-1' },
      ],
    }));
    assert.equal(bogus.filingReady, false);
    assert.ok(bogus.readiness.excludedUnverifiedIds.includes('bm-1'));
    assert.equal(bogus.bookmarkCount, 1);
    assert.equal(compilePrintableResearchBrief(asAny(null)).bookmarkCount, 0);
  });

  it('tier config rejects truthy flags, string/fractional counts, owner/status declarations, prototype input', () => {
    assert.equal(validateCommercialTierConfig({ id: 'advocate', paymentProcessingEnabled: asAny('false') }).ok, false);
    assert.equal(validateCommercialTierConfig({ id: 'advocate', paidAiEnabled: asAny(0) }).ok, false);
    assert.equal(validateCommercialTierConfig({ id: 'advocate', monthlyPriceInr: asAny('499') }).ok, false);
    assert.equal(validateCommercialTierConfig({ id: 'advocate', monthlyPriceInr: 499.5 }).ok, false);
    assert.equal(validateCommercialTierConfig(asAny({ id: 'advocate', ownerUid: 'user-b' })).ok, false);
    assert.equal(validateCommercialTierConfig(asAny({ id: 'advocate', status: 'published' })).ok, false);
    assert.equal(validateCommercialTierConfig(asAny(Object.create({ id: 'advocate' }))).ok, false);
    assert.equal(validateCommercialTierConfig(asAny(null)).ok, false);
    const ok = validateCommercialTierConfig({ id: 'advocate', monthlyPriceInr: 499, researchFolderLimit: asAny(10), chamberSeatsIncluded: asAny(2) });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.tier.researchFolderLimit, 10);
      assert.equal(ok.tier.chamberSeatsIncluded, 2);
      // returned tier is a clone: mutating it cannot corrupt the frozen seed
      ok.tier.name.en = 'Hacked';
      assert.notEqual(DEFAULT_COMMERCIAL_TIERS[2].name.en, 'Hacked');
    }
    assert.equal(formatChamberText(asAny(Object.create({ en: 'X', pa: 'Y', hi: 'Z' })), 'en'), '');
  });
});

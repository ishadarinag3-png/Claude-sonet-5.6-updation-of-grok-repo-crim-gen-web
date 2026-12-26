import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, serverTimestamp, Timestamp } from 'firebase/firestore';

const OWNER = { uid: 'ownerUid', email: 'babbushergill73@gmail.com' };
const DELEG = { uid: 'delegatedUid', email: 'delegated@example.com' };
const LEARN = { uid: 'learnerUid', email: 'learner@example.com' };
const OTHER = { uid: 'otherUid', email: 'other@example.com' };
const past = Timestamp.fromDate(new Date('2026-01-01T00:00:00Z'));
let env;
const ctx = (u, verified = true) => env.authenticatedContext(u.uid, { email: u.email, email_verified: verified }).firestore();
const guest = () => env.unauthenticatedContext().firestore();
const profile = (u, role = 'student') => ({ uid: u.uid, displayName: 'Test User', email: u.email, preferredLanguage: 'en', themeMode: 'classical', role, createdAt: past, updatedAt: past });
const note = (uid) => ({ ownerId: uid, title: 'Note', content: 'Private content', category: 'note', createdAt: past, updatedAt: past });
const correction = (uid, extra = {}) => ({ targetType: 'judgment', targetId: 'j1', issueSummary: 'Citation appears incorrect here', reporterUid: uid, status: 'open', createdAt: past, updatedAt: past, ...extra });
const source = (uid, status = 'draft') => ({ sourceId: 'src1', issuer: 'PHHC', jurisdiction: 'Punjab', sourceClass: 'primary_official', officialUrl: 'https://example.gov.in/', permissions: 'link only', verificationDate: '2026-01-01', healthStatus: 'healthy', status, updatedByUid: uid, createdAt: past, updatedAt: past });
const audit = (u, extra = {}) => ({ actorUid: u.uid, actorEmail: u.email, action: 'update', entityType: 'sourceRegistry', entityId: 'src1', summary: 'Updated source registry', createdAt: serverTimestamp(), ...extra });

const judgment = (uid, status = 'draft', extra = {}) => ({ slug: 'test-judgment', caseTitle: 'Test v State', citation: '2026 Test 1', courtName: 'Punjab and Haryana High Court', bench: 'Division Bench', decisionDate: '2026-01-01', statutes: ['BNSS'], headnote: 'Headnote text here', fullSummary: 'Full summary text here', status, isSample: true, authorUid: uid, createdAt: past, updatedAt: past, ...extra });
const course = (uid, status = 'draft') => ({ slug: 'test-course', moduleNumber: 1, title: 'Test Course', subjectTag: 'Criminal', summary: 'Course summary text', status, orderIndex: 1, authorUid: uid, createdAt: past, updatedAt: past });
const roadmap = (uid, status = 'draft') => ({ stageCode: 'S01', orderIndex: 1, title: 'Test Stage', officeResponsible: 'Court Office', status, authorUid: uid, createdAt: past, updatedAt: past });
const precedent = (uid, id, reviewState = 'draft', extra = {}) => ({ precedentId: id, slug: 'test-precedent', court: 'Supreme Court', caseTypeNumberYear: 'Crl A 1 of 2026', title: 'Test Precedent', decisionDate: '2026-01-01', coram: 'Two Judges', applicableLaw: ['BNSS'], facts: 'Facts of the case here', issues: 'Issues in the case', petitionerArguments: 'Petitioner said', respondentArguments: 'Respondent said', reasoning: 'Reasoning of the court', ratio: 'Ratio of the case', disposition: 'Allowed', pinpoints: [{ para: 1 }], subsequentTreatment: 'Not checked yet', reviewedBindingStatus: 'sample_preview_unverified', punjabRelevance: 'Relevant in Punjab', unavailableFields: [], redactedOrConfidential: false, collectionTag: 'recent_order', revisionLabel: 'v1', reviewState, isSample: true, authorUid: uid, createdAt: past, updatedAt: past, ...extra });
const notice = (uid, id, editorialStatus = 'pending_review', extra = {}) => ({ noticeId: id, targetType: 'precedent', targetId: 'prec1', targetTitle: 'Test Precedent', changeType: 'textual_correction', revisionFrom: 'v1', revisionTo: 'v2', summary: 'Summary of change here', affectedLessons: [], affectedTranslations: [], affectedDiagrams: [], editorialStatus, authorUid: uid, createdAt: past, updatedAt: past, ...extra });
const revision = (uid, status = 'draft', extra = {}) => ({ targetType: 'judgment', targetId: 'j1', versionLabel: 'v2', title: 'Revision title', changeSummary: 'Change summary text here', status, authorUid: uid, createdAt: past, updatedAt: past, ...extra });
const intake = (uid, id, intakeStatus = 'staged_pending_review') => ({ intakeId: id, adapterId: 'phhc-adapter', tabKey: 'phhc', courtCode: 'PHHC', courtName: 'Punjab and Haryana High Court', documentClass: 'judgment', slug: 'intake-judgment', caseTitle: 'Intake v State', citation: '2026 Intake 1', caseNumbers: [], bench: 'Division Bench', decisionDate: '2026-01-01', statutes: ['BNSS'], headnote: 'Headnote text here', fullSummary: 'Full summary text here', officialSourceUrl: 'https://highcourtchd.gov.in/', contentHash: 'a'.repeat(64), canonicalKey: 'intake-key-1', revisionNumber: 1, isSample: true, affectedLessonSlugs: [], intakeStatus, authorUid: uid, createdAt: past, updatedAt: past });
const nowFields = (doc) => ({ ...doc, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-clpa-rules',
    // Rules are loaded by firebase-tools from firebase.json -> firestore.rules at emulator start.
    // (Reloading via PUT :securityRules returns 503 on this VM/emulator build; see report.)
    firestore: { host: '127.0.0.1', port: 18080 },
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  // clearFirestore() uses DELETE /emulator/v1/... which returns 503 on this VM/emulator
  // build (same for PUT :securityRules). Reseed by overwriting fixtures rules-disabled instead.
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const [col, id] of [['admins', OTHER.uid], ['admins', 'ghostUid'], ['corrections', 'corr2'], ['corrections', 'corr3'], ['corrections', 'corr4'], ['corrections', 'corr5'], ['sourceRegistry', 'src2'], ['sourceRegistry', 'src3'], ['sourceRegistry', 'src9'], ['auditEvents', 'ev2'], ['auditEvents', 'ev3'], ['auditEvents', 'ev4'], ['auditEvents', 'ev5'], ['auditEvents', 'ev6'], ['auditEvents', 'ev7'], ['auditEvents', 'ev8'], ['auditEvents', 'ev9'], ['auditEvents', 'ev10'], ['auditEvents', 'ev11'], ['auditEvents', 'ev12'], ['auditEvents', 'ev13'], ['auditEvents', 'ev14'], ['unknownCollection', 'x1'],
      ...['jDraftNew','jPubNew','jBadUrl'].map(id=>['judgments',id]),
      ...['cDraftNew','cPubNew'].map(id=>['courses',id]),
      ...['rDraftNew','rPubNew'].map(id=>['roadmapStages',id]),
      ...['precNew','precApproved','precForged','precSelf'].map(id=>['precedents',id]),
      ...['noticeNew','noticeApproved','noticeForged','noticeSelf'].map(id=>['studyChangeNotices',id]),
      ...['revNew','revApproved','revForged','revSelf'].map(id=>['contentRevisions',id]),
      ...['intakeNew','intakeApproved'].map(id=>['intakeItems',id]),
      ['auditEvents','ev15'],['auditEvents','ev16'],['plans','advocate'],['subscriptions','subNew'],
      ['corrections','corr6'],['corrections','corr7'],['sourceRegistry','srcHttp'],['sourceRegistry','srcBadUrl'],
      ['intakeItems','intakeBadUrl'],['citationAlertRules','alert1'],['citationAlertRules','alertStuffed'],
      ['citationAlertRules','alertBackdated'],['citationAlertRules','alertExtra']]) {
      await deleteDoc(doc(db, col, id));
    }
    await setDoc(doc(db, 'users', OWNER.uid), profile(OWNER, 'admin'));
    await setDoc(doc(db, 'users', DELEG.uid), profile(DELEG));
    await setDoc(doc(db, 'users', LEARN.uid), profile(LEARN));
    await setDoc(doc(db, 'users', OTHER.uid), profile(OTHER));
    await setDoc(doc(db, 'admins', DELEG.uid), { uid: DELEG.uid, email: DELEG.email, grantedAt: past });
    await setDoc(doc(db, 'users', LEARN.uid, 'notes', 'n1'), note(LEARN.uid));
    await setDoc(doc(db, 'users', LEARN.uid, 'progress', 'l1'), { ownerId: LEARN.uid, lessonId: 'l1', courseSlug: 'c1', completed: true, mcqScore: 1, mcqTotal: 2, updatedAt: past });
    await setDoc(doc(db, 'corrections', 'corr1'), correction(LEARN.uid));
    await setDoc(doc(db, 'sourceRegistry', 'src1'), source(DELEG.uid, 'draft'));
    await setDoc(doc(db, 'sourceRegistry', 'srcActive'), { ...source(OWNER.uid, 'active'), sourceId: 'srcActive' });
    await setDoc(doc(db, 'auditEvents', 'ev1'), { ...audit(DELEG), createdAt: past });
    await setDoc(doc(db, 'judgments', 'jDraft'), judgment(DELEG.uid, 'draft'));
    await setDoc(doc(db, 'judgments', 'jPublished'), { ...judgment(OWNER.uid, 'published'), slug: 'published-judgment' });
    await setDoc(doc(db, 'courses', 'courseDraft'), course(DELEG.uid, 'draft'));
    await setDoc(doc(db, 'courses', 'coursePublished'), { ...course(OWNER.uid, 'published'), slug: 'published-course' });
    await setDoc(doc(db, 'roadmapStages', 'stageDraft'), roadmap(DELEG.uid, 'draft'));
    await setDoc(doc(db, 'roadmapStages', 'stagePublished'), roadmap(OWNER.uid, 'published'));
    await setDoc(doc(db, 'precedents', 'precDraft'), precedent(DELEG.uid, 'precDraft', 'draft'));
    await setDoc(doc(db, 'precedents', 'precApprovedSeed'), precedent(OWNER.uid, 'precApprovedSeed', 'approved'));
    await setDoc(doc(db, 'studyChangeNotices', 'noticeDraft'), notice(DELEG.uid, 'noticeDraft'));
    await setDoc(doc(db, 'contentRevisions', 'revDraft'), revision(DELEG.uid, 'draft'));
    await setDoc(doc(db, 'intakeItems', 'intakeDraft'), intake(DELEG.uid, 'intakeDraft'));
    await setDoc(doc(db, 'plans', 'free'), { id: 'free', version: 1, status: 'published', name: { en: 'Free' }, tagline: { en: 'Preview' }, prices: [{ amount: 0 }], trialDays: 0, seatsIncluded: 1, features: [], quotas: {}, visibility: 'public', mode: 'preview', paymentProcessingEnabled: false, paidAiEnabled: false, updatedByUid: OWNER.uid, createdAt: past, updatedAt: past });
    await setDoc(doc(db, 'subscriptions', 'sub1'), { ownerUid: LEARN.uid, planId: 'free', status: 'preview' });
    await setDoc(doc(db, 'orgs', 'org1'), { name: 'Chamber', memberUids: [LEARN.uid] });
    await setDoc(doc(db, 'orgs', 'org1', 'members', LEARN.uid), { uid: LEARN.uid, role: 'member', status: 'active' });
    await setDoc(doc(db, 'courtAdapters', 'ca1'), { any: 'thing' });
  });
});

test('private learner data: owner/delegated/other/guest denied, learner allowed', async () => {
  const p = ['users', LEARN.uid, 'notes', 'n1'];
  await assertSucceeds(getDoc(doc(ctx(LEARN), ...p)));
  await assertSucceeds(getDoc(doc(ctx(LEARN, false), ...p))); // unverified read pinned
  for (const db of [ctx(OWNER), ctx(DELEG), ctx(OTHER), guest()]) await assertFails(getDoc(doc(db, ...p)));
  await assertFails(getDocs(collection(ctx(DELEG), 'users', LEARN.uid, 'notes')));
  await assertFails(setDoc(doc(ctx(DELEG), 'users', LEARN.uid, 'notes', 'n2'), { ...note(LEARN.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(OWNER), ...p)));
});

test('progress delete asymmetry pinned', async () => {
  await assertFails(getDoc(doc(ctx(OWNER), 'users', LEARN.uid, 'progress', 'l1')));
  // Delete now matches create/update: verified owner only (or bootstrapped owner).
  await assertFails(deleteDoc(doc(ctx(LEARN, false), 'users', LEARN.uid, 'progress', 'l1')));
  await assertSucceeds(deleteDoc(doc(ctx(OWNER), 'users', LEARN.uid, 'progress', 'l1')));
});

test('identity: unverified owner, role-only admin, grant mismatch denied; case-insensitive owner allowed', async () => {
  await assertFails(getDocs(collection(ctx(OWNER, false), 'admins')));
  const upper = env.authenticatedContext('xK9mQ2vLp8Rt4Zw7Nc3Hd6Fs1Bj5', { email: 'BabbuShergill73@Gmail.com', email_verified: true }).firestore();
  await assertSucceeds(getDocs(collection(upper, 'admins')));
  await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users', OTHER.uid), profile(OTHER, 'admin')); });
  await assertFails(getDocs(collection(ctx(OTHER), 'admins')));
  const mismatch = env.authenticatedContext(DELEG.uid, { email: 'wrong@example.com', email_verified: true }).firestore();
  await assertFails(setDoc(doc(mismatch, 'sourceRegistry', 'src2'), { ...source(DELEG.uid), sourceId: 'src2', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(DELEG, false), 'sourceRegistry', 'src2'), { ...source(DELEG.uid), sourceId: 'src2', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('admins: owner grant lifecycle, delegated cannot self-grant/revoke, update immutable', async () => {
  await assertFails(setDoc(doc(ctx(DELEG), 'admins', OTHER.uid), { uid: OTHER.uid, email: OTHER.email, grantedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'admins', DELEG.uid)));
  await assertFails(updateDoc(doc(ctx(OWNER), 'admins', DELEG.uid), { email: 'new@example.com' }));
  await assertSucceeds(setDoc(doc(ctx(OWNER), 'admins', OTHER.uid), { uid: OTHER.uid, email: OTHER.email, grantedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(OWNER), 'admins', 'ghostUid'), { uid: 'ghostUid', email: 'g@example.com', grantedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(ctx(OWNER), 'admins', DELEG.uid)));
  // revocation effective immediately
  await assertFails(setDoc(doc(ctx(DELEG), 'sourceRegistry', 'src9'), { ...source(DELEG.uid), sourceId: 'src9', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('corrections: reporter/owner read, delegated denied, owner-only update/delete', async () => {
  await assertSucceeds(getDoc(doc(ctx(LEARN), 'corrections', 'corr1')));
  await assertSucceeds(getDoc(doc(ctx(OWNER), 'corrections', 'corr1')));
  await assertFails(getDoc(doc(ctx(DELEG), 'corrections', 'corr1')));
  await assertFails(getDoc(doc(ctx(OTHER), 'corrections', 'corr1')));
  await assertFails(getDocs(collection(ctx(LEARN), 'corrections')));
  await assertSucceeds(getDocs(query(collection(ctx(LEARN), 'corrections'), where('reporterUid', '==', LEARN.uid))));
  await assertSucceeds(updateDoc(doc(ctx(OWNER), 'corrections', 'corr1'), { status: 'resolved', reviewerNotes: 'Fixed', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(ctx(LEARN), 'corrections', 'corr1'), { status: 'resolved', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'corrections', 'corr1')));
  // create: verified self open only
  await assertSucceeds(setDoc(doc(ctx(LEARN), 'corrections', 'corr2'), { ...correction(LEARN.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(LEARN), 'corrections', 'corr3'), { ...correction(LEARN.uid, { status: 'resolved' }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(LEARN), 'corrections', 'corr4'), { ...correction(OTHER.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  // reviewerNotes is owner-review output: reporter must not pre-fill it at create
  // (positives above: plain reporter create corr2, owner reviewerNotes update corr1)
  await assertFails(setDoc(doc(ctx(LEARN), 'corrections', 'corr5'), { ...correction(LEARN.uid, { reviewerNotes: 'injected' }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('source registry: delegated draft-only, public active read, owner any', async () => {
  await assertSucceeds(getDoc(doc(guest(), 'sourceRegistry', 'srcActive')));
  await assertFails(getDoc(doc(guest(), 'sourceRegistry', 'src1')));
  await assertSucceeds(getDoc(doc(ctx(DELEG), 'sourceRegistry', 'src1')));
  await assertSucceeds(updateDoc(doc(ctx(DELEG), 'sourceRegistry', 'src1'), { notes: 'checked', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(ctx(DELEG), 'sourceRegistry', 'src1'), { status: 'active', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(DELEG), 'sourceRegistry', 'src3'), { ...source(DELEG.uid, 'active'), sourceId: 'src3', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'sourceRegistry', 'src1')));
  await assertSucceeds(deleteDoc(doc(ctx(OWNER), 'sourceRegistry', 'src1')));
  await assertFails(getDocs(collection(guest(), 'sourceRegistry'))); // draft present poisons unconstrained list
});

test('audit: delegated write-only within delegated action/entity scope, owner publish allowed, https sourceUrl only, forgery/backdating/mutation denied', async () => {
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev2'), audit(DELEG)));
  await assertFails(getDoc(doc(ctx(DELEG), 'auditEvents', 'ev2')));
  await assertFails(getDocs(collection(ctx(DELEG), 'auditEvents')));
  await assertSucceeds(getDoc(doc(ctx(OWNER), 'auditEvents', 'ev1')));
  await assertFails(setDoc(doc(ctx(LEARN), 'auditEvents', 'ev3'), audit(LEARN)));
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev4'), audit(DELEG, { actorUid: OWNER.uid })));
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev5'), audit(DELEG, { actorEmail: OWNER.email })));
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev6'), { ...audit(DELEG), createdAt: past })); // backdating
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev7'), audit(DELEG, { action: 'publish', entityType: 'judgment', extra: 1 })));
  await assertFails(updateDoc(doc(ctx(OWNER), 'auditEvents', 'ev1'), { summary: 'tampered summary' }));
  await assertFails(deleteDoc(doc(ctx(OWNER), 'auditEvents', 'ev1')));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'auditEvents', 'ev1')));
  // Delegated audit scope pairs permitted actions with permitted entities
  // (in-scope positive: update/sourceRegistry ev2 above). Split the dimensions
  // so action-scope and entity-scope are pinned independently:
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev8'), audit(DELEG, { action: 'publish', entityType: 'judgment', entityId: 'j999', summary: 'Published a judgment' }))); // publish is owner-only
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev9'), audit(DELEG, { action: 'publish', summary: 'Published a source registry entry' }))); // action out, entity in scope
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev10'), audit(DELEG, { entityType: 'correction', entityId: 'corr1', summary: 'Updated a correction' }))); // entity out, action in scope
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev14'), audit(DELEG, { entityType: 'judgment', entityId: 'j999', summary: 'Updated a judgment' }))); // judgment entity in scope for update: ev8 fails on publish, not judgment
  // Sole owner is not scope-limited: publish/judgment succeeds for owner.
  await assertSucceeds(setDoc(doc(ctx(OWNER), 'auditEvents', 'ev11'), audit(OWNER, { action: 'publish', entityType: 'judgment', entityId: 'j999', summary: 'Published a judgment' })));
  // sourceUrl, when present, must be https (both otherwise in delegated scope):
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev12'), audit(DELEG, { sourceUrl: 'http://example.gov.in/source' })));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev13'), audit(DELEG, { sourceUrl: 'https://example.gov.in/source' })));
});

test('court adapters owner-only; default deny; invalid ids', async () => {
  await assertSucceeds(getDoc(doc(ctx(OWNER), 'courtAdapters', 'ca1')));
  await assertFails(getDoc(doc(ctx(DELEG), 'courtAdapters', 'ca1')));
  await assertFails(getDoc(doc(ctx(OWNER), 'unknownCollection', 'x1')));
  await assertFails(setDoc(doc(ctx(OWNER), 'unknownCollection', 'x1'), { a: 1 }));
  await assertFails(getDoc(doc(ctx(OWNER), 'auditEvents', 'bad id!')));
  assert.ok(true);
});


test('delegated draft-only: judgments/courses/roadmap cannot publish, edit or delete published', async () => {
  await assertSucceeds(getDoc(doc(guest(), 'judgments', 'jPublished')));
  await assertFails(getDoc(doc(guest(), 'judgments', 'jDraft')));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'judgments', 'jDraftNew'), nowFields(judgment(DELEG.uid, 'draft'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'judgments', 'jPubNew'), nowFields(judgment(DELEG.uid, 'published'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'judgments', 'jDraft'), { status: 'published', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(ctx(DELEG), 'judgments', 'jPublished'), { headnote: 'Tampered headnote text', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'judgments', 'jPublished')));
  await assertFails(setDoc(doc(ctx(DELEG), 'judgments', 'jBadUrl'), nowFields(judgment(DELEG.uid, 'draft', { officialSourceUrl: 'javascript:alert(1)' }))));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'courses', 'cDraftNew'), nowFields(course(DELEG.uid, 'draft'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'courses', 'cPubNew'), nowFields(course(DELEG.uid, 'published'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'courses', 'courseDraft'), { status: 'published', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'courses', 'coursePublished')));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'roadmapStages', 'rDraftNew'), nowFields(roadmap(DELEG.uid, 'draft'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'roadmapStages', 'rPubNew'), nowFields(roadmap(DELEG.uid, 'published'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'roadmapStages', 'stageDraft'), { status: 'published', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(ctx(DELEG), 'roadmapStages', 'stagePublished')));
});

test('delegated cannot publish precedent/study notice/content revision/intake', async () => {
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'precedents', 'precNew'), nowFields(precedent(DELEG.uid, 'precNew', 'draft'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'precedents', 'precApproved'), nowFields(precedent(DELEG.uid, 'precApproved', 'approved'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'precedents', 'precDraft'), { reviewState: 'approved', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(ctx(DELEG), 'precedents', 'precApprovedSeed'), { title: 'Tampered Precedent', updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'studyChangeNotices', 'noticeNew'), nowFields(notice(DELEG.uid, 'noticeNew'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'studyChangeNotices', 'noticeApproved'), nowFields(notice(DELEG.uid, 'noticeApproved', 'approved'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'studyChangeNotices', 'noticeDraft'), { editorialStatus: 'approved', updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'contentRevisions', 'revNew'), nowFields(revision(DELEG.uid, 'draft'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'contentRevisions', 'revApproved'), nowFields(revision(DELEG.uid, 'approved'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'contentRevisions', 'revDraft'), { status: 'approved', updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'intakeItems', 'intakeNew'), nowFields(intake(DELEG.uid, 'intakeNew'))));
  await assertFails(setDoc(doc(ctx(DELEG), 'intakeItems', 'intakeApproved'), nowFields(intake(DELEG.uid, 'intakeApproved', 'approved_published'))));
  await assertFails(updateDoc(doc(ctx(DELEG), 'intakeItems', 'intakeDraft'), { intakeStatus: 'approved_published', updatedAt: serverTimestamp() }));
});

test('reviewer forgery at create denied; self-attribution allowed', async () => {
  await assertFails(setDoc(doc(ctx(DELEG), 'precedents', 'precForged'), nowFields(precedent(DELEG.uid, 'precForged', 'draft', { reviewerUid: OWNER.uid }))));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'precedents', 'precSelf'), nowFields(precedent(DELEG.uid, 'precSelf', 'draft', { reviewerUid: DELEG.uid }))));
  await assertFails(setDoc(doc(ctx(DELEG), 'studyChangeNotices', 'noticeForged'), nowFields(notice(DELEG.uid, 'noticeForged', 'pending_review', { reviewerUid: OWNER.uid }))));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'studyChangeNotices', 'noticeSelf'), nowFields(notice(DELEG.uid, 'noticeSelf', 'pending_review', { reviewerUid: DELEG.uid }))));
  await assertFails(setDoc(doc(ctx(DELEG), 'contentRevisions', 'revForged'), nowFields(revision(DELEG.uid, 'draft', { reviewerUid: OWNER.uid, reviewNotes: 'Owner approved this' }))));
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'contentRevisions', 'revSelf'), nowFields(revision(DELEG.uid, 'draft', { reviewerUid: DELEG.uid }))));
});

test('commercial docs server-written only; own-record and org IDOR denied', async () => {
  await assertSucceeds(getDoc(doc(guest(), 'plans', 'free')));
  await assertFails(setDoc(doc(ctx(DELEG), 'plans', 'advocate'), { id: 'advocate' }));
  await assertSucceeds(getDoc(doc(ctx(LEARN), 'subscriptions', 'sub1')));
  await assertFails(getDoc(doc(ctx(OTHER), 'subscriptions', 'sub1')));
  await assertFails(getDoc(doc(ctx(DELEG), 'subscriptions', 'sub1')));
  await assertFails(setDoc(doc(ctx(LEARN), 'subscriptions', 'subNew'), { ownerUid: LEARN.uid, planId: 'advocate' }));
  await assertFails(updateDoc(doc(ctx(LEARN), 'subscriptions', 'sub1'), { planId: 'advocate' }));
  await assertFails(deleteDoc(doc(ctx(OWNER), 'subscriptions', 'sub1')));
  await assertSucceeds(getDoc(doc(ctx(LEARN), 'orgs', 'org1')));
  await assertFails(getDoc(doc(ctx(OTHER), 'orgs', 'org1')));
  await assertFails(getDoc(doc(ctx(DELEG), 'orgs', 'org1')));
  await assertFails(updateDoc(doc(ctx(LEARN), 'orgs', 'org1', 'members', LEARN.uid), { role: 'admin' }));
});

test('audit future-dating and out-of-scope delete action denied', async () => {
  const future = Timestamp.fromDate(new Date(Date.now() + 86400000));
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev15'), { ...audit(DELEG), createdAt: future }));
  await assertFails(setDoc(doc(ctx(DELEG), 'auditEvents', 'ev16'), audit(DELEG, { action: 'delete', summary: 'Deleted source registry entry' })));
});

// Residual-audit behavioural proof (emulator-unrun locally: no Java on VM;
// CI emulator run at exact head still owed, rules undeployed).
test('stored URL schemes: javascript: denied, http(s) official links allowed', async () => {
  await assertFails(setDoc(doc(ctx(LEARN), 'corrections', 'corr6'), { ...correction(LEARN.uid, { authoritativeSourceUrl: 'javascript:alert(1)' }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(ctx(LEARN), 'corrections', 'corr7'), { ...correction(LEARN.uid, { authoritativeSourceUrl: 'https://example.gov.in/order' }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  // Source registry deliberately allows plain-HTTP official portals, not other schemes.
  await assertSucceeds(setDoc(doc(ctx(DELEG), 'sourceRegistry', 'srcHttp'), { ...source(DELEG.uid), sourceId: 'srcHttp', officialUrl: 'http://example.gov.in/', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ctx(DELEG), 'sourceRegistry', 'srcBadUrl'), { ...source(DELEG.uid), sourceId: 'srcBadUrl', officialUrl: 'javascript:alert(1)', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  // Intake is https-only (lib verifyOfficialDestination parity).
  await assertFails(setDoc(doc(ctx(DELEG), 'intakeItems', 'intakeBadUrl'), nowFields({ ...intake(DELEG.uid, 'intakeBadUrl'), officialSourceUrl: 'http://highcourtchd.gov.in/' })));
});

test('citation alert rules: allowlist, no stuffed claims, no backdating, verified delete', async () => {
  const alert = (uid, extra = {}) => ({ id: 'alert1', ownerUid: uid, targetType: 'statute', watchQuery: 'BNSS 482', cadence: 'daily', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
  await assertSucceeds(setDoc(doc(ctx(LEARN), 'citationAlertRules', 'alert1'), alert(LEARN.uid)));
  await assertFails(setDoc(doc(ctx(LEARN), 'citationAlertRules', 'alertStuffed'), { ...alert(LEARN.uid), id: 'alertStuffed', entitlement: 'advocate' }));
  await assertFails(setDoc(doc(ctx(LEARN), 'citationAlertRules', 'alertExtra'), { ...alert(LEARN.uid), id: 'alertExtra', planId: 'advocate' }));
  await assertFails(setDoc(doc(ctx(LEARN), 'citationAlertRules', 'alertBackdated'), { ...alert(LEARN.uid), id: 'alertBackdated', createdAt: past }));
  await assertFails(deleteDoc(doc(ctx(LEARN, false), 'citationAlertRules', 'alert1')));
  await assertSucceeds(deleteDoc(doc(ctx(LEARN), 'citationAlertRules', 'alert1')));
});

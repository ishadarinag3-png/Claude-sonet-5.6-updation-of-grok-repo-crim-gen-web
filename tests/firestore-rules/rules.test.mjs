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
    for (const [col, id] of [['admins', OTHER.uid], ['admins', 'ghostUid'], ['corrections', 'corr2'], ['corrections', 'corr3'], ['corrections', 'corr4'], ['corrections', 'corr5'], ['sourceRegistry', 'src2'], ['sourceRegistry', 'src3'], ['sourceRegistry', 'src9'], ['auditEvents', 'ev2'], ['auditEvents', 'ev3'], ['auditEvents', 'ev4'], ['auditEvents', 'ev5'], ['auditEvents', 'ev6'], ['auditEvents', 'ev7'], ['auditEvents', 'ev8'], ['auditEvents', 'ev9'], ['auditEvents', 'ev10'], ['auditEvents', 'ev11'], ['auditEvents', 'ev12'], ['auditEvents', 'ev13'], ['auditEvents', 'ev14'], ['unknownCollection', 'x1']]) {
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
  await assertSucceeds(deleteDoc(doc(ctx(OWNER), 'users', LEARN.uid, 'progress', 'l1')));
});

test('identity: unverified owner, role-only admin, grant mismatch denied; case-insensitive owner allowed', async () => {
  await assertFails(getDocs(collection(ctx(OWNER, false), 'admins')));
  const upper = env.authenticatedContext('x1', { email: 'BabbuShergill73@Gmail.com', email_verified: true }).firestore();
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

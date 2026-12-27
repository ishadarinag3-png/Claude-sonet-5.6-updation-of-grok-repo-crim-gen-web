import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decodeHashTargetId } from '@/lib/navigation/hash-target';
import { parseBranchStore } from '@/lib/practice-lab/branch-store';
import { createInitialBranchState } from '@/lib/practice-lab/matter-workflow';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Residuals from the sec-next2 audit:
// (1) CollapsibleHomeSection called decodeURIComponent(hash) unguarded, so a
//     malformed fragment (e.g. '#%') threw URIError inside the effect and
//     broke the mobile collapse / deep-link handling.
// (2) usePracticeBranch cast localStorage JSON to BranchStoreMap at four
//     sites with only shallow presence checks, so malformed nested branch
//     state (wrong types, unknown enums, __proto__ keys, unbounded arrays)
//     reached rendering, the reducer and Firestore sync unchecked.
// Both must fail closed: never throw, discard malformed persisted state.
describe('security: hash target decode fails closed', () => {
  it('decodes legitimate fragments', () => {
    assert.equal(decodeHashTargetId('courses'), 'courses');
    assert.equal(decodeHashTargetId('#courses'), 'courses');
    assert.equal(decodeHashTargetId('section%20one'), 'section one');
    assert.equal(decodeHashTargetId('%E0%A8%AA%E0%A9%B0%E0%A8%9C%E0%A8%BE%E0%A8%AC'), 'ਪੰਜਾਬ');
  });

  it('never throws on malformed percent-encoding, falls back to the raw id', () => {
    for (const hash of ['%', '%zz', '%E0%A4%A', '100%', 'a%2']) {
      assert.equal(decodeHashTargetId(hash), hash);
    }
  });

  it('rejects empty, non-string and oversized fragments', () => {
    assert.equal(decodeHashTargetId(''), null);
    assert.equal(decodeHashTargetId('#'), null);
    assert.equal(decodeHashTargetId(undefined), null);
    assert.equal(decodeHashTargetId(null), null);
    assert.equal(decodeHashTargetId(42), null);
    assert.equal(decodeHashTargetId('x'.repeat(513)), null);
  });

  it('component uses the safe helper, not raw decodeURIComponent', () => {
    const src = read('components/home/CollapsibleHomeSection.tsx');
    assert.match(src, /decodeHashTargetId/);
    assert.doesNotMatch(src, /decodeURIComponent\(/);
  });
});

function validStore() {
  const main = createInitialBranchState('branch-main', 'Primary Bail & Filing Journey');
  return { activeBranchId: main.branchId, branches: { [main.branchId]: main } };
}

describe('security: persisted practice branch store fails closed', () => {
  it('round-trips a legitimate store and strips unknown fields', () => {
    const store = validStore();
    assert.deepEqual(parseBranchStore(JSON.stringify(store)), store);
    const withExtra = JSON.parse(JSON.stringify(store));
    withExtra.extra = 'x';
    withExtra.branches['branch-main'].injected = { evil: true };
    assert.deepEqual(parseBranchStore(withExtra), store);
  });

  it('rejects non-objects, bad JSON and missing active branch', () => {
    assert.equal(parseBranchStore(null), null);
    assert.equal(parseBranchStore('not json'), null);
    assert.equal(parseBranchStore('[]'), null);
    assert.equal(parseBranchStore({ activeBranchId: 'nope', branches: {} }), null);
    const store = validStore();
    assert.equal(
      parseBranchStore({ activeBranchId: 'branch-other', branches: store.branches }),
      null,
    );
  });

  it('rejects malformed nested branch fields instead of casting them', () => {
    const mutations: Array<(b: Record<string, unknown>) => void> = [
      (b) => { b.branchVersion = '9999'; },
      (b) => { b.branchVersion = 0; },
      (b) => { b.branchVersion = 1.5; },
      (b) => { b.outcomeStatus = 'pwned'; },
      (b) => { b.draftFields = { courtHeading: 42 }; },
      (b) => { b.attachedIds = 'syn-att-a'; },
      (b) => { b.submittedRevisions = [{ revisionNumber: '1' }]; },
      (b) => { b.activeObjection = { id: 'x' }; },
      (b) => { b.latestOrder = { orderId: 'x', nextHearingDate: 123 }; },
      (b) => { b.tasks = [{ id: 't', status: 'done-ish' }]; },
      (b) => { b.actionLog = [{ sequence: 1, actionType: 'rm-rf' }]; },
      (b) => { b.courtroomEvaluations = [{ status: 'great' }]; },
      (b) => { delete b.draftBody; },
      (b) => { b.branchLabel = 'x'.repeat(10001); },
    ];
    for (const mutate of mutations) {
      const store = JSON.parse(JSON.stringify(validStore()));
      mutate(store.branches['branch-main']);
      assert.equal(parseBranchStore(store), null);
    }
  });

  it('rejects prototype-pollution keys and key/id mismatch', () => {
    const polluted = JSON.parse(
      '{"activeBranchId":"__proto__","branches":{"__proto__":{"polluted":true}}}',
    );
    assert.equal(parseBranchStore(polluted), null);
    const store = JSON.parse(JSON.stringify(validStore()));
    store.branches['branch-main'].draftFields = JSON.parse('{"__proto__":{"polluted":true}}');
    assert.equal(parseBranchStore(store), null);
    const mismatched = JSON.parse(JSON.stringify(validStore()));
    mismatched.branches = { 'branch-other': mismatched.branches['branch-main'] };
    mismatched.activeBranchId = 'branch-other';
    assert.equal(parseBranchStore(mismatched), null);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  it('hook validates at every persisted-state read site', () => {
    const src = read('components/practice-lab/usePracticeBranch.ts');
    assert.match(src, /parseBranchStore/);
    assert.doesNotMatch(src, /as BranchStoreMap/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeLessonProgressEntry,
  parsePersistedGuestProgress,
} from '@/lib/learner-progress';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Residual from the sec-next4 audit: AcademyProvider parsed the persisted
// guest-progress map ('clpa_guest_progress_v1') with only shallow checks —
// Boolean(entry.completed) made the string "false" count as completed,
// Number(entry.mcqTotal) produced NaN scores that rendered as "NaN/NaN" and
// could be pushed to Firestore on sign-in merge, array entries became
// phantom progress, mangled keys collided ("a/b" vs "ab"), a "__proto__"
// key mutated the map's prototype instead of becoming an entry, and the
// raw text / entry count were unbounded. Persisted state is untrusted:
// parse must fail closed, mirroring last-visited / branch-store.
describe('security: persisted guest progress fails closed', () => {
  it('accepts a legitimate writer-shaped map unchanged', () => {
    const raw = JSON.stringify({
      'lesson-1': {
        completed: true,
        mcqScore: 4,
        mcqTotal: 5,
        courseSlug: 'module-1-fir',
      },
      lesson_2: {
        completed: false,
        mcqScore: 0,
        mcqTotal: 0,
        courseSlug: '',
      },
    });
    assert.deepEqual(parsePersistedGuestProgress(raw), {
      'lesson-1': {
        completed: true,
        mcqScore: 4,
        mcqTotal: 5,
        courseSlug: 'module-1-fir',
      },
      lesson_2: {
        completed: false,
        mcqScore: 0,
        mcqTotal: 0,
        courseSlug: '',
      },
    });
  });

  it('rejects non-boolean completed instead of truthiness coercion', () => {
    for (const completed of ['false', 'true', 1, 0, null, undefined]) {
      const raw = JSON.stringify({
        'lesson-1': { completed, mcqScore: 1, mcqTotal: 2, courseSlug: 'm' },
      });
      assert.deepEqual(parsePersistedGuestProgress(raw), {}, String(completed));
    }
  });

  it('rejects non-finite / non-number scores instead of yielding NaN', () => {
    for (const bad of ['abc', '4', null, true, [], {}]) {
      const raw = JSON.stringify({
        'lesson-1': { completed: true, mcqScore: bad, mcqTotal: 5, courseSlug: 'm' },
        'lesson-2': { completed: true, mcqScore: 1, mcqTotal: bad, courseSlug: 'm' },
      });
      assert.deepEqual(parsePersistedGuestProgress(raw), {}, JSON.stringify(bad));
    }
    // JSON overflow literal parses to Infinity; clamp, never propagate.
    const overflow = parsePersistedGuestProgress(
      '{"lesson-1":{"completed":true,"mcqScore":1e999,"mcqTotal":1e999,"courseSlug":"m"}}',
    );
    assert.deepEqual(overflow, {
      'lesson-1': { completed: true, mcqScore: 100, mcqTotal: 100, courseSlug: 'm' },
    });
    // Score can never exceed total; negatives clamp to zero.
    assert.deepEqual(
      parsePersistedGuestProgress(
        '{"lesson-1":{"completed":true,"mcqScore":9,"mcqTotal":5,"courseSlug":"m"},' +
          '"lesson-2":{"completed":false,"mcqScore":-3,"mcqTotal":-1,"courseSlug":"m"}}',
      ),
      {
        'lesson-1': { completed: true, mcqScore: 5, mcqTotal: 5, courseSlug: 'm' },
        'lesson-2': { completed: false, mcqScore: 0, mcqTotal: 0, courseSlug: 'm' },
      },
    );
  });

  it('rejects array / scalar entries and unsafe or mangling keys', () => {
    const raw = JSON.stringify({
      'lesson-1': [],
      'lesson-2': 'done',
      'a/b': { completed: true, mcqScore: 1, mcqTotal: 1, courseSlug: 'm' },
      ab: { completed: true, mcqScore: 1, mcqTotal: 1, courseSlug: 'm' },
      __proto__: { completed: true, mcqScore: 1, mcqTotal: 1, courseSlug: 'm' },
      constructor: { completed: true, mcqScore: 1, mcqTotal: 1, courseSlug: 'm' },
      ['x'.repeat(129)]: {
        completed: true,
        mcqScore: 1,
        mcqTotal: 1,
        courseSlug: 'm',
      },
    });
    const parsed = parsePersistedGuestProgress(raw);
    assert.deepEqual(Object.keys(parsed), ['ab']);
    assert.equal(Object.getPrototypeOf(parsed), Object.prototype);
    assert.equal(({} as Record<string, unknown>).completed, undefined);
  });

  it('bounds raw size and entry count before trusting the map', () => {
    assert.deepEqual(parsePersistedGuestProgress('x'.repeat(262_145)), {});
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 1001; i += 1) {
      many[`lesson-${i}`] = {
        completed: false,
        mcqScore: 0,
        mcqTotal: 1,
        courseSlug: 'm',
      };
    }
    assert.deepEqual(parsePersistedGuestProgress(JSON.stringify(many)), {});
    assert.deepEqual(parsePersistedGuestProgress(null), {});
    assert.deepEqual(parsePersistedGuestProgress(undefined), {});
    assert.deepEqual(parsePersistedGuestProgress('not json'), {});
    assert.deepEqual(parsePersistedGuestProgress('[]'), {});
    assert.deepEqual(parsePersistedGuestProgress('"lesson-1"'), {});
  });

  it('drops a non-slug courseSlug to empty rather than persisting it onward', () => {
    const raw = JSON.stringify({
      'lesson-1': {
        completed: true,
        mcqScore: 1,
        mcqTotal: 1,
        courseSlug: 'javascript:alert(1)',
      },
      'lesson-2': {
        completed: true,
        mcqScore: 1,
        mcqTotal: 1,
        courseSlug: 'x'.repeat(121),
      },
    });
    const parsed = parsePersistedGuestProgress(raw);
    assert.equal(parsed['lesson-1'].courseSlug, '');
    assert.equal(parsed['lesson-2'].courseSlug, '');
  });

  it('normalises a single runtime (Firestore) entry with the same rules', () => {
    assert.deepEqual(
      normalizeLessonProgressEntry({
        completed: true,
        mcqScore: 3,
        mcqTotal: 4,
        courseSlug: 'module-2',
      }),
      { completed: true, mcqScore: 3, mcqTotal: 4, courseSlug: 'module-2' },
    );
    assert.equal(
      normalizeLessonProgressEntry({
        completed: 'false',
        mcqScore: Number.NaN,
        mcqTotal: 4,
        courseSlug: 'module-2',
      }),
      null,
    );
    assert.equal(normalizeLessonProgressEntry(null), null);
    assert.equal(normalizeLessonProgressEntry([]), null);
  });

  it('AcademyProvider routes persisted and Firestore progress through the guard', () => {
    const src = read('components/AcademyProvider.tsx');
    assert.match(src, /parsePersistedGuestProgress/);
    assert.match(src, /normalizeLessonProgressEntry/);
    assert.doesNotMatch(src, /Boolean\(entry\.completed\)/);
    assert.doesNotMatch(src, /Number\(d\.mcqScore/);
    assert.doesNotMatch(src, /Number\(d\.mcqTotal/);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { PHASE_03_ACADEMY_COURSES } from '@/lib/curriculum-phase03';

const IDS = ['m05-l02','m06-l01','m06-l02','m07-l01','m07-l02','m08-l01','m08-l02','m09-l01','m10-l01'];
const lessons = PHASE_03_ACADEMY_COURSES.flatMap((c) => c.lessons);

describe('course Hindi draft staging (QP-COURSE)', () => {
  it('stages 9/9 full Hindi bodies replacing stubs, unverified', () => {
    for (const id of IDS) {
      const l = lessons.find((x) => x.id === id);
      assert.ok(l, id);
      assert.ok(l.contentHi.length > 5000, `${id} body`);
      assert.match(l.contentHi, /[\u0900-\u097F]/);
      assert.match(l.contentHi, /legal and language review pending/);
      assert.deepEqual(l.hindiDraft, {
        sourceUnitId: `QP-COURSE-${id}-HI-01`,
        status: 'draft_unverified', verified: false, filingReady: false,
        review: 'legal_and_language_review_pending',
      });
    }
  });
  it('leaves other lessons without hindiDraft metadata', () => {
    assert.equal(lessons.filter((l) => l.hindiDraft).length, 9);
  });
  it('renders honest draft label in Hindi mode', () => {
    const src = readFileSync('components/LessonDetailClient.tsx', 'utf8');
    assert.match(src, /Hindi draft — legal and language review pending/);
    assert.match(src, /lesson\.hindiDraft\.sourceUnitId/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACADEMIC_STUDY_PHASES } from '../../lib/academic-phases/registry';
import { AC01_CHAPTERS } from '../../lib/academic-phases/ac01-phase01';
import {
  ACADEMIC_PHASE_IDS_BY_LESSON,
  AC01_LESSON_KEYS,
} from '../../lib/academic-phases/lesson-link-index';

/**
 * Lesson-route slimming: LessonDetailClient must decide companion-panel
 * rendering from the generated lesson-link-index, never by importing the
 * full academic registry / AC01 content. Fails if the projection drifts.
 */
describe('Academic lesson link index slimming (lesson payload)', () => {
  it('projection exactly matches registry lessonLinks', () => {
    const expected: Record<string, string[]> = {};
    for (const phase of ACADEMIC_STUDY_PHASES) {
      for (const link of phase.lessonLinks) {
        const key = `${link.courseSlug}/${link.lessonSlug}`;
        (expected[key] ??= []).push(phase.academicPhase);
      }
    }
    assert.deepEqual(ACADEMIC_PHASE_IDS_BY_LESSON, expected);
  });

  it('AC01 keys exactly match chapter lesson links', () => {
    const expected = [
      ...new Set(
        AC01_CHAPTERS.map((c) => `${c.existingCourseSlug}/${c.existingParentLessonSlug}`)
      ),
    ].sort();
    assert.deepEqual(AC01_LESSON_KEYS, expected);
  });

  it('lesson/course clients do not import heavy data modules', () => {
    for (const file of ['components/LessonDetailClient.tsx', 'components/CourseOverviewClient.tsx']) {
      const src = readFileSync(join(process.cwd(), file), 'utf8');
      assert.doesNotMatch(src, /academic-phases\/registry/);
      assert.doesNotMatch(src, /ac01-phase01/);
      assert.doesNotMatch(src, /import \{[^}]*ACADEMY_COURSES/);
    }
  });
});

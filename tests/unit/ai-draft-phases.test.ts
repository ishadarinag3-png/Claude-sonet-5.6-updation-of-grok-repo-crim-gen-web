import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACADEMIC_STUDY_PHASES, getAcademicStudyPhasesForLesson } from '../../lib/academic-phases/registry';
import { ACADEMY_COURSES } from '../../lib/legal-data';

const drafts = ACADEMIC_STUDY_PHASES.filter((p) => p.sourceModel === 'OpenHands AI agent');

describe('AI-drafted study companions', () => {
  it('includes AC32 and AC34', () => {
    for (const id of ['AC32', 'AC34']) assert.ok(drafts.some((p) => p.academicPhase === id), id);
  });

  for (const phase of drafts) {
    it(`${phase.academicPhase} has 25 sections, a real lesson link and the draft label`, () => {
      assert.equal(phase.sections.length, 25);
      assert.equal(phase.statusBadge, 'Draft — Legal Verification Pending');
      assert.match(phase.verificationBanner, /not reviewed by a lawyer/);
      for (const link of phase.lessonLinks) {
        const course = ACADEMY_COURSES.find((c) => c.slug === link.courseSlug);
        assert.ok(course?.lessons.some((l) => l.slug === link.lessonSlug), link.lessonSlug);
        assert.ok(getAcademicStudyPhasesForLesson(link.courseSlug, link.lessonSlug).includes(phase));
      }
      const text = phase.sections.map((s) => s.content).join(' ');
      assert.doesNotMatch(text, /[\u0900-\u097F]/);
    });
  }
});

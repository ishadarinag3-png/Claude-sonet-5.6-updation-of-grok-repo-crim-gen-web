import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AC32_SECTIONS, AC32_STUDY_PHASE } from '../../lib/academic-phases/ac32-phase32';
import { ACADEMIC_STUDY_PHASES, getAcademicStudyPhasesForLesson } from '../../lib/academic-phases/registry';

describe('AC32 General Exceptions companion', () => {
  it('is registered between AC31 and AC33 and linked to its lesson', () => {
    const ids = ACADEMIC_STUDY_PHASES.map((p) => p.academicPhase);
    assert.equal(ids.indexOf('AC32'), ids.indexOf('AC31') + 1);
    assert.equal(ids.indexOf('AC33'), ids.indexOf('AC32') + 1);
    const [link] = AC32_STUDY_PHASE.lessonLinks;
    assert.ok(getAcademicStudyPhasesForLesson(link.courseSlug, link.lessonSlug).includes(AC32_STUDY_PHASE));
  });

  it('has 25 ordered sections and stays labelled as an unverified draft', () => {
    assert.deepEqual(
      AC32_SECTIONS.map((s) => s.code),
      Array.from({ length: 25 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`)
    );
    assert.equal(AC32_STUDY_PHASE.statusBadge, 'Draft — Legal Verification Pending');
    const text = AC32_SECTIONS.map((s) => s.content).join('\n');
    assert.doesNotMatch(text, /[\u0900-\u097F]/);
    assert.doesNotMatch(text, /\|\s*-{3,}/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACADEMIC_STUDY_PHASES, getAcademicStudyPhase, getAcademicStudyPhasesForLesson } from '../../lib/academic-phases/registry';
import { ACADEMY_COURSES } from '../../lib/legal-data';
import { AC32_STUDY_PHASE } from '../../lib/academic-phases/ac32-phase32';
import { OPERATIONAL_STUDY_PHASES } from '../../lib/academic-phases/operational-supplements';

describe('Independent supplemental academic drafts', () => {
  it('adds AC32 and AC34–40 while preserving registry sequence and all canonical lesson links', () => {
    assert.equal(ACADEMIC_STUDY_PHASES.length, 46);
    assert.deepEqual(ACADEMIC_STUDY_PHASES.map((phase) => phase.academicPhase), [
      ...Array.from({length: 39}, (_, i) => 'AC' + String(i + 2).padStart(2, '0')),
      // Monkey operational supplements re-homed under OPS34–OPS40
      // (AC34–AC40 are the repo3 legal companions); CLPAV4 phase
      // numbers 34–40 are preserved on the OPS records.
      ...Array.from({length: 7}, (_, i) => 'OPS' + String(i + 34)),
    ]);
    for (const phase of [AC32_STUDY_PHASE, ...OPERATIONAL_STUDY_PHASES]) {
      assert.equal(getAcademicStudyPhase(phase.academicPhase), phase);
      for (const link of phase.lessonLinks) {
        assert.ok(ACADEMY_COURSES.some((course) => course.slug === link.courseSlug && course.lessons.some((lesson) => lesson.slug === link.lessonSlug)));
        assert.ok(getAcademicStudyPhasesForLesson(link.courseSlug, link.lessonSlug).includes(phase));
      }
    }
  });
  it('adds 25 researched accessibility sections and 28 operational study sections, with English and Gurmukhi content', () => {
    assert.equal(AC32_STUDY_PHASE.sections.length, 25);
    assert.equal(OPERATIONAL_STUDY_PHASES.length, 7);
    assert.equal(OPERATIONAL_STUDY_PHASES.reduce((n, phase) => n + phase.sections.length, 0), 28);
    for (const phase of [AC32_STUDY_PHASE, ...OPERATIONAL_STUDY_PHASES]) {
      for (const [i, section] of phase.sections.entries()) {
        assert.equal(section.code, 'S' + String(i + 1).padStart(2, '0'));
        assert.ok(section.contentEn && section.contentEn.length > 140);
        assert.ok(section.contentPa && section.contentPa.length > 100);
        assert.match(section.contentPa, /[\u0a00-\u0a7f]/);
        assert.doesNotMatch(section.contentPa, /[\u0900-\u097f]/);
        assert.ok(section.titlePa);
      }
      assert.equal(phase.sourceWordCount, 0, 'No imported monograph was available');
      assert.match(phase.verificationBanner, /not an imported monograph, legal approval/);
      assert.equal(phase.statusBadge, 'Draft — Legal Verification Pending');
    }
    assert.equal(AC32_STUDY_PHASE.studyKind, 'legal-access');
    assert.ok(OPERATIONAL_STUDY_PHASES.every((phase) => phase.studyKind === 'operational'));
  });
  it('includes direct primary source references and explicit unresolved legal/local checks in AC32', () => {
    const references = AC32_STUDY_PHASE.sections.flatMap((section) => section.references ?? []);
    for (const host of ['www.indiacode.nic.in', 'upload.indiacode.nic.in', 'highcourtchd.gov.in', 'sangrur.dcourts.gov.in', 'services.ecourts.gov.in', 'www.w3.org']) {
      assert.ok(references.some((ref) => new URL(ref.url).hostname === host), 'Missing reference: ' + host);
    }
    assert.ok(AC32_STUDY_PHASE.sections.some((s) => s.contentEn?.includes('Gazette') && s.contentEn?.includes('pending')));
    assert.ok(AC32_STUDY_PHASE.sections.some((s) => s.contentEn?.includes('FILING-READY: FALSE')));
    assert.ok(AC32_STUDY_PHASE.sourceGaps.some((gap) => gap.includes('No original Gemini source monograph')));
  });
});

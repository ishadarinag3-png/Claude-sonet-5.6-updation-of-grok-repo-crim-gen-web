import { AC01_CHAPTERS, AC01_PHASE_META, getAc01Stats } from './academic-phases/ac01-phase01';
import { ACADEMIC_STUDY_PHASES, countAcademicPhaseWords } from './academic-phases/registry';
import { ACADEMY_COURSES } from './legal-data';

export function buildCourseCatalog() {
  return ACADEMY_COURSES.map(({ lessons, ...course }) => ({
    ...course,
    lessons: lessons.map((l) => ({
      id: l.id,
      slug: l.slug,
      courseSlug: l.courseSlug,
      title: l.title,
      titlePa: l.titlePa,
      titleHi: l.titleHi,
      summary: l.summary,
      governingStatute: l.governingStatute,
      whichOffice: l.whichOffice,
    })),
  }));
}

export function buildAcademicPhaseIndex() {
  return {
    ac01: {
      meta: AC01_PHASE_META,
      stats: getAc01Stats(),
      lessonLinks: AC01_CHAPTERS.map((chapter) => ({
        courseSlug: chapter.existingCourseSlug,
        lessonSlug: chapter.existingParentLessonSlug,
      })),
    },
    phases: ACADEMIC_STUDY_PHASES.map((p) => ({
      academicPhase: p.academicPhase,
      clpavPhase: p.clpavPhase,
      titleEn: p.titleEn,
      titlePa: p.titlePa,
      statusBadge: p.statusBadge,
      verificationBanner: p.verificationBanner,
      sourceModel: p.sourceModel,
      lessonLinks: p.lessonLinks,
      sectionCount: p.sections.length,
      wordCount: countAcademicPhaseWords(p),
    })),
  };
}

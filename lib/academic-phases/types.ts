/**
 * Shared types for the Academic Phases Deep Study Companion (AC02 onward).
 * AC01 keeps its own original types in ./ac01-phase01.ts untouched.
 */

export interface AcademicSourceReference {
  name: string;
  url: string;
  note: string;
}

export interface AcademicPhaseSection {
  code: string;
  title: string;
  content: string;
  titlePa?: string;
  /** Optional Hindi (Devanagari) draft; absent until commissioned/reviewed. */
  titleHi?: string;
  contentEn?: string;
  contentPa?: string;
  /** Optional Hindi (Devanagari) draft body; absent until commissioned/reviewed. */
  contentHi?: string;
  references?: AcademicSourceReference[];
}

export interface AcademicPhaseLessonLink {
  courseSlug: string;
  lessonSlug: string;
}

export interface AcademicStudyPhase {
  academicPhase: string;
  clpavPhase: number;
  proposedChapterId: string;
  titleEn: string;
  titlePa: string;
  statusBadge: string;
  verificationBanner: string;
  sourceModel: string;
  sourceWordCount: number;
  studyKind?: 'legal-access' | 'operational';
  stageCodes: string[];
  sourceGaps: string[];
  documentTitleLines: string[];
  lessonLinks: AcademicPhaseLessonLink[];
  sections: AcademicPhaseSection[];
}

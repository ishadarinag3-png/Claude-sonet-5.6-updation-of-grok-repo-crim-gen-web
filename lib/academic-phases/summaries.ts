import index from '../generated/academic-phase-index.json';
import type { AcademicStudyPhase } from './types';

export type AcademicPhaseSummary = Pick<
  AcademicStudyPhase,
  | 'academicPhase'
  | 'clpavPhase'
  | 'titleEn'
  | 'titlePa'
  | 'statusBadge'
  | 'verificationBanner'
  | 'sourceModel'
  | 'lessonLinks'
> & { sectionCount: number; wordCount: number };

export const AC01_SUMMARY = index.ac01;
export const ACADEMIC_PHASE_SUMMARIES: AcademicPhaseSummary[] = index.phases;

type Link = { courseSlug: string; lessonSlug: string };
const linksTo = (courseSlug: string, lessonSlug: string) => (link: Link) =>
  link.courseSlug === courseSlug && link.lessonSlug === lessonSlug;

export const hasAc01Chapters = (courseSlug: string, lessonSlug: string) =>
  AC01_SUMMARY.lessonLinks.some(linksTo(courseSlug, lessonSlug));

export const getAcademicStudyPhasesForLesson = (courseSlug: string, lessonSlug: string) =>
  ACADEMIC_PHASE_SUMMARIES.filter((phase) => phase.lessonLinks.some(linksTo(courseSlug, lessonSlug)));

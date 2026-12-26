import catalog from './generated/course-catalog.json';
import type { AcademyCourse, PracticalLesson } from './legal-reference';

export type CatalogLesson = Pick<
  PracticalLesson,
  | 'id'
  | 'slug'
  | 'courseSlug'
  | 'title'
  | 'titlePa'
  | 'titleHi'
  | 'summary'
  | 'governingStatute'
  | 'whichOffice'
>;

export type CatalogCourse = Omit<AcademyCourse, 'lessons'> & { lessons: CatalogLesson[] };

export const COURSE_CATALOG: CatalogCourse[] = catalog;

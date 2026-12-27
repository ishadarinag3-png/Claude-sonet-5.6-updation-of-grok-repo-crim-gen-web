'use client';

import dynamic from 'next/dynamic';
import type { AcademyCourse, PracticalLesson } from '@/lib/legal-data';

// Code-split (perf12): the lesson detail page statically imported its
// whole client (237 gzip kB measured, 248 budget at 90bc759). Loading
// it via next/dynamic inside this tiny client wrapper keeps that JS
// out of First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on, content/copy/languages/
// design are verbatim, and the server-resolved course (sibling lessons
// already omitted) and lesson props forward unchanged. The legal-data
// import is type-only and erased.
const LessonDetailClient = dynamic(
  () => import('@/components/LessonDetailClient').then((m) => m.LessonDetailClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function LessonDetailLazy({
  course,
  lesson,
}: {
  course: AcademyCourse;
  lesson: PracticalLesson;
}) {
  return <LessonDetailClient course={course} lesson={lesson} />;
}

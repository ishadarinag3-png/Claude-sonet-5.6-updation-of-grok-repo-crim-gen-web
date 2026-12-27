'use client';

import dynamic from 'next/dynamic';
import type { AcademyCourse } from '@/lib/legal-data';

// Code-split (perf12): the course overview page statically imported
// its whole client (200 gzip kB measured, 209 budget at 90bc759).
// Loading it via next/dynamic inside this tiny client wrapper keeps
// that JS out of First Load (dynamic in a Server Component preloads
// and still counts — measured in perf7); SSR stays on, content/copy/
// languages/design are verbatim, and the server-resolved course prop
// forwards unchanged. The legal-data import is type-only and erased.
const CourseOverviewClient = dynamic(
  () => import('@/components/CourseOverviewClient').then((m) => m.CourseOverviewClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function CourseOverviewLazy({ course }: { course: AcademyCourse }) {
  return <CourseOverviewClient course={course} />;
}

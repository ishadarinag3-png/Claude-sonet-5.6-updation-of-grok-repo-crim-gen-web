'use client';

import dynamic from 'next/dynamic';

// Code-split (perf11): /courses statically imported its whole client
// (213 gzip kB route budget at c365818). Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and Roman design are verbatim.
const CoursesDirectoryClient = dynamic(
  () => import('@/components/CoursesDirectoryClient').then((m) => m.CoursesDirectoryClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function CoursesDirectoryLazy() {
  return <CoursesDirectoryClient />;
}

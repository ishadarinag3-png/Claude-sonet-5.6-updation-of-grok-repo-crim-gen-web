'use client';

import dynamic from 'next/dynamic';

// Code-split (perf13): /notebook was a whole-page client body
// statically importing AcademyProvider/ui-strings/course-metadata,
// putting the route at 208 kB First Load (203 gzip kB page-entry)
// at c8b1e0b — the heaviest remaining guest route. The page body
// moved verbatim to NotebookClient and loads via next/dynamic
// inside this tiny client wrapper (dynamic in a Server Component
// preloads and still counts — measured in perf7); SSR stays on and
// content, copy, languages and design are verbatim.
const NotebookClient = dynamic(
  () => import('@/components/notebook/NotebookClient').then((m) => m.NotebookClient),
  { loading: () => <div className="min-h-[600px]" /> },
);

export function NotebookLazy() {
  return <NotebookClient />;
}

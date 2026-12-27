'use client';

import dynamic from 'next/dynamic';

// Code-split (perf7): PracticeTutorClient statically imports the full
// practice-tutor-analytics library and the corpora behind it, which put
// this noindex owner/demo route at 340-364 kB First Load. Loading it
// via next/dynamic inside this tiny client wrapper keeps that JS out
// of First Load so the shared shell paints first (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR stays
// on and content, copy, languages and design are verbatim.
const PracticeTutorClient = dynamic(
  () => import('@/components/tutor/PracticeTutorClient').then((m) => m.PracticeTutorClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function PracticeTutorLazy() {
  return <PracticeTutorClient />;
}

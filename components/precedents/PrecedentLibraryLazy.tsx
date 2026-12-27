'use client';

import dynamic from 'next/dynamic';

// Code-split (perf11): /precedents statically imported its whole client
// (239 gzip kB route budget at c365818). Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and Roman design are verbatim.
const PrecedentLibraryClient = dynamic(
  () => import('@/components/precedents/PrecedentLibraryClient').then((m) => m.PrecedentLibraryClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function PrecedentLibraryLazy() {
  return <PrecedentLibraryClient />;
}

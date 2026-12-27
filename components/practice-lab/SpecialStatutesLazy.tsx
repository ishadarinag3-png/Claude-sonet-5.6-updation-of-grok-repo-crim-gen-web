'use client';

import dynamic from 'next/dynamic';

// Code-split (perf11): /special-statutes statically imported its whole client
// (210 gzip kB route budget at c365818). Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and Roman design are verbatim.
const SpecialStatutesClient = dynamic(
  () => import('@/components/practice-lab/SpecialStatutesClient').then((m) => m.SpecialStatutesClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function SpecialStatutesLazy() {
  return <SpecialStatutesClient />;
}

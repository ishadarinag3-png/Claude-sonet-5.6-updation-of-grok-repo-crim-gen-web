'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): /legal/notices statically imported its whole
// client, putting the route at 197 kB First Load at 61a4194. Loading
// it via next/dynamic inside this tiny client wrapper keeps that JS
// out of First Load (dynamic in a Server Component preloads and
// still counts — measured in perf7); SSR stays on and content, copy,
// languages and design are verbatim.
const LegalNoticesClient = dynamic(
  () => import('@/components/legal/LegalNoticesClient').then((m) => m.LegalNoticesClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function LegalNoticesLazy() {
  return <LegalNoticesClient />;
}

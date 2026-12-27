'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): the reading toolbar statically pulls
// ui-strings into any server page that renders it
// (/development-roadmap 210 kB, /design-system 207 kB First Load at
// 61a4194). Loading it via next/dynamic inside this tiny client
// wrapper keeps that JS out of First Load (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR
// stays on and the showJurisdiction prop forwards unchanged.
const ReadingToolbar = dynamic(
  () => import('@/components/ui/ReadingToolbar').then((m) => m.ReadingToolbar),
  { loading: () => <div aria-hidden="true" className="min-h-14" /> },
);

export function ReadingToolbarLazy({ showJurisdiction = true }: { showJurisdiction?: boolean }) {
  return <ReadingToolbar showJurisdiction={showJurisdiction} />;
}

'use client';

import dynamic from 'next/dynamic';

// Code-split (perf8): CourtWorkflowsClient statically imports its full data/logic
// library and the corpora behind it, which put this route at 287 kB
// First Load at c58c228. Loading it via next/dynamic inside this tiny
// client wrapper keeps that JS out of First Load so the shared shell
// paints first (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and design are verbatim.
const CourtWorkflowsClient = dynamic(
  () => import('@/components/workflows/CourtWorkflowsClient').then((m) => m.CourtWorkflowsClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function CourtWorkflowsLazy() {
  return <CourtWorkflowsClient />;
}

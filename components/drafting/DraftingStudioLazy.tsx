'use client';

import dynamic from 'next/dynamic';

// Code-split (perf9): DraftingStudioClient statically imports its full data/logic
// library and the corpora behind it, which put /drafting-studio at 214 kB
// First Load at 098c983. Loading it via next/dynamic inside this tiny
// client wrapper keeps that JS out of First Load so the shared shell
// paints first (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and design are verbatim.
const DraftingStudioClient = dynamic(
  () => import('@/components/drafting/DraftingStudioClient').then((m) => m.DraftingStudioClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function DraftingStudioLazy() {
  return <DraftingStudioClient />;
}

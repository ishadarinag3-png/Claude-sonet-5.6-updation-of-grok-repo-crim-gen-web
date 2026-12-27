'use client';

import dynamic from 'next/dynamic';

// Code-split (perf8): JudgmentSearchClient statically imports its full
// search libraries and the corpora behind them, and the below-the-fold
// GroupedSearchPrototype was dynamic-imported from the Server
// Component page, which preloads and still counts — together 253 kB
// First Load at c58c228. Loading both via next/dynamic inside this
// tiny client wrapper keeps that JS out of First Load so the shared
// shell paints first (measured in perf7); SSR stays on and content,
// copy, languages and design are verbatim.
const JudgmentSearchClient = dynamic(
  () => import('@/components/research/JudgmentSearchClient').then((m) => m.JudgmentSearchClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

// Below-the-fold prototype panel: code-split so its JS is not in the
// judgment-search First Load bundle (SSR stays on, content unchanged).
const GroupedSearchPrototype = dynamic(
  () => import('@/components/research/GroupedSearchPrototype').then((m) => m.GroupedSearchPrototype),
  { loading: () => <div aria-hidden="true" className="min-h-[240px]" /> },
);

export function JudgmentSearchLazy() {
  return (
    <>
      <JudgmentSearchClient />
      <GroupedSearchPrototype />
    </>
  );
}

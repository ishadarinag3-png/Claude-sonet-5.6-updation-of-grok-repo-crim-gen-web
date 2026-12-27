'use client';

import dynamic from 'next/dynamic';

// Code-split (perf9): Studio statically imports the advanced-practice
// glossary/training corpora, which put /advanced-practice/[phase] at
// 235 kB First Load at 098c983. Loading it via next/dynamic inside
// this tiny client wrapper keeps that JS out of First Load so the
// server-rendered phase header and chapter list paint first (dynamic
// in a Server Component preloads and still counts — measured in
// perf7); SSR stays on, the phase prop is forwarded unchanged, and
// content, copy, languages and design are verbatim.
const Studio = dynamic(
  () => import('@/components/advanced-practice/Studio').then((m) => m.Studio),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function StudioLazy({ phase }: { phase: number }) {
  return <Studio phase={phase} />;
}

'use client';

import dynamic from 'next/dynamic';

// Code-split (perf8): PunjabPracticeLabClient statically imports its
// full practice-lab libraries and the corpora behind them, which put
// this route at 264 kB First Load at c58c228. Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load so the shared shell paints first (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR stays
// on, the server-parsed initialTab is forwarded unchanged, and
// content, copy, languages and design are verbatim.
const PunjabPracticeLabClient = dynamic(
  () =>
    import('@/components/practice-lab/PunjabPracticeLabClient').then(
      (m) => m.PunjabPracticeLabClient,
    ),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

type PracticeTab = 'tracker' | 'drafting' | 'courtroom' | 'hearing-desk' | 'localities';

export function PunjabPracticeLabLazy({ initialTab }: { initialTab?: PracticeTab }) {
  return <PunjabPracticeLabClient initialTab={initialTab} />;
}

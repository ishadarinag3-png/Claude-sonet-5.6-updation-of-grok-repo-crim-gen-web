'use client';

import dynamic from 'next/dynamic';

// Code-split (perf11): /daily-judgments statically imported its whole client
// (223 gzip kB route budget at c365818). Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on and content, copy,
// languages and Roman design are verbatim.
const DailyJudgmentsClient = dynamic(
  () => import('@/components/daily-judgments/DailyJudgmentsClient').then((m) => m.DailyJudgmentsClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function DailyJudgmentsLazy() {
  return <DailyJudgmentsClient />;
}

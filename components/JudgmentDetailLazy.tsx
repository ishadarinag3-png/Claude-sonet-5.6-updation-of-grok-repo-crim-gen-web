'use client';

import dynamic from 'next/dynamic';
import type { JudgmentRecord } from '@/lib/sample-judgments';

// Code-split (perf12): the judgment detail page statically imported
// its whole client (197 gzip kB measured, 205 budget at 90bc759).
// Loading it via next/dynamic inside this tiny client wrapper keeps
// that JS out of First Load (dynamic in a Server Component preloads
// and still counts — measured in perf7); SSR stays on, content/copy/
// languages/design are verbatim, and the server-resolved slug and
// archive record forward unchanged. The sample-judgments import is
// type-only and erased.
const JudgmentDetailClient = dynamic(
  () => import('@/components/JudgmentDetailClient').then((m) => m.JudgmentDetailClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function JudgmentDetailLazy({
  slug,
  initialJudgment,
}: {
  slug: string;
  initialJudgment: JudgmentRecord | null;
}) {
  return <JudgmentDetailClient slug={slug} initialJudgment={initialJudgment} />;
}

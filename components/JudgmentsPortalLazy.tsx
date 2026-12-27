'use client';

import dynamic from 'next/dynamic';
import type { JudgmentSearchFilter } from '@/lib/judgments-search';

// Code-split (perf8): JudgmentsPortalClient statically imports the
// judgments archive/search libraries and the corpora behind them,
// which put this route at 282 kB First Load at c58c228. Loading it
// via next/dynamic inside this tiny client wrapper keeps that JS out
// of First Load so the shared shell paints first (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR stays
// on, the server-parsed initialFilter is forwarded unchanged, and
// content, copy, languages and design are verbatim.
const JudgmentsPortalClient = dynamic(
  () => import('@/components/JudgmentsPortalClient').then((m) => m.JudgmentsPortalClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function JudgmentsPortalLazy({
  initialFilter,
}: {
  initialFilter?: Partial<JudgmentSearchFilter>;
}) {
  return <JudgmentsPortalClient initialFilter={initialFilter} />;
}

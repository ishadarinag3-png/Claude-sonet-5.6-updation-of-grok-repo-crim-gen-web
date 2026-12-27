'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): see DirectoryLazy — the progress island
// statically pulled the shared shell into the /advanced-practice
// page entry. SSR stays on; props forward unchanged.
const PracticeProgress = dynamic(
  () => import('@/components/advanced-practice/Progress').then((m) => m.PracticeProgress),
  { loading: () => <div aria-hidden="true" className="min-h-24" /> },
);

export function PracticeProgressLazy({ id, total }: { id?: string; total?: number }) {
  return <PracticeProgress id={id} total={total} />;
}

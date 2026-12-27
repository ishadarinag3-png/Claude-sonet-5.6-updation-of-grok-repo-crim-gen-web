'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): see DirectoryLazy — the study-time island
// statically pulled the shared shell into the /advanced-practice
// page entry. SSR stays on; props forward unchanged.
const StudyTime = dynamic(
  () => import('@/components/advanced-practice/StudyTime').then((m) => m.StudyTime),
  { loading: () => <div aria-hidden="true" className="min-h-24" /> },
);

export function StudyTimeLazy({ track }: { track?: boolean }) {
  return <StudyTime track={track} />;
}

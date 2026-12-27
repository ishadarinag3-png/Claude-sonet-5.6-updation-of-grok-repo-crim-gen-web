'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): the final-phase labs statically import the
// demo core, putting /development-roadmap at 210 kB First Load at
// 61a4194. Loading them via next/dynamic inside this tiny client
// wrapper keeps that JS out of First Load (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR
// stays on and cases/records props forward unchanged.
const FinalPhaseLabs = dynamic(
  () => import('@/components/development/FinalPhaseLabs').then((m) => m.FinalPhaseLabs),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

type PracticeCase = { id: string; title: string; pa: string; fact: string; missing: string; options: { text: string; score: number; feedback: string }[] };
type RecordFixture = { id: string; title: string; text: string; source: string; version: string; public: boolean; approved: boolean; withdrawn: boolean; tags: string[] };

export function FinalPhaseLabsLazy({ cases, records }: { cases: PracticeCase[]; records: RecordFixture[] }) {
  return <FinalPhaseLabs cases={cases} records={records} />;
}

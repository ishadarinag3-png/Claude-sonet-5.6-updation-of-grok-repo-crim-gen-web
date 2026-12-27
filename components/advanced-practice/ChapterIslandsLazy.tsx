'use client';

import dynamic from 'next/dynamic';
import type { Chapter } from '@/lib/advanced-practice/catalogue';

// Code-split (perf12): the advanced chapter page (193 gzip kB
// measured, 201 budget at 90bc759) and phase page (190/200)
// statically imported these client islands, each of which reaches
// AcademyProvider + ui-strings, pulling the shared shell into the
// page entry. Loading them via next/dynamic inside this tiny client
// wrapper keeps that JS out of First Load (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR
// stays on, the server-rendered headings/copy and all island content
// are verbatim, and props forward unchanged. The catalogue import is
// type-only and erased.
const ChapterReader = dynamic(
  () => import('@/components/advanced-practice/ChapterReader').then((m) => m.ChapterReader),
  { loading: () => <div aria-hidden="true" className="min-h-[400px]" /> },
);
const PracticeProgress = dynamic(
  () => import('@/components/advanced-practice/Progress').then((m) => m.PracticeProgress),
  { loading: () => <div aria-hidden="true" className="min-h-[120px]" /> },
);
const StudyTime = dynamic(
  () => import('@/components/advanced-practice/StudyTime').then((m) => m.StudyTime),
  { loading: () => <div aria-hidden="true" className="min-h-[80px]" /> },
);

export function ChapterReaderLazy({ chapter }: { chapter: Chapter }) {
  return <ChapterReader chapter={chapter} />;
}

export function PracticeProgressLazy({ id, total }: { id?: string; total?: number }) {
  return <PracticeProgress id={id} total={total} />;
}

export function StudyTimeLazy({ track = false }: { track?: boolean }) {
  return <StudyTime track={track} />;
}

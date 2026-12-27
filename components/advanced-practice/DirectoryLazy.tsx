'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): the /advanced-practice directory island
// statically pulled the shared AcademyProvider/ui-strings shell into
// the server page entry (196 kB First Load at 61a4194). Loading it
// via next/dynamic inside this tiny client wrapper keeps that JS out
// of First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on, cards/entries props
// forward unchanged, and content and design are verbatim.
const Directory = dynamic(
  () => import('@/components/advanced-practice/Directory').then((m) => m.Directory),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

interface Entry { id: string; phase: number; title: string; pa: string; search: string }
interface Card { number: number; title: string; pa: string; description: string; studio: string; count: number }

export function DirectoryLazy({ cards, entries }: { cards: Card[]; entries: Entry[] }) {
  return <Directory cards={cards} entries={entries} />;
}

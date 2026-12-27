'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): the artwork island statically pulls
// ui-strings into any server page that renders it
// (/development-roadmap, /design-system). Loading it via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still
// counts — measured in perf7); SSR stays on, so the priority image
// preload is still emitted in the server HTML, and the priority
// prop (default true, as in LadyJusticeArtwork) forwards unchanged.
const LadyJusticeArtwork = dynamic(
  () => import('@/components/LadyJusticeArtwork').then((m) => m.LadyJusticeArtwork),
  { loading: () => <div aria-hidden="true" className="min-h-[320px]" /> },
);

export function LadyJusticeArtworkLazy({ priority = true }: { priority?: boolean } = {}) {
  return <LadyJusticeArtwork priority={priority} />;
}

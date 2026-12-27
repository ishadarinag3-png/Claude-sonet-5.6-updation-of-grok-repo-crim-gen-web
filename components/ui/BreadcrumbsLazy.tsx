'use client';

import dynamic from 'next/dynamic';
import type { BreadcrumbItem, ChapterLink } from '@/components/ui/Breadcrumbs';

// Code-split (perf10): breadcrumbs statically pull ui-strings into
// any server page that renders them (/design-system 207 kB First
// Load at 61a4194). Loading via next/dynamic inside this tiny
// client wrapper keeps that JS out of First Load (dynamic in a
// Server Component preloads and still counts — measured in perf7);
// SSR stays on and all props forward unchanged.
const Breadcrumbs = dynamic(
  () => import('@/components/ui/Breadcrumbs').then((m) => m.Breadcrumbs),
  { loading: () => <div aria-hidden="true" className="min-h-16" /> },
);

export function BreadcrumbsLazy(props: {
  items: BreadcrumbItem[];
  parentHref: string;
  parentLabel: string;
  courseHref?: string;
  courseLabel?: string;
  showRoadmapReturn?: boolean;
  previousChapter?: ChapterLink | null;
  nextChapter?: ChapterLink | null;
}) {
  return <Breadcrumbs {...props} />;
}

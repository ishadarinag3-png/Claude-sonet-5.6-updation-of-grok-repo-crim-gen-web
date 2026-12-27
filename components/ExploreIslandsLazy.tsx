'use client';

import dynamic from 'next/dynamic';
import type { BreadcrumbItem, ChapterLink } from '@/components/ui/Breadcrumbs';
import type { StatusKind } from '@/components/ui/StatusIndicator';

// Code-split (perf12): the explore page (193 gzip kB measured, 204
// budget at 90bc759) statically imported Breadcrumbs/StatusIndicator/
// EmptyState, each of which reaches AcademyProvider + ui-strings,
// pulling the shared shell into the page entry. Loading them via
// next/dynamic inside this tiny client wrapper keeps that JS out of
// First Load (dynamic in a Server Component preloads and still counts
// — measured in perf7); SSR stays on, the server-rendered topic
// content/copy/languages/design are verbatim, and props forward
// unchanged. The Breadcrumbs/StatusIndicator imports are type-only
// and erased.
const Breadcrumbs = dynamic(
  () => import('@/components/ui/Breadcrumbs').then((m) => m.Breadcrumbs),
  { loading: () => <div aria-hidden="true" className="min-h-[64px]" /> },
);
const StatusIndicator = dynamic(
  () => import('@/components/ui/StatusIndicator').then((m) => m.StatusIndicator),
  { loading: () => <span aria-hidden="true" className="inline-block min-h-[24px]" /> },
);
const EmptyState = dynamic(
  () => import('@/components/ui/States').then((m) => m.EmptyState),
  { loading: () => <div aria-hidden="true" className="min-h-[200px]" /> },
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

export function StatusIndicatorLazy({
  kind,
  label,
  className,
}: {
  kind: StatusKind;
  label?: string;
  className?: string;
}) {
  return <StatusIndicator kind={kind} label={label} className={className} />;
}

export function EmptyStateLazy(props: {
  headingLevel?: 2 | 3;
  title: string;
  description: string;
  statusKind?: StatusKind;
  statusLabel?: string;
  actionHref?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return <EmptyState {...props} />;
}

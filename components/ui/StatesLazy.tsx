'use client';

import dynamic from 'next/dynamic';
import type { StatusKind } from '@/components/ui/StatusIndicator';

// Code-split (perf10): see BreadcrumbsLazy — the empty/loading/error
// states statically pull ui-strings into the /design-system page
// entry. SSR stays on; all props forward unchanged.
const EmptyState = dynamic(
  () => import('@/components/ui/States').then((m) => m.EmptyState),
  { loading: () => <div aria-hidden="true" className="min-h-40" /> },
);
const LoadingState = dynamic(
  () => import('@/components/ui/States').then((m) => m.LoadingState),
  { loading: () => <div aria-hidden="true" className="min-h-40" /> },
);
const ErrorState = dynamic(
  () => import('@/components/ui/States').then((m) => m.ErrorState),
  { loading: () => <div aria-hidden="true" className="min-h-40" /> },
);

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

export function LoadingStateLazy(props: { label?: string; rows?: number }) {
  return <LoadingState {...props} />;
}

export function ErrorStateLazy(props: {
  headingLevel?: 2 | 3;
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return <ErrorState {...props} />;
}

'use client';

import dynamic from 'next/dynamic';
import type { StatusKind } from '@/components/ui/StatusIndicator';

// Code-split (perf10): see BreadcrumbsLazy — status indicators
// statically pull ui-strings into the /design-system page entry.
// SSR stays on; kind/label/className forward unchanged.
const StatusIndicator = dynamic(
  () => import('@/components/ui/StatusIndicator').then((m) => m.StatusIndicator),
  { loading: () => <span aria-hidden="true" className="inline-block min-h-6 min-w-16" /> },
);

export function StatusIndicatorLazy({ kind, label, className }: { kind: StatusKind; label?: string; className?: string }) {
  return <StatusIndicator kind={kind} label={label} className={className} />;
}

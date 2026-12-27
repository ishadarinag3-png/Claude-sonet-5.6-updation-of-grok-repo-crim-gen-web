'use client';

import dynamic from 'next/dynamic';
import type { PlanConfig } from '@/lib/commercial/plans';

// Code-split (perf11): /pricing statically imported its whole client
// (202 gzip kB route budget at c365818). Loading it via next/dynamic
// inside this tiny client wrapper keeps that JS out of First Load
// (dynamic in a Server Component preloads and still counts —
// measured in perf7); SSR stays on, content/copy/languages/design
// are verbatim, and the server-resolved plans/paymentsEnabled props
// forward unchanged (payments remain off; the PlanConfig import is
// type-only and erased).
const PricingPreviewClient = dynamic(
  () => import('@/components/pricing/PricingPreviewClient').then((m) => m.PricingPreviewClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function PricingPreviewLazy({
  plans,
  paymentsEnabled,
}: {
  plans: PlanConfig[];
  paymentsEnabled: boolean;
}) {
  return <PricingPreviewClient plans={plans} paymentsEnabled={paymentsEnabled} />;
}

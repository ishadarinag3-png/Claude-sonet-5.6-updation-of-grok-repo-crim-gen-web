import type { Metadata } from 'next';
import { PricingPreviewClient } from '@/components/pricing/PricingPreviewClient';
import { SEED_PLANS, resolveCommercialMode } from '@/lib/commercial/plans';

export const metadata: Metadata = {
  title: 'Pricing Preview — Coming Soon',
  description:
    'Preview of planned Criminal Law Practice Academy plans. Payments are not enabled and no purchase is offered.',
  robots: { index: false, follow: false },
};

export default function PricingPreviewPage() {
  const { paymentsEnabled } = resolveCommercialMode();
  const plans = SEED_PLANS.filter((p) => p.status === 'published' && p.visibility === 'public');
  return <PricingPreviewClient plans={plans} paymentsEnabled={paymentsEnabled} />;
}

'use client';

import React from 'react';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { useAcademy } from '@/components/AcademyProvider';
import { PRICING_COPY, pickPricingCopy } from '@/lib/commercial/pricing-copy';
import type { PlanConfig } from '@/lib/commercial/plans';

export function PricingPreviewClient({
  plans,
  paymentsEnabled,
}: {
  plans: PlanConfig[];
  paymentsEnabled: boolean;
}) {
  const { language } = useAcademy();
  const pick = (copy: { en: string; pa: string; hi: string }) =>
    pickPricingCopy(copy, language);
  const langAttr = language === 'pa' ? 'pa' : language === 'hi' ? 'hi' : undefined;
  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6 py-10 space-y-8">
      <Breadcrumbs
        items={[{ label: pick(PRICING_COPY.home), href: '/' }, { label: pick(PRICING_COPY.heading) }]}
        parentHref="/"
        parentLabel={pick(PRICING_COPY.academyHome)}
      />
      <header className="pb-6 border-b border-[var(--border-hairline)] space-y-3">
        <StatusIndicator
          kind="pending"
          label={pick(paymentsEnabled ? PRICING_COPY.statusPaymentsOn : PRICING_COPY.statusComingSoon)}
        />
        <h1 lang={langAttr} className="type-chapter-heading text-3xl sm:text-4xl">
          {pick(PRICING_COPY.heading)}
        </h1>
        <p lang={langAttr} className="text-sm text-[var(--ink-muted)]">
          {pick(PRICING_COPY.banner)}
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={pick(PRICING_COPY.planPreviewAria)}>
        {plans.map((plan) => {
          const monthly = plan.prices.find((p) => p.interval === 'month');
          const rupees = monthly ? monthly.amountPaise / 100 : 0;
          return (
            <article key={plan.id} className="border border-[var(--border-hairline)] p-5 space-y-3">
              <h2 lang={langAttr} className="type-chapter-heading text-xl">
                {pick(plan.name)}
              </h2>
              <p lang={langAttr} className="text-sm text-[var(--ink-muted)]">
                {pick(plan.tagline)}
              </p>
              <p className="text-2xl font-semibold">
                ₹{rupees.toLocaleString('en-IN')}
                <span lang={langAttr} className="text-xs font-normal text-[var(--ink-muted)]">
                  {' '}
                  {pick(PRICING_COPY.perMonth)}
                </span>
              </p>
              <ul lang={langAttr} className="text-xs text-[var(--ink-muted)] space-y-1">
                <li>
                  {plan.seatsIncluded} {pick(plan.seatsIncluded === 1 ? PRICING_COPY.seat : PRICING_COPY.seats)}
                </li>
                <li>
                  {plan.quotas.aiCreditsPerMonth} {pick(PRICING_COPY.aiCredits)}
                </li>
                <li>
                  {plan.features.length} {pick(PRICING_COPY.featuresIncluded)}
                </li>
              </ul>
              <button
                type="button"
                disabled
                aria-disabled="true"
                lang={langAttr}
                className="w-full min-h-[44px] border border-[var(--border-hairline)] opacity-60 cursor-not-allowed text-sm"
              >
                {pick(PRICING_COPY.notForPurchase)}
              </button>
            </article>
          );
        })}
      </section>
    </div>
  );
}

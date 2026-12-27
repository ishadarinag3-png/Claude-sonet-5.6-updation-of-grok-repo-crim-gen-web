'use client';

import { useAcademy } from '@/components/AcademyProvider';
import { SEED_PLANS, validatePlanConfig } from '@/lib/commercial/plans';

/**
 * Owner-only, read-only plan configuration preview. Editing/publishing plan
 * config requires the durable store + owner approval flow; nothing here can
 * change prices, enable payments, or grant entitlements.
 */
export default function AdminPlansPreviewPage() {
  const { authReady, isOwner } = useAcademy();

  if (!authReady) {
    return <div className="mx-auto max-w-[1100px] px-4 py-10 text-sm">Loading…</div>;
  }
  if (!isOwner) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-10 space-y-2">
        <h1 className="type-chapter-heading text-2xl">Plan Configuration Preview</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Owner access only. Sign in with the sole-owner account to view plan configuration.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6 py-10 space-y-6">
      <header className="pb-4 border-b border-[var(--border-hairline)] space-y-2">
        <h1 id="plan-configuration-heading" className="type-chapter-heading text-3xl">Plan Configuration Preview (read-only)</h1>
        <p className="text-sm text-[var(--ink-muted)]">
          Seed configuration in code — read-only preview. Live commercial mode is resolved
          server-side (see /api/me/entitlements); payments remain disabled unless the triple
          owner gate is set. Seed prices are unapproved examples; editing is not available.
        </p>
      </header>
      <div className="overflow-x-auto focus-visible:outline" role="region" aria-labelledby="plan-configuration-heading" tabIndex={0}>
        <table className="w-full text-sm" aria-labelledby="plan-configuration-heading">
          <thead>
            <tr className="text-left border-b border-[var(--border-hairline)]">
              <th scope="col" className="py-2 pr-3">Plan</th>
              <th scope="col" className="py-2 pr-3">Version</th>
              <th scope="col" className="py-2 pr-3">Status</th>
              <th scope="col" className="py-2 pr-3">Monthly (paise)</th>
              <th scope="col" className="py-2 pr-3">Seats</th>
              <th scope="col" className="py-2 pr-3">Features</th>
              <th scope="col" className="py-2">Validation</th>
            </tr>
          </thead>
          <tbody>
            {SEED_PLANS.map((plan) => {
              const errors = validatePlanConfig(plan);
              const monthly = plan.prices.find((p) => p.interval === 'month');
              return (
                <tr key={plan.id} className="border-b border-[var(--border-hairline)]">
                  <td className="py-2 pr-3">{plan.name.en} ({plan.id})</td>
                  <td className="py-2 pr-3">v{plan.version}</td>
                  <td className="py-2 pr-3">{plan.status}</td>
                  <td className="py-2 pr-3">{monthly?.amountPaise ?? '—'}</td>
                  <td className="py-2 pr-3">{plan.seatsIncluded}</td>
                  <td className="py-2 pr-3">{plan.features.length}</td>
                  <td className="py-2">{errors.length === 0 ? 'OK' : errors.join('; ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

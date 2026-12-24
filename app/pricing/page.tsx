import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SEED_PLANS, resolveCommercialMode } from '@/lib/commercial/plans';

export const metadata: Metadata = {
  title: 'Pricing Preview — Coming Soon',
  description:
    'Preview of planned Criminal Law Practice Academy plans. Payments are not enabled and no purchase is offered.',
  robots: { index: false, follow: false },
};

const COPY = {
  heading: { en: 'Pricing Preview', pa: 'ਕੀਮਤ ਪ੍ਰੀਵਿਊ', hi: 'मूल्य पूर्वावलोकन' },
  banner: {
    en: 'Coming soon — payments are not enabled and no purchase is offered. Prices below are unapproved examples only.',
    pa: 'ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ — ਭੁਗਤਾਨ ਸਮਰੱਥ ਨਹੀਂ ਹਨ ਅਤੇ ਕੋਈ ਖਰੀਦ ਪੇਸ਼ ਨਹੀਂ ਕੀਤੀ ਜਾਂਦੀ। ਹੇਠਾਂ ਦਿੱਤੀਆਂ ਕੀਮਤਾਂ ਸਿਰਫ਼ ਅਣਮਨਜ਼ੂਰ ਉਦਾਹਰਣਾਂ ਹਨ।',
    hi: 'जल्द आ रहा है — भुगतान सक्षम नहीं हैं और कोई खरीद प्रस्तावित नहीं है। नीचे दी गई कीमतें केवल अस्वीकृत उदाहरण हैं।',
  },
  perMonth: { en: '/month (example only)', pa: '/ਮਹੀਨਾ (ਸਿਰਫ਼ ਉਦਾਹਰਣ)', hi: '/माह (केवल उदाहरण)' },
  seat: { en: 'seat', pa: 'ਸੀਟ', hi: 'सीट' },
  seats: { en: 'seats', pa: 'ਸੀਟਾਂ', hi: 'सीटें' },
  aiCredits: { en: 'AI credits/month', pa: 'AI ਕ੍ਰੈਡਿਟ/ਮਹੀਨਾ', hi: 'AI क्रेडिट/माह' },
  notForPurchase: { en: 'Not for purchase', pa: 'ਖਰੀਦ ਲਈ ਨਹੀਂ', hi: 'खरीद के लिए नहीं' },
  // TODO(Sim review): new PA/HI pricing chrome translations, i18n audit 2026-12-24.
  featuresIncluded: { en: 'features included', pa: 'ਸੁਵਿਧਾਵਾਂ ਸ਼ਾਮਲ', hi: 'सुविधाएँ शामिल' },
  planPreviewAria: { en: 'Plan preview', pa: 'ਯੋਜਨਾ ਪ੍ਰੀਵਿਊ', hi: 'योजना पूर्वावलोकन' },
  statusComingSoon: {
    en: 'Coming soon — payments are not switched on',
    pa: 'ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ — ਭੁਗਤਾਨ ਚਾਲੂ ਨਹੀਂ ਹਨ',
    hi: 'जल्द आ रहा है — भुगतान चालू नहीं हैं',
  },
  statusPaymentsOn: {
    en: 'Payments switched on',
    pa: 'ਭੁਗਤਾਨ ਚਾਲੂ ਹਨ',
    hi: 'भुगतान चालू हैं',
  },
  home: { en: 'Home', pa: 'ਮੁੱਖ ਪੰਨਾ', hi: 'मुख्य पृष्ठ' },
  academyHome: { en: 'Academy Home', pa: 'ਅਕੈਡਮੀ ਮੁੱਖ ਪੰਨਾ', hi: 'अकादमी मुख्य पृष्ठ' },
};

const tri = (copy: { en: string; pa: string; hi: string }) =>
  `${copy.en} · ${copy.pa} · ${copy.hi}`;

export default function PricingPreviewPage() {
  const { paymentsEnabled } = resolveCommercialMode();
  const plans = SEED_PLANS.filter((p) => p.status === 'published' && p.visibility === 'public');
  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6 py-10 space-y-8">
      <Breadcrumbs
        items={[{ label: tri(COPY.home), href: '/' }, { label: tri(COPY.heading) }]}
        parentHref="/"
        parentLabel={tri(COPY.academyHome)}
      />
      <header className="pb-6 border-b border-[var(--border-hairline)] space-y-3">
        <StatusIndicator kind="pending" label={tri(paymentsEnabled ? COPY.statusPaymentsOn : COPY.statusComingSoon)} />
        <h1 className="type-chapter-heading text-3xl sm:text-4xl">
          {COPY.heading.en} · <span lang="pa">{COPY.heading.pa}</span> ·{' '}
          <span lang="hi">{COPY.heading.hi}</span>
        </h1>
        <p className="text-sm text-[var(--ink-muted)]">{COPY.banner.en}</p>
        <p lang="pa" className="text-sm text-[var(--ink-muted)]">{COPY.banner.pa}</p>
        <p lang="hi" className="text-sm text-[var(--ink-muted)]">{COPY.banner.hi}</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={tri(COPY.planPreviewAria)}>
        {plans.map((plan) => {
          const monthly = plan.prices.find((p) => p.interval === 'month');
          const rupees = monthly ? monthly.amountPaise / 100 : 0;
          return (
            <article
              key={plan.id}
              className="border border-[var(--border-hairline)] p-5 space-y-3"
            >
              <h2 className="type-chapter-heading text-xl">
                {plan.name.en} · <span lang="pa">{plan.name.pa}</span> ·{' '}
                <span lang="hi">{plan.name.hi}</span>
              </h2>
              <p className="text-sm text-[var(--ink-muted)]">{plan.tagline.en}</p>
              <p lang="pa" className="text-sm text-[var(--ink-muted)]">{plan.tagline.pa}</p>
              <p lang="hi" className="text-sm text-[var(--ink-muted)]">{plan.tagline.hi}</p>
              <p className="text-2xl font-semibold">
                ₹{rupees.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  {' '}{COPY.perMonth.en} · <span lang="pa">{COPY.perMonth.pa}</span> ·{' '}
                  <span lang="hi">{COPY.perMonth.hi}</span>
                </span>
              </p>
              <ul className="text-xs text-[var(--ink-muted)] space-y-1">
                <li>{plan.seatsIncluded} {plan.seatsIncluded === 1 ? COPY.seat.en : COPY.seats.en} · <span lang="pa">{plan.seatsIncluded === 1 ? COPY.seat.pa : COPY.seats.pa}</span> · <span lang="hi">{plan.seatsIncluded === 1 ? COPY.seat.hi : COPY.seats.hi}</span></li>
                <li>{plan.quotas.aiCreditsPerMonth} {COPY.aiCredits.en} · <span lang="pa">{COPY.aiCredits.pa}</span> · <span lang="hi">{COPY.aiCredits.hi}</span></li>
                <li>{plan.features.length} {COPY.featuresIncluded.en} · <span lang="pa">{COPY.featuresIncluded.pa}</span> · <span lang="hi">{COPY.featuresIncluded.hi}</span></li>
              </ul>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="w-full min-h-[44px] border border-[var(--border-hairline)] opacity-60 cursor-not-allowed text-sm"
              >
                {COPY.notForPurchase.en} · <span lang="pa">{COPY.notForPurchase.pa}</span> ·{' '}
                <span lang="hi">{COPY.notForPurchase.hi}</span>
              </button>
            </article>
          );
        })}
      </section>
    </div>
  );
}

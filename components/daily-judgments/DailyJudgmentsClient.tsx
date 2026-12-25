'use client';

import Link from 'next/link';
import { ExternalLink, Scale, ArrowRight, Search } from 'lucide-react';
import { DAILY_JUDGMENT_PORTALS } from '@/lib/navigation/catalogue';
import { OFFICIAL_AUTHORITATIVE_SOURCES } from '@/lib/official-sources';
import { OFFICIAL_COURT_DESK_TABS } from '@/lib/phase08/court-adapter-constants';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { EmptyState } from '@/components/ui/States';
import { PublicCourtStatusDesk } from '@/components/PublicCourtStatusDesk';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function DailyJudgmentsClient() {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  const t = strings.dailyJudgments;
  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-10">
      <Breadcrumbs
        items={[
          { label: strings.nav.home, href: '/' },
          { label: t.breadcrumbCurrent },
        ]}
        parentHref="/"
        parentLabel={strings.sharedChrome.breadcrumbs.academyHome}
        showRoadmapReturn
      />

      <header className="pb-8 border-b border-[var(--border-hairline)] space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusIndicator kind="source-available" label={t.statusLinksToOfficialPortals} />
          <StatusIndicator kind="integration-pending" label={t.statusAutoUpdatesOffCheckedByHand} />
        </div>
        <h1 className="type-chapter-heading text-3xl sm:text-4xl lg:text-5xl">
          {t.heading}
        </h1>
        <p className="type-explanation text-sm sm:text-base">
          {t.intro}
        </p>

        <nav aria-label={t.courtDeskNavAria} className="pt-2 flex flex-wrap items-center gap-2">
          {OFFICIAL_COURT_DESK_TABS.map((tab) => (
            <Link
              key={tab.id}
              href={tab.id === 'all' ? '/judgments' : `/judgments?tab=${tab.id}`}
              className="px-3 py-1.5 text-xs font-semibold border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)]"
            >
              {t.courtDeskTabs[tab.id] ?? tab.label}
            </Link>
          ))}
        </nav>
      </header>

      {/* Verified Primary Court Portals (P02.21 & P08.03) */}
      <section aria-labelledby="official-portals-heading" className="py-10 border-b border-[var(--border-hairline)]">
        <h2 id="official-portals-heading" className="type-chapter-heading text-2xl mb-6">
          {t.primaryPortalsHeading}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {DAILY_JUDGMENT_PORTALS.map((portal) => (
            <article
              key={portal.id}
              className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusIndicator kind="source-available" label={strings.sharedChrome.status.sourceAvailable} />
                  <StatusIndicator
                    kind={portal.feedStatus === 'integration-pending' ? 'integration-pending' : 'pending'}
                    label={
                      portal.feedStatus === 'integration-pending'
                        ? t.statusAutoUpdatesOff
                        : t.statusNoReviewedJudgments
                    }
                  />
                </div>
                <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                  {portal.courtName}
                </h3>
                <p className="text-xs font-medium text-[var(--ink-muted)]">{portal.jurisdiction}</p>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                  {portal.scopeNote}
                </p>
              </div>

              <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-[var(--ink-muted)]">{t.judgmentDateLabel}</dt>
                    <dd className="font-mono-legal text-[var(--ink-primary)]">{t.judgmentDateValue}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--ink-muted)]">{t.uploadDateLabel}</dt>
                    <dd className="font-mono-legal text-[var(--ink-primary)]">{t.uploadDateValue}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--ink-muted)]">{t.lastSourceCheckLabel}</dt>
                    <dd className="text-[var(--ink-secondary)]">{portal.lastSourceCheckLabel}</dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={portal.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors min-h-11"
                  >
                    <span>{t.openOfficialPortal}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>

                  {portal.directSearchUrl && (
                    <a
                      href={portal.directSearchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-11"
                    >
                      <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{portal.directSearchLabel || t.directOrderSearchFallback}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Phase 08 Live Official Connector Status Desk */}
      <section aria-labelledby="connector-health-heading" className="py-10 border-b border-[var(--border-hairline)] space-y-5">
        <div>
          <h2 id="connector-health-heading" className="type-chapter-heading text-2xl">
            {t.connectorHeading}
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            {t.connectorIntro}
          </p>
        </div>
        <PublicCourtStatusDesk />
      </section>

      {/* Truthful Reviewed Feed Empty State */}
      <section aria-labelledby="reviewed-feed-heading" className="py-10 border-b border-[var(--border-hairline)]">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
          <div>
            <h2 id="reviewed-feed-heading" className="type-chapter-heading text-2xl">
              {t.reviewedFeedHeading}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {t.reviewedFeedIntro}
            </p>
          </div>
          <Link
            href="/judgments"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--link-color)] hover:underline"
          >
            <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.openSearchableArchive}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <EmptyState
          statusKind="integration-pending"
          statusLabel={t.emptyStatusLabel}
          title={t.emptyTitle}
          description={t.emptyDescription}
          actionHref="/judgments"
          actionLabel={t.openJudgmentsArchive}
        />
      </section>

      {/* Statutory & Legislative Primary Portals */}
      <section aria-labelledby="statutory-portals-heading" className="py-10">
        <h2 id="statutory-portals-heading" className="type-chapter-heading text-xl mb-4">
          {t.statutoryHeading}
        </h2>
        <ul className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          {OFFICIAL_AUTHORITATIVE_SOURCES.map((src) => (
            <li key={src.url} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--ink-primary)]">{src.name}</p>
                <p className="text-xs text-[var(--ink-muted)]">{src.scope}</p>
              </div>
              <a
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--link-color)] hover:underline whitespace-nowrap shrink-0"
              >
                <span>{src.url.replace('https://', '').replace(/\/$/, '')}</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

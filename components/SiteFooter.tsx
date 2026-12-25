'use client';

import React from 'react';
import Link from 'next/link';
import { OFFICIAL_AUTHORITATIVE_SOURCES } from '@/lib/official-sources';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function SiteFooter() {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  const footer = strings.footer;
  return (
    <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]">
      {/* Institutional Independence & Educational-Use Notice Band (P02.18) */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
          <strong className="font-semibold text-[var(--ink-primary)]">
            {footer.noticeHeading}
          </strong>{' '}
          {footer.noticeBody}
        </div>
      </div>

      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-10">
        <div className="md:col-span-5">
          <p className="font-display text-2xl font-semibold text-[var(--ink-primary)]">
            {strings.brandTitle}
          </p>
          <p className="text-sm text-[var(--ink-muted)] mt-1">{strings.tagline}</p>
          {language !== 'pa' && (
            <p lang="pa" className="font-gurmukhi text-sm text-[var(--link-color)] mt-1.5">
              {getUiStrings('pa').tagline}
            </p>
          )}
          <p className="text-xs text-[var(--ink-secondary)] mt-4 leading-relaxed max-w-md">
            {footer.focusLine}
          </p>
          <p className="text-xs font-semibold text-[var(--link-color)] mt-4">
            {strings.credit}
          </p>
        </div>

        <div className="md:col-span-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)] mb-3">
            {footer.navGovernanceHeading}
          </p>
          <ul className="space-y-2 text-sm">
            <li>
              <Link href="/#academy" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.practiceModulesLink}
              </Link>
            </li>
            <li>
              <Link href="/#roadmap" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.caseRoadmapLink}
              </Link>
            </li>
            <li>
              <Link href="/daily-judgments" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.dailyJudgmentsLink}
              </Link>
            </li>
            <li>
              <Link href="/notebook" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {strings.chrome.savedNotebook}
              </Link>
            </li>
            <li>
              <Link href="/settings" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.displaySettingsLink}
              </Link>
            </li>
            <li>
              <Link href="/design-system" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.designSystemLink}
              </Link>
            </li>
            <li>
              <Link href="/legal/notices" className="inline-flex items-center py-1.5 hover:text-[var(--link-color)]">
                {footer.legalNoticesLink}
              </Link>
            </li>
          </ul>
        </div>

        <div className="md:col-span-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)] mb-3">
            {footer.officialSourcesHeading}
          </p>
          <ul className="space-y-2 text-xs">
            {OFFICIAL_AUTHORITATIVE_SOURCES.map((src) => (
              <li key={src.url}>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center py-1.5 text-[var(--ink-primary)] hover:text-[var(--link-color)] font-medium underline decoration-[var(--border-ornamental)] underline-offset-2"
                >
                  {src.name}
                </a>
                <span className="text-[var(--ink-muted)]"> · {src.category}</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-[var(--ink-muted)] mt-4">{footer.feedbackLine}</p>
        </div>
      </div>
    </footer>
  );
}

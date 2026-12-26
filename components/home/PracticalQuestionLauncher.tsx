'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, HelpCircle } from 'lucide-react';
import { PRACTICAL_QUESTIONS } from '@/lib/navigation/catalogue';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function PracticalQuestionLauncher() {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  return (
    <section
      id="where-next"
      aria-labelledby="where-next-heading"
      className="py-14 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wider uppercase text-[var(--link-color)] mb-2">
              {strings.homeSections.launcherKicker}
            </p>
            <h2
              id="where-next-heading"
              className="type-chapter-heading text-2xl sm:text-3xl lg:text-4xl"
            >
              {strings.homeSections.launcherHeading}
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] mt-2 leading-relaxed">
              {strings.homeSections.launcherBody}
            </p>
          </div>
        </div>

        {/* Phase 06 End-to-End Learner Journey Entry (Section 01 / P06.01) */}
        <div className="mb-6 border border-[var(--border-ornamental)] bg-[var(--bg-surface)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <StatusIndicator kind="available" label={strings.homeSections.labStatus} />
              <span className="text-[11px] font-mono-legal text-[var(--ink-muted)]">
                {strings.homeSections.labMatter}
              </span>
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-semibold text-[var(--ink-primary)]">
              {strings.homeSections.labHeading}
            </h3>
            <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
              {strings.homeSections.labBody}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/practice-lab"
              className="inline-flex items-center gap-2 px-5 py-3 bg-[var(--accent-burgundy)] text-white text-xs font-semibold hover:bg-[var(--accent-burgundy-hover)] min-h-[44px] transition-colors"
            >
              <span>{strings.homeSections.labOpenTracker}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/evidence-workbench"
              className="inline-flex items-center gap-1.5 px-4 py-3 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-[44px]"
            >
              <span>{strings.homeSections.labEvidenceWorkbench}</span>
            </Link>
            <Link
              href="/law-comparison"
              className="inline-flex items-center gap-1.5 px-4 py-3 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-[44px]"
            >
              <span>IPC/BNS · CrPC/BNSS · IEA/BSA</span>
            </Link>
            <Link
              href="/special-statutes"
              className="inline-flex items-center gap-1.5 px-4 py-3 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-[44px]"
            >
              <span>{strings.homeSections.labSpecialStatutes}</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {PRACTICAL_QUESTIONS.map((item) => {
            const isAvailable = item.status === 'available';
            return (
              <Link
                key={item.id}
                href={item.href}
                className="group border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent-burgundy)] transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <HelpCircle
                      className="w-4 h-4 text-[var(--link-color)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <StatusIndicator
                      kind={isAvailable ? 'available' : 'pending'}
                      label={isAvailable ? strings.homeSections.draftModuleReview : strings.homeSections.contentPending}
                    />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-[var(--ink-primary)] group-hover:text-[var(--link-color)] transition-colors leading-snug">
                    {item.question}
                  </h3>
                  <p lang="pa" className="font-gurmukhi text-xs text-[var(--link-color)]">
                    {item.punjabiHint}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {strings.homeSections.officePath}: {item.officeContext}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--ink-secondary)] truncate">{item.linkedModuleLabel}</span>
                  <ArrowRight
                    className="w-3.5 h-3.5 text-[var(--link-color)] shrink-0"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

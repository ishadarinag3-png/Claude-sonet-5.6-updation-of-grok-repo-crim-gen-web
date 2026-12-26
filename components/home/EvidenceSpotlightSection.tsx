'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Scale } from 'lucide-react';
import { EVIDENCE_SPOTLIGHT_TOPICS } from '@/lib/navigation/catalogue';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { EvidenceLearningBench } from '@/components/home/EvidenceLearningBench';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function EvidenceSpotlightSection() {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  return (
    <section
      id="evidence-spotlight"
      aria-labelledby="evidence-spotlight-heading"
      className="py-8 lg:py-16 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wider uppercase text-[var(--link-color)] mb-2">
              {strings.homeSections.evidenceKicker}
            </p>
            <h2
              id="evidence-spotlight-heading"
              className="type-chapter-heading text-2xl sm:text-3xl lg:text-4xl"
            >
              {strings.homeSections.evidenceHeading}
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] mt-2 leading-relaxed">
              {strings.homeSections.evidenceBody}
            </p>
          </div>
          <StatusIndicator kind="available" label={strings.homeSections.evidenceModulesStatus} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {EVIDENCE_SPOTLIGHT_TOPICS.map((topic) => {
            const isAvailable = topic.status === 'available';
            return (
              <Link
                key={topic.slug}
                href={topic.href}
                className="group border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent-burgundy)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Scale className="w-4 h-4 text-[var(--link-color)] shrink-0" aria-hidden="true" />
                    <StatusIndicator
                      kind={isAvailable ? 'available' : 'pending'}
                      label={isAvailable ? strings.homeSections.draftChapterReview : strings.homeSections.pending}
                    />
                  </div>
                  <h3 className="font-display text-base font-semibold text-[var(--ink-primary)] group-hover:text-[var(--link-color)] transition-colors">
                    {topic.title}
                  </h3>
                  <p className="font-mono-legal text-[11px] text-[var(--ink-muted)]">
                    {topic.statuteAxis}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                    {topic.summary}
                  </p>
                </div>

                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--link-color)]">
                  <span>{isAvailable ? strings.homeSections.openDraftChapter : strings.homeSections.inspectScope}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
        <EvidenceLearningBench />
      </div>
    </section>
  );
}

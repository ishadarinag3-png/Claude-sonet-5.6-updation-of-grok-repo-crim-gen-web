'use client';

import React from 'react';
import { ArrowRight, Compass } from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { LadyJusticeArtwork } from '@/components/LadyJusticeArtwork';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { ACADEMY_COURSE_METADATA } from '@/lib/course-metadata';
import { summarizeCanonicalProgress } from '@/lib/learner-progress';

export function HeroSection() {
  const { language, progressMap } = useAcademy();
  const strings = getUiStrings(language);
  const { completedLessons: completedCount, totalLessons } =
    summarizeCanonicalProgress(ACADEMY_COURSE_METADATA, progressMap);

  return (
    <section
      aria-labelledby="hero-academy-title"
      className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-6 sm:py-10 lg:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          {/* Left Editorial Column */}
          <div className="lg:col-span-6 flex flex-col justify-between py-1">
            <div>
              <p className="text-xs font-semibold tracking-wider uppercase text-[var(--link-color)] mb-3">
                {strings.homeHero.eyebrow}
              </p>

              <h1
                id="hero-academy-title"
                className="type-chapter-heading text-3xl sm:text-4xl lg:text-[2.95rem] leading-[1.12] text-[var(--ink-primary)]"
              >
                {strings.homeHero.title}
              </h1>

              {language === 'bilingual' && (
                <p lang="pa" className="font-gurmukhi mt-3 text-base sm:text-lg text-[var(--link-color)] font-semibold">
                  ਕਾਨੂੰਨ ਸਿੱਖੋ। ਅਦਾਲਤਾਂ ਨੂੰ ਸਮਝੋ। ਸੁਤੰਤਰ ਵਕਾਲਤ ਕਰੋ।
                </p>
              )}

              <p className="type-explanation mt-5 text-[15px] sm:text-base">
                {strings.homeHero.body}
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3.5">
              <a
                href="#academy"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors min-h-[44px] whitespace-nowrap"
              >
                <span>{strings.actions.startLearning}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>

              <a
                href="#practice-directories"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] transition-colors min-h-[44px] whitespace-nowrap"
              >
                <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{strings.actions.explorePractice}</span>
              </a>
            </div>
          </div>

          {/* Right Classical Lady Justice + Animated Bronze Scales Column */}
          <div className="lg:col-span-6 flex flex-col justify-center">
            <LadyJusticeArtwork />
          </div>
        </div>

        {/* Full-Width 4-Column Operational Summary Strip (Tabular Numerals) */}
        <div className="mt-10 pt-7 border-t border-[var(--border-hairline)] grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="font-mono-legal text-2xl font-semibold text-[var(--ink-primary)]">
              00–17
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {strings.homeHero.statLifecycleLabel}
            </p>
          </div>
          <div>
            <p className="font-mono-legal text-2xl font-semibold text-[var(--ink-primary)]">
              01 Jul 2024
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {strings.homeHero.statBoundaryLabel}
            </p>
          </div>
          <div>
            <p className="font-mono-legal text-2xl font-semibold text-[var(--ink-primary)]">
              {strings.homeHero.statScriptsValue}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {strings.homeHero.statScriptsLabel}
            </p>
          </div>
          <div>
            <p className="font-mono-legal text-2xl font-semibold text-[var(--ink-primary)]">
              {completedCount} / {totalLessons}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {strings.homeHero.statProgressLabel}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

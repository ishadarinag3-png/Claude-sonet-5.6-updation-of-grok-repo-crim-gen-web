'use client';

import React from 'react';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { ThemeSelector, LanguageSelector } from '@/components/ui/ReadingToolbar';
import {
  useAcademy,
  type ReadingFontSizeMode,
  type ReadingWidthMode,
} from '@/components/AcademyProvider';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export default function SettingsPage() {
  const {
    theme,
    language,
    readingWidth,
    setReadingWidth,
    readingFontSize,
    setReadingFontSize,
    scalesMotionEnabled,
    prefersReducedMotion,
    toggleScalesMotion,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useAcademy();
  const strings = getUiStrings(language);
  const settings = strings.settings;

  return (
    <div className="mx-auto max-w-[920px] px-4 sm:px-6 py-10 space-y-8">
      <Breadcrumbs
        items={[
          { label: settings.breadcrumbHome, href: '/' },
          { label: settings.breadcrumbCurrent },
        ]}
        parentHref="/"
        parentLabel={settings.parentLabel}
      />

      <header className="pb-6 border-b border-[var(--border-hairline)] space-y-2">
        <h1 className="type-chapter-heading text-3xl sm:text-4xl">
          {settings.heading}
        </h1>
        <p className="text-sm text-[var(--ink-secondary)]">
          {settings.intro}
        </p>
      </header>

      <div className="space-y-6">
        {/* Display Modes (P02.05) */}
        <section className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{settings.displayModeHeading}</h2>
            <StatusIndicator kind="info" label={settings.activeLabel.replace('{value}', theme)} />
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            {settings.displayModeBody}
          </p>
          <ThemeSelector />
        </section>

        {/* Language Selection */}
        <section className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{settings.languageHeading}</h2>
            <StatusIndicator kind="info" label={settings.activeLabel.replace('{value}', language.toUpperCase())} />
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            {settings.languageBody}
          </p>
          <LanguageSelector />
        </section>

        {/* Reading Width & Font Size */}
        <section className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
          <h2 className="font-display text-xl font-semibold">{settings.ergonomicsHeading}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-primary)]">{settings.readingMeasureLabel}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label={strings.readingToolbar.readingColumnWidthAria}>
                {(
                  [
                    { id: 'narrow', label: settings.widthNarrow },
                    { id: 'standard', label: settings.widthStandard },
                    { id: 'wide', label: settings.widthWide },
                  ] as Array<{ id: ReadingWidthMode; label: string }>
                ).map(({ id: w, label }) => (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={readingWidth === w}
                    onClick={() => setReadingWidth(w)}
                    className={`px-3 py-2 text-xs font-medium border capitalize min-h-11 ${
                      readingWidth === w
                        ? 'bg-[var(--accent-burgundy)] text-white border-[var(--accent-burgundy)]'
                        : 'border-[var(--border-hairline)] text-[var(--ink-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-primary)]">{settings.fontSizeLabel}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label={strings.readingToolbar.readingFontSizeAria}>
                {(
                  [
                    { id: 'normal', label: settings.fontNormal },
                    { id: 'large', label: settings.fontLarge },
                    { id: 'xlarge', label: settings.fontExtraLarge },
                  ] as Array<{ id: ReadingFontSizeMode; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={readingFontSize === s.id}
                    onClick={() => setReadingFontSize(s.id)}
                    className={`px-3 py-2 text-xs font-medium border min-h-11 ${
                      readingFontSize === s.id
                        ? 'bg-[var(--accent-navy)] text-white border-[var(--accent-navy)]'
                        : 'border-[var(--border-hairline)] text-[var(--ink-primary)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Animation & Navigation Accessibility (P02.11, P02.19) */}
        <section className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
          <h2 className="font-display text-xl font-semibold">{settings.motionHeading}</h2>

          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
            <div>
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                {settings.scalesMotionHeading}
              </p>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {prefersReducedMotion
                  ? settings.reducedMotionBody
                  : settings.scalesMotionBody}
              </p>
            </div>
            <button
              type="button"
              disabled={prefersReducedMotion}
              aria-pressed={scalesMotionEnabled && !prefersReducedMotion}
              onClick={toggleScalesMotion}
              className="px-4 py-2 text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] disabled:opacity-60 min-h-11"
            >
              {scalesMotionEnabled && !prefersReducedMotion
                ? settings.pauseScalesMotion
                : settings.resumeScalesMotion}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[var(--ink-primary)]">{settings.sidebarHeading}</p>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {settings.sidebarBody}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={sidebarCollapsed}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="px-4 py-2 text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-11"
            >
              {sidebarCollapsed ? settings.expandSidebar : settings.collapseSidebar}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

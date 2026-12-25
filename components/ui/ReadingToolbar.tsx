'use client';

import React from 'react';
import { Sun, Moon, BookOpenText, Globe, Type, Columns3 } from 'lucide-react';
import {
  useAcademy,
  type ReadingFontSizeMode,
  type ReadingWidthMode,
} from '@/components/AcademyProvider';
import type { LanguageMode, ThemeMode } from '@/lib/legal-data';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function ThemeSelector({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme, language } = useAcademy();
  const strings = getUiStrings(language);

  const modes: Array<{ id: ThemeMode; label: string; shortLabel: string; icon: typeof Sun }> = [
    { id: 'classical', label: strings.themes.classical, shortLabel: strings.readingToolbar.themeShortLabels.classical, icon: Sun },
    { id: 'imperial', label: strings.themes.imperial, shortLabel: strings.readingToolbar.themeShortLabels.imperial, icon: Moon },
    { id: 'reading', label: strings.themes.reading, shortLabel: strings.readingToolbar.themeShortLabels.reading, icon: BookOpenText },
  ];

  return (
    <div
      className="inline-flex max-w-full items-center border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
      role="group"
      aria-label={strings.readingToolbar.displayModeSelectorAria}
    >
      {modes.map((m) => {
        const Icon = m.icon;
        const active = theme === m.id;
        return (
          <button
            key={m.id}
            type="button"
            suppressHydrationWarning
            aria-pressed={active}
            aria-label={m.label}
            onClick={() => setTheme(m.id)}
            className={`inline-flex items-center gap-1.5 px-2 py-1.5 sm:px-2.5 min-w-11 justify-center text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-11 ${
              active
                ? 'bg-[var(--accent-burgundy)] text-white'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className={compact ? undefined : 'sm:hidden'}>{m.shortLabel}</span>
            {!compact && <span className="hidden sm:inline">{m.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function LanguageSelector({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage } = useAcademy();
  const strings = getUiStrings(language);

  const options: Array<{ id: LanguageMode; label: string; shortLabel: string }> = [
    { id: 'en', label: 'English', shortLabel: 'EN' },
    { id: 'pa', label: 'ਪੰਜਾਬੀ', shortLabel: 'ਪੰਜਾਬੀ' },
    { id: 'hi', label: 'हिन्दी', shortLabel: 'हिन्दी' },
    { id: 'bilingual', label: 'EN + ਪੰਜਾਬੀ', shortLabel: 'EN+ਪੰਜਾਬੀ' },
  ];

  return (
    <div
      className="inline-flex max-w-full items-center border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
      role="group"
      aria-label={strings.readingToolbar.readingLanguageSelectorAria}
    >
      <span className="sr-only">{strings.readingToolbar.readingLanguage}</span>
      {!compact && (
        <Globe className="hidden w-3.5 h-3.5 text-[var(--ink-muted)] mx-1.5 shrink-0 sm:inline-block" aria-hidden="true" />
      )}
      {options.map((opt) => {
        const active = language === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            suppressHydrationWarning
            aria-pressed={active}
            aria-label={opt.shortLabel === opt.label ? opt.label : `${opt.shortLabel} — ${opt.label}`}
            lang={opt.id === 'pa' ? 'pa' : opt.id === 'hi' ? 'hi' : 'en'}
            onClick={() => setLanguage(opt.id)}
            className={`inline-flex items-center justify-center min-w-11 px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-11 ${
              active
                ? 'bg-[var(--accent-navy)] text-white'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <span className={compact ? undefined : 'sm:hidden'}>{opt.shortLabel}</span>
            {!compact && <span className="hidden sm:inline">{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function ReadingToolbar({ showJurisdiction = true }: { showJurisdiction?: boolean }) {
  const {
    theme,
    readingWidth,
    setReadingWidth,
    readingFontSize,
    setReadingFontSize,
    language,
  } = useAcademy();
  const strings = getUiStrings(language);

  return (
    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        {showJurisdiction ? (
          <p className="basis-full min-w-0 leading-[1.65] text-[var(--ink-secondary)] sm:basis-auto">
            {strings.readingToolbar.jurisdictionLine}
          </p>
        ) : (
          <p className="basis-full min-w-0 leading-[1.65] text-[var(--ink-secondary)] font-medium sm:basis-auto">
            {strings.readingToolbar.readingControlsLine}
          </p>
        )}

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
          <LanguageSelector />
          <ThemeSelector />
        </div>
      </div>

      {/* Focused Reading Ergonomic Controls (P02.05 Mode 3) */}
      {theme === 'reading' && (
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-medium text-[var(--ink-primary)]">
              {strings.readingToolbar.focusedReadingActive}
            </span>

            <div className="flex flex-wrap items-center gap-4">
              <div className="inline-flex items-center gap-1" role="group" aria-label={strings.readingToolbar.readingColumnWidthAria}>
                <Columns3 className="w-3.5 h-3.5 text-[var(--ink-muted)] mr-1" aria-hidden="true" />
                {(
                  [
                    { id: 'narrow', label: strings.readingToolbar.widthNarrow },
                    { id: 'standard', label: strings.readingToolbar.widthStandard },
                    { id: 'wide', label: strings.readingToolbar.widthWide },
                  ] as Array<{ id: ReadingWidthMode; label: string }>
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    suppressHydrationWarning
                    aria-pressed={readingWidth === w.id}
                    onClick={() => setReadingWidth(w.id)}
                    className={`inline-flex items-center justify-center min-h-11 min-w-11 px-2 py-1 text-xs border transition-colors ${
                      readingWidth === w.id
                        ? 'bg-[var(--accent-burgundy)] text-white border-[var(--accent-burgundy)]'
                        : 'border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1" role="group" aria-label={strings.readingToolbar.readingFontSizeAria}>
                <Type className="w-3.5 h-3.5 text-[var(--ink-muted)] mr-1" aria-hidden="true" />
                {(
                  [
                    { id: 'normal', label: 'A' },
                    { id: 'large', label: 'A+' },
                    { id: 'xlarge', label: 'A++' },
                  ] as Array<{ id: ReadingFontSizeMode; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    suppressHydrationWarning
                    aria-pressed={readingFontSize === s.id}
                    onClick={() => setReadingFontSize(s.id)}
                    className={`inline-flex items-center justify-center min-h-11 min-w-11 px-2 py-1 text-xs border transition-colors ${
                      readingFontSize === s.id
                        ? 'bg-[var(--accent-navy)] text-white border-[var(--accent-navy)]'
                        : 'border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

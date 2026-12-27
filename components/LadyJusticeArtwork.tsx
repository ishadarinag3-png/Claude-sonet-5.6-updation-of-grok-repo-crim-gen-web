'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Pause, Play, Scale } from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import ladyJusticeRoman from '../src/assets/images/lady_justice_roman_1797246784503.jpg';

/**
 * LadyJusticeArtwork (P02.09, P02.10, P02.11)
 * - Stable original classical Lady Justice oil painting (black judicial robe, black blindfold, Roman colonnade).
 * - Animates ONLY the lightweight suspended bronze scales SVG (transform-only GPU motion).
 * - Displays bilingual terminology: ਤੱਕੜੀ — Scales of Justice.
 * - Visible, keyboard-operable, screen-reader-labelled Pause/Resume control respecting prefers-reduced-motion.
 */
export function LadyJusticeArtwork({ priority = true }: { priority?: boolean } = {}) {
  const {
    language,
    scalesMotionEnabled,
    prefersReducedMotion,
    toggleScalesMotion,
  } = useAcademy();
  const [imageError, setImageError] = useState(false);
  const strings = getUiStrings(language);
  const label =
    language === 'pa'
      ? {
          alt: 'ਕਾਲੇ ਨਿਆਂਇਕ ਚੋਗੇ ਅਤੇ ਕਾਲੀ ਪੱਟੀ ਵਾਲੀ ਨਿਆਂ ਦੀ ਦੇਵੀ ਦੀ ਕਲਾਸੀਕਲ ਤੇਲ-ਚਿੱਤਰਕਾਰੀ, ਸ਼ਾਂਤ ਰੋਮਨ ਸੰਗਮਰਮਰ ਦੇ ਹਾਲ ਵਿੱਚ ਲਟਕਦੀ ਕਾਂਸੀ ਦੀ ਤੱਕੜੀ ਫੜੀ ਹੋਈ।',
          caption: 'ਨਿਆਂ ਦੀ ਦੇਵੀ · ਰੋਮਨ ਨਿਆਂ-ਸ਼ਾਸਤਰੀ ਚਿੰਨ੍ਹ',
          sub: 'ਮੂਲ ਅਕੈਡਮੀ ਕਲਾਕ੍ਰਿਤੀ (CLPA-ART-001) · ਸ਼ੇਰਗਿੱਲ ਦੁਆਰਾ ਵਿਕਸਤ',
          fallback: 'ਨਿਆਂ ਦੀ ਦੇਵੀ — ਮੂਲ ਅਕੈਡਮੀ ਕਲਾਕ੍ਰਿਤੀ',
          scales: 'ਤੱਕੜੀ — ਨਿਆਂ ਦੀ ਤੱਕੜੀ',
          reduced: 'ਐਨੀਮੇਸ਼ਨ ਆਪਣੇ-ਆਪ ਰੁਕੀ (ਘੱਟ-ਗਤੀ ਪਸੰਦ ਸਰਗਰਮ)',
          running: 'ਕਾਂਸੀ ਦੀ ਤੱਕੜੀ ਦੀ ਹਲਕੀ ਗਤੀ ਚੱਲ ਰਹੀ ਹੈ',
          paused: 'ਤੱਕੜੀ ਦੀ ਗਤੀ ਪਾਠਕ ਦੀ ਪਸੰਦ ਨਾਲ ਰੁਕੀ',
          pause: 'ਤੱਕੜੀ ਰੋਕੋ',
          resume: 'ਤੱਕੜੀ ਚਲਾਓ',
        }
      : language === 'hi'
        ? {
            alt: 'काले न्यायिक वस्त्र और काली पट्टी वाली न्याय की देवी की शास्त्रीय तैल-चित्रकला, शांत रोमन संगमरमर हॉल में लटका कांस्य तराज़ू थामे हुए।',
            caption: 'न्याय की देवी · रोमन न्यायशास्त्रीय प्रतीक',
            sub: 'मूल अकादमी कलाकृति (CLPA-ART-001) · शेरगिल द्वारा विकसित',
            fallback: 'न्याय की देवी — मूल अकादमी कलाकृति',
            scales: 'तराज़ू — न्याय का तराज़ू',
            reduced: 'एनिमेशन स्वतः रुका (कम-गति पसंद सक्रिय)',
            running: 'कांस्य तराज़ू की हल्की गति चल रही है',
            paused: 'तराज़ू की गति पाठक की पसंद से रुकी',
            pause: 'तराज़ू रोकें',
            resume: 'तराज़ू चलाएं',
          }
        : {
            alt: 'Classical oil painting of Lady Justice in a black judicial robe and black cloth blindfold holding suspended bronze scales inside a quiet Roman travertine colonnade hall.',
            caption: 'Lady Justice · Roman Jurisprudential Emblem',
            sub: 'Original Academy Artwork (CLPA-ART-001) · Developed by Shergill',
            fallback: 'Lady Justice — Original Academy Artwork',
            scales: 'Scales of Justice',
            reduced: 'Animation paused automatically (Reduced-Motion preference active)',
            running: 'Gentle bronze scales balance active',
            paused: 'Scales animation paused by reader preference',
            pause: 'Pause Scales',
            resume: 'Resume Scales',
          };

  const isRunning = scalesMotionEnabled && !prefersReducedMotion;

  return (
    <figure className="flex flex-col border border-[var(--border-ornamental)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Main Stable Classical Painting Frame — Zero figure or background movement */}
      <div className="relative aspect-[4/3] w-full bg-[var(--bg-subtle)] overflow-hidden">
        {!imageError ? (
          <Image
            src={ladyJusticeRoman}
            alt={label.alt}
            fill
            priority={priority}
            sizes="(max-width: 1024px) 100vw, 50vw"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="object-cover object-center"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
            <Scale className="w-10 h-10 text-[var(--accent-burgundy-ink)] mb-3" aria-hidden="true" />
            <p className="font-display text-lg font-semibold">{label.fallback}</p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">Asset CLPA-ART-001</p>
          </div>
        )}

        {/* Measured bottom scrim for high-contrast caption overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/40 to-transparent"
        />

        <div className="absolute inset-x-0 bottom-0 px-4 py-3 flex items-end justify-between gap-3 text-white">
          <div className="min-w-0">
            <p className="font-display text-sm sm:text-base font-medium leading-tight">
              {label.caption}
            </p>
            <p className="text-[11px] text-[#EFE0C9] mt-0.5">
              {label.sub}
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Suspended Bronze Scales Panel (P02.10 & P02.11) */}
      <figcaption className="p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          {/* Lightweight Animated Bronze Scales SVG — ONLY the suspended beam & pans oscillate */}
          <div
            className={`w-16 h-12 shrink-0 flex items-center justify-center border border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
              isRunning ? '' : 'scales-motion-paused'
            }`}
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 80 56"
              className="w-14 h-11 overflow-visible"
              role="presentation"
            >
              {/* Static pillar and base */}
              <line x1="40" y1="9" x2="40" y2="48" stroke="#8C6730" strokeWidth="2.2" />
              <line x1="27" y1="48" x2="53" y2="48" stroke="#8C6730" strokeWidth="2.4" />
              <circle cx="40" cy="9" r="2.6" fill="#D6B477" stroke="#6E4E1E" strokeWidth="1" />

              {/* Animated balancing beam group */}
              <g className="scales-beam-animated">
                <line x1="16" y1="15" x2="64" y2="15" stroke="#B68D47" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="40" cy="15" r="2.2" fill="#D6B477" />

                {/* Left suspended bronze pan */}
                <g className="scales-pan-counter-animated">
                  <line x1="18" y1="15" x2="12" y2="33" stroke="#9B7538" strokeWidth="1.2" />
                  <line x1="18" y1="15" x2="24" y2="33" stroke="#9B7538" strokeWidth="1.2" />
                  <path d="M10 33 Q18 39 26 33 Z" fill="#D6B477" stroke="#7A5723" strokeWidth="1" />
                </g>

                {/* Right suspended bronze pan */}
                <g className="scales-pan-counter-animated">
                  <line x1="62" y1="15" x2="56" y2="33" stroke="#9B7538" strokeWidth="1.2" />
                  <line x1="62" y1="15" x2="68" y2="33" stroke="#9B7538" strokeWidth="1.2" />
                  <path d="M54 33 Q62 39 70 33 Z" fill="#D6B477" stroke="#7A5723" strokeWidth="1" />
                </g>
              </g>
            </svg>
          </div>

          <div>
            <p className="text-sm font-semibold text-[var(--ink-primary)]">
              {language === 'en' ? (
                <>
                  <span lang="pa" className="font-gurmukhi text-[var(--link-color)]">
                    ਤੱਕੜੀ
                  </span>{' '}
                  <span aria-hidden="true">—</span> {label.scales}
                </>
              ) : (
                label.scales
              )}
            </p>
            <p id="scales-status" aria-live="polite" className="text-xs text-[var(--ink-muted)] mt-0.5">
              {prefersReducedMotion
                ? label.reduced
                : isRunning
                  ? label.running
                  : label.paused}
            </p>
          </div>
        </div>

        <button
          type="button"
          suppressHydrationWarning
          onClick={toggleScalesMotion}
          disabled={prefersReducedMotion}
          aria-describedby="scales-status"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors min-h-11 whitespace-nowrap shrink-0"
        >
          {isRunning ? (
            <>
              <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{label.pause}</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{label.resume}</span>
            </>
          )}
        </button>
      </figcaption>
    </figure>
  );
}

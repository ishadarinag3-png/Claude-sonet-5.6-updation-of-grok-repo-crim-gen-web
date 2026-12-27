'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Clock } from 'lucide-react';
import { SPECIAL_STATUTE_REVIEW_FIELD_LABELS } from '@/lib/practice-lab/special-statutes';
import {
  SPECIAL_STATUTE_LESSON_STATUS_PA,
  type SpecialStatuteLesson,
} from '@/lib/practice-lab/special-statute-lesson-types';
import { loadSpecialStatuteLesson } from '@/lib/practice-lab/special-statute-lesson-loader';
import { resolveStatuteHindi } from '@/lib/practice-lab/statute-hindi-draft';

// perf4: react-markdown renders only supplement/Hindi bodies inside this
// panel, so it loads as its own chunk instead of the route First Load.
const Markdown = dynamic(() => import('react-markdown'), { ssr: false });

/**
 * Draft lesson body for the selected special statute (register S-04).
 * Markup and copy moved verbatim from SpecialStatutesClient; the lesson
 * itself now loads per statute via loadSpecialStatuteLesson instead of
 * the static 18-lesson corpus. While a statute's chunk loads, the panel
 * shell (heading + draft badge) renders with aria-busy and no body.
 */
export function SpecialStatuteLessonPanel({ slug }: { slug: string }) {
  const [loaded, setLoaded] = useState<{
    slug: string;
    lesson: SpecialStatuteLesson | undefined;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadSpecialStatuteLesson(slug)
      .then((lesson) => {
        if (!cancelled) setLoaded({ slug, lesson });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ slug, lesson: undefined });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const loading = loaded?.slug !== slug;
  const selectedLesson = loading ? undefined : loaded.lesson;

  // Draft Lesson Body (Register S-04)
  return (
    <div
      className="border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:p-5 space-y-4"
      role="group"
      aria-label="Draft lesson body for selected special statute"
      aria-busy={loading}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
        <h3 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          Practitioner Lesson Body — Ten Commissioning Fields
        </h3>
        <span className="inline-flex items-center gap-1 border border-[var(--accent-burgundy)] px-2 py-1 text-[11px] font-semibold text-[var(--link-color)]">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Draft — Legal Verification Pending</span>
          <span lang="pa" className="font-gurmukhi font-normal">
            · {selectedLesson?.statusLabelPa ?? SPECIAL_STATUTE_LESSON_STATUS_PA}
          </span>
        </span>
      </div>
      {loading ? null : selectedLesson ? (
        <>
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
            Educational draft only. Reading this lesson does not approve any of the ten review
            tasks below; every substantive field remains pending independent legal review.
          </p>
          <div className="space-y-3">
            {selectedLesson.sections.map((sec) => (
              <article
                key={sec.field}
                className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-1.5"
              >
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--link-color)]">
                  {SPECIAL_STATUTE_REVIEW_FIELD_LABELS[sec.field]}
                </h4>
                <p className="text-sm text-[var(--ink-primary)] leading-relaxed">{sec.en}</p>
                <p lang="pa" className="font-gurmukhi text-sm text-[var(--ink-secondary)] leading-relaxed">
                  {sec.pa}
                </p>
              </article>
            ))}
          </div>
          {selectedLesson.supplements && selectedLesson.supplements.length > 0 && (
            <div className="space-y-3" role="group" aria-label="Additional draft study sections">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Additional Draft Study Sections · <span lang="pa">ਵਾਧੂ ਖਰੜਾ ਅਧਿਐਨ ਭਾਗ</span>
              </h4>
              {selectedLesson.supplements.map((sup) => (
                <article
                  key={sup.id}
                  id={sup.id}
                  className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-2"
                >
                  <h5 className="text-sm font-semibold text-[var(--link-color)]">
                    {sup.titleEn}
                    <span lang="pa" className="font-gurmukhi font-normal block text-[var(--ink-secondary)]">
                      {sup.titlePa}
                    </span>
                  </h5>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="legal-prose text-sm">
                      <Markdown>{sup.en}</Markdown>
                    </div>
                    <div lang="pa" className="legal-prose font-gurmukhi text-sm">
                      <Markdown>{sup.pa}</Markdown>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {(() => {
            const hindi = resolveStatuteHindi(selectedLesson);
            return (
              <article
                className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-2"
                aria-label="Hindi draft for selected special statute"
              >
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                  Hindi Draft · <span lang="hi">हिंदी खरड़ा</span>
                </h4>
                <p className="text-[11px] font-semibold text-[var(--link-color)]">
                  {hindi.label}
                  {hindi.sourceUnitId ? ` · ${hindi.sourceUnitId}` : ''}
                </p>
                {hindi.hasHindi ? (
                  <>
                    <h5 lang="hi" className="font-devanagari text-sm font-semibold text-[var(--ink-primary)]">
                      {hindi.titleHi}
                    </h5>
                    <div lang="hi" className="legal-prose font-devanagari text-sm whitespace-pre-wrap">
                      <Markdown>{hindi.bodyHi ?? ''}</Markdown>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                    Hindi draft not yet staged for this statute — the English/Punjabi
                    draft above is the fallback. Verified Hindi: 0.
                  </p>
                )}
              </article>
            );
          })()}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(
              [
                ['Defence Checkpoints', selectedLesson.defenceCheckpoints],
                ['Prosecution Compliance Checkpoints', selectedLesson.prosecutionCheckpoints],
              ] as const
            ).map(([heading, items]) => (
              <div
                key={heading}
                className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-2"
              >
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                  {heading}
                </h4>
                <ul className="space-y-2 list-disc pl-4 text-xs text-[var(--ink-secondary)]">
                  {items.map((item) => (
                    <li key={item.en} className="space-y-0.5">
                      <p className="leading-relaxed">{item.en}</p>
                      <p lang="pa" className="font-gurmukhi leading-relaxed">
                        {item.pa}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="text-xs text-[var(--ink-muted)]">Draft lesson body not yet added for this subject.</p>
      )}
    </div>
  );
}

'use client';

import Image from 'next/image';
import Link from 'next/link';
import forensicEvidenceLab from '../../src/assets/images/forensic_evidence_lab_1797235433043.jpg';
import { LEARNING_BENCH_STEPS } from '@/lib/development-roadmap';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

/** Visual, ordered study method using the academy's original registered artwork. */
export function EvidenceLearningBench() {
  const { language } = useAcademy();
  const strings = getUiStrings(language).evidenceLearningBench;
  // PA subtitle lines pair with the EN chrome (en/bilingual); PA/HI titles
  // are already localised, so the subtitles would only duplicate them.
  const showPaSubtitles = language === 'en' || language === 'bilingual';
  const stepCopy = [
    { title: strings.step1Title, question: strings.step1Question },
    { title: strings.step2Title, question: strings.step2Question },
    { title: strings.step3Title, question: strings.step3Question },
    { title: strings.step4Title, question: strings.step4Question },
  ];
  return (
    <section aria-labelledby="evidence-learning-bench-title" className="mt-10 border border-[var(--border-ornamental)] bg-[var(--bg-canvas)]">
      <div className="border-t-4 border-[var(--accent-burgundy)] grid gap-0 lg:grid-cols-[2fr_3fr]">
        <figure className="bg-[var(--bg-subtle)] flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)]">
          <Image
            src={forensicEvidenceLab}
            alt={strings.imageAlt}
            sizes="(max-width: 1023px) 100vw, 40vw"
            className="w-full h-auto object-cover object-center"
          />
          <figcaption className="px-4 py-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
            {strings.figureCaption}
          </figcaption>
          <p className="px-4 pb-5 text-sm leading-relaxed">
            {strings.habitNote}
          </p>
        </figure>
        <div className="p-4 sm:p-6">
          <h3 id="evidence-learning-bench-title" className="font-display text-xl sm:text-2xl font-semibold">{strings.title}</h3>
          {showPaSubtitles && <p lang="pa" className="mt-1 font-gurmukhi text-sm">ਸਬੂਤ ਦੀ ਜਾਂਚ ਦਾ ਅਭਿਆਸ</p>}
          <p className="mt-3 text-sm text-[var(--ink-secondary)]">{strings.intro}</p>
          <ol className="mt-5 space-y-3">
            {LEARNING_BENCH_STEPS.map((step, index) => (
              <li key={step.href} className="relative pl-12 min-h-16 border-l border-[var(--border-ornamental)]">
                <span aria-hidden="true" className="absolute left-2 top-1 flex h-8 w-8 items-center justify-center border border-[var(--border-ornamental)] bg-[var(--bg-subtle)] font-mono-legal text-sm font-semibold">{index + 1}</span>
                <Link href={step.href} className="block min-h-11 py-1 group">
                  <span className="block font-display text-base font-semibold underline underline-offset-4 group-hover:text-[var(--link-color)]">{stepCopy[index].title}</span>
                  {showPaSubtitles && <span lang="pa" className="block mt-1 font-gurmukhi text-xs">{step.pa}</span>}
                </Link>
                <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">{stepCopy[index].question}</p>
              </li>
            ))}
          </ol>
          <p className="mt-5 border-t border-[var(--border-ornamental)] pt-3 text-xs text-[var(--ink-secondary)]">{strings.footerNote}</p>
        </div>
      </div>
    </section>
  );
}

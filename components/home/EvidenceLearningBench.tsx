import Image from 'next/image';
import Link from 'next/link';
import forensicEvidenceLab from '../../src/assets/images/forensic_evidence_lab_1797235433043.jpg';
import { LEARNING_BENCH_STEPS } from '@/lib/development-roadmap';

/** Visual, ordered study method using the academy's original registered artwork. */
export function EvidenceLearningBench() {
  return (
    <section aria-labelledby="evidence-learning-bench-title" className="mt-10 border border-[var(--border-ornamental)] bg-[var(--bg-canvas)]">
      <div className="border-t-4 border-[var(--accent-burgundy)] grid gap-0 lg:grid-cols-[2fr_3fr]">
        <figure className="bg-[var(--bg-subtle)] flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)]">
          <Image
            src={forensicEvidenceLab}
            alt="Educational illustration of a forensic workbench with anonymised evidence containers and seal verification notes."
            sizes="(max-width: 1023px) 100vw, 40vw"
            className="w-full h-auto object-cover object-center"
          />
          <figcaption className="px-4 py-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
            Fictional evidence setting · Original Academy educational illustration (CLPA-IND-003). No real case exhibits.
          </figcaption>
          <p className="px-4 pb-5 text-sm leading-relaxed">
            A useful habit: separate what you can observe in an exhibit from what someone alleges and what still requires verification.
          </p>
        </figure>
        <div className="p-4 sm:p-6">
          <h3 id="evidence-learning-bench-title" className="font-display text-xl sm:text-2xl font-semibold">Evidence review study bench</h3>
          <p lang="pa" className="mt-1 font-gurmukhi text-sm">ਸਬੂਤ ਦੀ ਜਾਂਚ ਦਾ ਅਭਿਆਸ</p>
          <p className="mt-3 text-sm text-[var(--ink-secondary)]">Work through a fictional file using four linked study tasks. This is a learning checklist, not a statutory sequence or verified local court procedure.</p>
          <ol className="mt-5 space-y-3">
            {LEARNING_BENCH_STEPS.map((step, index) => (
              <li key={step.href} className="relative pl-12 min-h-16 border-l border-[var(--border-ornamental)]">
                <span aria-hidden="true" className="absolute left-2 top-1 flex h-8 w-8 items-center justify-center border border-[var(--border-ornamental)] bg-[var(--bg-subtle)] font-mono-legal text-sm font-semibold">{index + 1}</span>
                <Link href={step.href} className="block min-h-11 py-1 group">
                  <span className="block font-display text-base font-semibold underline underline-offset-4 group-hover:text-[var(--link-color)]">{step.title}</span>
                  <span lang="pa" className="block mt-1 font-gurmukhi text-xs">{step.pa}</span>
                </Link>
                <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">{step.question}</p>
              </li>
            ))}
          </ol>
          <p className="mt-5 border-t border-[var(--border-ornamental)] pt-3 text-xs text-[var(--ink-secondary)]">Study only · All linked scenarios remain draft; use reviewed official sources before practical reliance.</p>
        </div>
      </div>
    </section>
  );
}

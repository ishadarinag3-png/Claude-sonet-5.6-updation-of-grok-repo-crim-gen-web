'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { ReadingToolbar } from '@/components/ui/ReadingToolbar';
import { HeroSection } from '@/components/home/HeroSection';
import { PracticalQuestionLauncher } from '@/components/home/PracticalQuestionLauncher';
import { ContinueLearningSection } from '@/components/home/ContinueLearningSection';
import { EvidenceSpotlightSection } from '@/components/home/EvidenceSpotlightSection';
import { CollapsibleHomeSection } from '@/components/home/CollapsibleHomeSection';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

/**
 * Preserved interactive workbenches are code-split (Manager 34): their JS
 * loads as separate chunks instead of the initial home bundle, while
 * server rendering stays on so all content remains in the HTML.
 */
const workbenchLoading = () => <div aria-hidden="true" className="min-h-[320px]" />;
const CriminalRoadmapSection = dynamic(
  () => import('@/components/CriminalRoadmapSection').then((m) => m.CriminalRoadmapSection),
  { loading: workbenchLoading },
);
const PracticeDirectoriesSection = dynamic(
  () => import('@/components/home/PracticeDirectoriesSection').then((m) => m.PracticeDirectoriesSection),
  { loading: workbenchLoading },
);
const TerminologyOfDaySection = dynamic(
  () => import('@/components/home/TerminologyOfDaySection').then((m) => m.TerminologyOfDaySection),
  { loading: workbenchLoading },
);
const DashboardAndToolsSection = dynamic(
  () => import('@/components/home/DashboardAndToolsSection').then((m) => m.DashboardAndToolsSection),
  { loading: workbenchLoading },
);
const JudgmentsHomeSection = dynamic(
  () => import('@/components/home/JudgmentsHomeSection').then((m) => m.JudgmentsHomeSection),
  { loading: workbenchLoading },
);
const StatuteTransitionSection = dynamic(
  () => import('@/components/home/StatuteTransitionSection').then((m) => m.StatuteTransitionSection),
  { loading: workbenchLoading },
);
const AiChamberSection = dynamic(
  () => import('@/components/AiChamberSection').then((m) => m.AiChamberSection),
  { loading: workbenchLoading },
);
const EditableDiagramStudio = dynamic(
  () => import('@/components/EditableDiagramStudio').then((m) => m.EditableDiagramStudio),
  { loading: workbenchLoading },
);
const DraftingLabSection = dynamic(
  () => import('@/components/DraftingLabSection').then((m) => m.DraftingLabSection),
  { loading: workbenchLoading },
);

/**
 * Modular Phase 02 Homepage Orchestrator (P02.16, E02.01)
 * Preserves all Phase 01 interactive workbenches while delivering the complete
 * 13-section Roman legal academy homepage architecture.
 *
 * Manager 34 mobile length: below-the-fold sections sit behind
 * CollapsibleHomeSection title bars on phones/tablets (collapsed after
 * hydration, one tap to expand, deep-link hashes auto-open). No section or
 * content is removed; desktop and no-JS rendering are unchanged.
 */
export function HomeWorkbenchClient() {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  return (
    <div>
      {/* Persistent Language, Display Mode & Focused Reading Ergonomics Bar */}
      <ReadingToolbar showJurisdiction />

      {/* Section 2: Roman Hero with Original Lady Justice Artwork & Animated Bronze Scales */}
      <HeroSection />
      <section aria-label={strings.homeAria.studyPathways} className="mx-auto max-w-[1240px] px-4 sm:px-6 py-5 lg:py-8">
        <div className="grid gap-4 lg:grid-cols-2 items-stretch">
          <div className="grid gap-3">
            <Link className="block border border-[var(--border-hairline)] border-l-4 border-l-[var(--accent-burgundy)] bg-[var(--bg-surface)] p-5 hover:border-[var(--accent-burgundy)]" href="/advanced-practice">
              <p className="font-display text-xl sm:text-2xl font-semibold">Advanced Punjab Criminal Practice</p>
              <p lang="pa" className="mt-1">ਪੰਜਾਬ ਦੀ ਅਦਾਲਤੀ ਪ੍ਰੈਕਟਿਸ</p>
              <p className="text-sm mt-2">Phases 20–30 · Court offices, vernacular, case files, drafting and cross-examination · Private practice preview</p>
              <span className="block underline mt-2 font-medium">Explore advanced workspaces</span>
            </Link>
            <Link className="block border border-[var(--border-ornamental)] bg-[var(--bg-surface)] p-5 hover:border-[var(--accent-burgundy)]" href="/development-roadmap">
              <p className="font-display text-xl sm:text-2xl font-semibold">65-phase development roadmap</p>
              <p lang="pa" className="mt-1">ਅਕੈਡਮੀ ਦੇ 65 ਪੜਾਅ</p>
              <p className="text-sm mt-2">Find academic workspaces, original engineering requirements, legal research tools and fictional professional training. Acceptance remains open.</p>
              <span className="block underline mt-2 font-medium">Open the roadmap and training workbenches</span>
            </Link>
          </div>
          <figure className="border border-[var(--border-ornamental)] flex flex-col bg-[var(--bg-subtle)]">
            <div className="relative aspect-video lg:aspect-auto lg:flex-1 lg:min-h-64">
              <Image src="/learning-art/fictional-punjab-court-study.webp" alt="Illustrated law-study desk with open book, bound files and bronze scales beneath an imagined Punjab courtyard colonnade." fill sizes="(max-width: 1023px) 100vw, 50vw" className="object-cover object-right" />
            </div>
            <figcaption className="px-4 py-3 text-xs leading-relaxed text-[var(--ink-secondary)]">AI-generated fictional court-study illustration · Not a depiction of an actual court or court file.</figcaption>
          </figure>
        </div>
      </section>

      {/* Section 3: Practical Question Launcher — "Where Does This File Go Next?" */}
      <PracticalQuestionLauncher />

      {/* Section 4: Continue Learning (Truthful Empty State / Real Progress) */}
      <ContinueLearningSection />

      {/* Section 5: Criminal Case Lifecycle Roadmap (00–17) — Preserved & Accessible */}
      <CollapsibleHomeSection title="Criminal Case Lifecycle · Stages 00 to 17">
        <CriminalRoadmapSection />
      </CollapsibleHomeSection>

      {/* Section 6: 14 Frequently Used Practice Directories + Active Modules 00–04 */}
      <CollapsibleHomeSection title="Frequently Used Practice Directories">
        <PracticeDirectoriesSection />
      </CollapsibleHomeSection>

      {/* Section 7: Evidence Law Spotlight (BSA / IEA / Cross-Examination / Exhibits) */}
      <CollapsibleHomeSection title="Criminal Evidence Academy">
        <EvidenceSpotlightSection />
      </CollapsibleHomeSection>

      {/* Sections 8 & 9: Landmark Judgments & Daily Judgments (Official Court Portals) */}
      <CollapsibleHomeSection title="Landmark Judgments & Daily Judgments">
        <JudgmentsHomeSection />
      </CollapsibleHomeSection>

      {/* Section 10: Legal Terminology of the Day & Punjab Criminal Court Glossary */}
      <CollapsibleHomeSection title="Legal Terminology of the Day">
        <TerminologyOfDaySection />
      </CollapsibleHomeSection>

      {/* Sections 11 & 12: Learning Dashboard Preview, 8 Practice Tools, Julius Caesar Cultural Visual & Proposed Access Models */}
      <CollapsibleHomeSection title="Learning Dashboard Preview & Professional Practice Tools">
        <DashboardAndToolsSection />
      </CollapsibleHomeSection>

      {/* Preserved Interactive Workbenches (M02 Continuity) */}
      <CollapsibleHomeSection title="Old Law vs New Law Correspondence & Applicability Guide">
        <StatuteTransitionSection />
      </CollapsibleHomeSection>
      <CollapsibleHomeSection title="Virtual Junior Advocate’s Chamber · AI Legal Intelligence">
        <AiChamberSection />
      </CollapsibleHomeSection>
      <CollapsibleHomeSection title="Inspect, Reorder & Customize Courtroom Flow Diagrams">
        <EditableDiagramStudio />
      </CollapsibleHomeSection>
      <CollapsibleHomeSection title="Training Criminal Pleadings & Filing Checklists">
        <DraftingLabSection />
      </CollapsibleHomeSection>
    </div>
  );
}

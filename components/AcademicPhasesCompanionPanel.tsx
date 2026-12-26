'use client';

import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import {
  ACADEMIC_PHASE_SUMMARIES,
  type AcademicPhaseSummary,
} from '@/lib/academic-phases/summaries';
import { ACADEMIC_PHASE_LOADERS } from '@/lib/academic-phases/loaders';
import { useLazy } from '@/lib/use-lazy';

/**
 * Academic Phases Deep Study Companion — shared expandable panel for AC02, AC03
 * (and upcoming AC04–AC09). Additive: rendered alongside the existing AC01 panel.
 *
 * - /courses: renders every registered academic phase.
 * - Lesson pages: pass onlyPhaseIds to render only the phases linked to that lesson.
 */
export function AcademicPhasesCompanionPanel({
  compactHeader = false,
  onlyPhaseIds,
}: {
  compactHeader?: boolean;
  onlyPhaseIds?: string[];
}) {
  const phases = useMemo(
    () =>
      onlyPhaseIds
        ? ACADEMIC_PHASE_SUMMARIES.filter((p) => onlyPhaseIds.includes(p.academicPhase))
        : ACADEMIC_PHASE_SUMMARIES,
    [onlyPhaseIds]
  );

  if (phases.length === 0) return null;

  return (
    <>
      {phases.map((phase) => (
        <AcademicStudyPhaseBlock
          key={phase.academicPhase}
          phase={phase}
          compactHeader={compactHeader}
        />
      ))}
    </>
  );
}

function AcademicStudyPhaseBlock({
  phase,
  compactHeader,
}: {
  phase: AcademicPhaseSummary;
  compactHeader: boolean;
}) {
  const { value: loaded, failed, load } = useLazy(ACADEMIC_PHASE_LOADERS[phase.academicPhase]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    S01: true,
  });

  const phaseNo = String(phase.clpavPhase).padStart(2, '0');
  const anchorId = 'academic-phase-' + phase.academicPhase.toLowerCase() + '-companion';

  const toggleSection = (code: string) => {
    setOpenSections((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const s of loaded?.sections ?? []) next[s.code] = true;
    setOpenSections(next);
  };

  const collapseAll = () => {
    setOpenSections({});
  };

  return (
    <section
      id={anchorId}
      aria-label={'Academic Content Phase ' + phase.academicPhase + ' Deep Study Companion'}
      className="pt-8 border-t border-[var(--border-hairline)] space-y-5"
    >
      <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-legal text-[12px] font-semibold uppercase tracking-wider px-2 py-0.5 border border-[var(--accent-burgundy)] text-[var(--accent-burgundy)] bg-[var(--bg-canvas)]">
                {phase.academicPhase} · CLPAV4 Phase {phaseNo} · Deep Study Companion
              </span>
              <span className="text-[12px] font-medium px-2 py-0.5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]">
                {phase.statusBadge}
              </span>
              <span className="font-mono-legal text-[12px] text-[var(--ink-muted)]">
                {phase.sectionCount} sections (S01–S25) · {phase.wordCount.toLocaleString()} words ·{' '}
                {phase.sourceModel}
              </span>
            </div>

            <h2
              className={
                compactHeader
                  ? 'font-display text-xl font-semibold text-[var(--ink-primary)]'
                  : 'font-display text-2xl font-semibold text-[var(--ink-primary)]'
              }
            >
              Academic Content Phase {phase.academicPhase.slice(2)} ({phase.academicPhase}) — {phase.titleEn}
            </h2>
            <p lang="pa" className="font-gurmukhi text-sm text-[var(--link-color)]">
              {phase.titlePa}
            </p>
            <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
              Additive 25-section (S01–S25) Punjab criminal practice study companion for CLPAV4
              Phase {phaseNo}, generated on {phase.sourceModel} and anchored to{' '}
              <span className="font-mono-legal text-[var(--ink-primary)]">
                {phase.lessonLinks.map((l) => l.lessonSlug).join(' · ')}
              </span>
              .
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setPanelOpen((v) => !v);
              load();
            }}
            aria-expanded={panelOpen}
            aria-controls={anchorId + '-body'}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors shrink-0"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>
              {panelOpen
                ? 'Hide ' + phase.academicPhase + ' Companion'
                : 'Open ' + phase.academicPhase + ' Companion (S01–S25)'}
            </span>
            {panelOpen ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex items-start gap-2.5 p-3 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-secondary)]">
          <AlertTriangle
            className="w-4 h-4 text-[var(--accent-burgundy)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            <strong className="text-[var(--ink-primary)]">Verification Notice:</strong>{' '}
            {phase.verificationBanner}
          </p>
        </div>

        {panelOpen && !loaded && (
          <p id={anchorId + '-body'} role="status" className="text-xs text-[var(--ink-secondary)]">
            {failed ? (
              <button type="button" onClick={load} className="underline">
                Could not load this companion. Retry
              </button>
            ) : (
              'Loading companion text…'
            )}
          </p>
        )}

        {panelOpen && loaded && (
          <div id={anchorId + '-body'} className="pt-3 border-t border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={expandAll}
                  className="px-3 py-1.5 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
                >
                  Expand all S01–S25
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="px-3 py-1.5 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
                >
                  Collapse all
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowMetadata((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showMetadata ? 'Hide Metadata & Source Gaps' : 'Metadata & Source Gaps'}</span>
              </button>
            </div>

            {showMetadata && (
              <div className="border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3 text-xs">
                {loaded.documentTitleLines.length > 0 && (
                  <div className="space-y-1">
                    {loaded.documentTitleLines.map((line) => (
                      <p key={line} className="font-medium text-[var(--ink-primary)]">
                        {line}
                      </p>
                    ))}
                  </div>
                )}
                <p className="text-[var(--ink-secondary)]">
                  <span className="font-mono-legal text-[var(--accent-burgundy)]">
                    {loaded.proposedChapterId}
                  </span>{' '}
                  · Source: {loaded.sourceModel} · Source length: {loaded.sourceWordCount.toLocaleString()} words
                </p>
                {loaded.stageCodes.length > 0 && (
                  <div>
                    <p className="font-semibold uppercase tracking-wider text-[var(--ink-primary)]">Stage codes</p>
                    <ul className="list-disc pl-5 text-[var(--ink-secondary)]">
                      {loaded.stageCodes.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {loaded.sourceGaps.length > 0 && (
                  <div>
                    <p className="font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                      Source gaps (pending live verification)
                    </p>
                    <ul className="list-disc pl-5 text-[var(--ink-secondary)] space-y-1">
                      {loaded.sourceGaps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              {loaded.sections.map((sec) => {
                const isOpen = Boolean(openSections[sec.code]);
                return (
                  <div
                    key={sec.code}
                    className="border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection(sec.code)}
                      aria-expanded={isOpen}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-canvas)]"
                    >
                      <div className="flex items-start gap-3">
                        <span className="font-mono-legal text-[12px] font-semibold text-[var(--accent-burgundy)] mt-0.5">
                          {sec.code}
                        </span>
                        <span className="text-sm font-medium text-[var(--ink-primary)]">{sec.title}</span>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 text-sm text-[var(--ink-primary)] leading-relaxed whitespace-pre-line break-words">
                        {sec.content}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

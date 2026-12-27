'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import {
  ACADEMIC_STUDY_PHASES,
  countAcademicPhaseWords,
  type AcademicStudyPhase,
} from '@/lib/academic-phases/registry';
import {
  resolveHindiAcademicSection,
  resolvePunjabiAcademicSection,
} from '@/lib/academic-phases/section-language';
import { useAcademy } from '@/components/AcademyProvider';

/**
 * Academic Phases Deep Study Companion — shared expandable panel for AC02, AC03
 * (and upcoming AC04–AC09). Additive: rendered alongside the existing AC01 panel.
 *
 * - /courses: renders every registered academic phase.
 * - Lesson pages: pass onlyPhaseIds to render only the phases linked to that lesson.
 */
export function AcademicPhasesCompanionPanel({
  compactHeader = false,
  headingLevel = 2,
  onlyPhaseIds,
}: {
  compactHeader?: boolean;
  // 2 on lesson pages; the /courses LazyPanelShell passes 3.
  headingLevel?: 2 | 3;
  onlyPhaseIds?: string[];
}) {
  const phases = useMemo(
    () =>
      onlyPhaseIds
        ? ACADEMIC_STUDY_PHASES.filter((p) => onlyPhaseIds.includes(p.academicPhase))
        : ACADEMIC_STUDY_PHASES,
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
          headingLevel={headingLevel}
        />
      ))}
    </>
  );
}

function AcademicStudyPhaseBlock({
  phase,
  compactHeader,
  headingLevel,
}: {
  phase: AcademicStudyPhase;
  compactHeader: boolean;
  headingLevel: 2 | 3;
}) {
  const TitleHeading = headingLevel === 3 ? 'h3' : 'h2';
  const { language } = useAcademy();
  const words = useMemo(() => countAcademicPhaseWords(phase), [phase]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    S01: true,
  });

  const phaseNo = String(phase.clpavPhase).padStart(2, '0');
  const sectionRange = phase.sections.length ? phase.sections[0].code + '–' + phase.sections[phase.sections.length - 1].code : 'No sections';
  const anchorId = 'academic-phase-' + phase.academicPhase.toLowerCase() + '-companion';
  const sectionRef = useRef<HTMLElement | null>(null);

  // Deep-link (audit P2, 2026-12-27): on fresh load the lazy /courses
  // shell mounts this panel after the browser's native anchor jump has
  // already missed the not-yet-rendered target, so shared links landed
  // at the page top with the panel collapsed. When the hash names this
  // companion, open it and scroll to it once mounted (and again after
  // a short settle for sibling lazy panels shifting layout).
  useEffect(() => {
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const openFromHash = () => {
      if (window.location.hash.replace('#', '') !== anchorId) return;
      setPanelOpen(true);
      const scroll = () => sectionRef.current?.scrollIntoView({ block: 'start' });
      frame = window.requestAnimationFrame(scroll);
      settleTimer = setTimeout(scroll, 250);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => {
      window.removeEventListener('hashchange', openFromHash);
      window.cancelAnimationFrame(frame);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [anchorId]);

  const toggleSection = (code: string) => {
    setOpenSections((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const s of phase.sections) next[s.code] = true;
    setOpenSections(next);
  };

  const collapseAll = () => {
    setOpenSections({});
  };

  return (
    <section
      ref={sectionRef}
      id={anchorId}
      aria-label={'Academic Content Phase ' + phase.academicPhase + ' Deep Study Companion'}
      className="pt-8 border-t border-[var(--border-hairline)] space-y-5"
    >
      <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-legal text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 border border-[var(--accent-burgundy)] text-[var(--accent-burgundy-ink)] bg-[var(--bg-canvas)]">
                {phase.academicPhase} · CLPAV4 Phase {phaseNo} · {phase.studyKind === 'operational' ? 'Operational Study Supplement' : 'Deep Study Companion'}
              </span>
              <span className="text-[11px] font-medium px-2 py-0.5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]">
                {phase.statusBadge}
              </span>
              <span className="font-mono-legal text-[11px] text-[var(--ink-muted)]">
                {phase.sections.length} sections ({sectionRange}) · {words.toLocaleString()} words ·{' '}
                {phase.sourceModel}
              </span>
            </div>

            <TitleHeading
              className={
                compactHeader
                  ? 'font-display text-xl font-semibold text-[var(--ink-primary)]'
                  : 'font-display text-2xl font-semibold text-[var(--ink-primary)]'
              }
            >
              {phase.studyKind === 'operational'
                ? 'Operational Study Supplement ' + phase.academicPhase + ' — ' + phase.titleEn
                : 'Academic Content Phase ' + phase.academicPhase.slice(2) + ' (' + phase.academicPhase + ') — ' + phase.titleEn}
            </TitleHeading>
            <p lang="pa" className="font-gurmukhi text-sm text-[var(--link-color)]">
              {phase.titlePa}
            </p>
            <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
              {phase.studyKind === 'operational' ? 'Operational study supplement' : 'Additive Punjab criminal practice study companion'} for CLPAV4
              Phase {phaseNo} ({sectionRange}), authored with {phase.sourceModel} and anchored to{' '}
              <span className="font-mono-legal text-[var(--ink-primary)]">
                {phase.lessonLinks.map((l) => l.lessonSlug).join(' · ')}
              </span>
              .
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            aria-expanded={panelOpen}
            aria-controls={anchorId + '-body'}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] transition-colors shrink-0"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>
              {panelOpen
                ? 'Hide ' + phase.academicPhase + ' Companion'
                : 'Open ' + phase.academicPhase + ' Companion (' + sectionRange + ')'}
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
            className="w-4 h-4 text-[var(--accent-burgundy-ink)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            <strong className="text-[var(--ink-primary)]">Verification Notice:</strong>{' '}
            {phase.verificationBanner}
          </p>
        </div>

        {panelOpen && (
          <div id={anchorId + '-body'} className="pt-3 border-t border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={expandAll}
                  className="px-3 py-1.5 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
                >
                  Expand all {sectionRange}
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
                aria-expanded={showMetadata}
                aria-controls={anchorId + '-metadata'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showMetadata ? 'Hide Metadata & Source Gaps' : 'Metadata & Source Gaps'}</span>
              </button>
            </div>

            {showMetadata && (
              <div id={anchorId + '-metadata'} className="border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3 text-xs">
                {phase.documentTitleLines.length > 0 && (
                  <div className="space-y-1">
                    {phase.documentTitleLines.map((line) => (
                      <p key={line} className="font-medium text-[var(--ink-primary)]">
                        {line}
                      </p>
                    ))}
                  </div>
                )}
                <p className="text-[var(--ink-secondary)]">
                  <span className="font-mono-legal text-[var(--accent-burgundy-ink)]">
                    {phase.proposedChapterId}
                  </span>{' '}
                  · Source: {phase.sourceModel} · {phase.studyKind ? 'Original independent draft (no imported monograph)' : 'Source length: ' + phase.sourceWordCount.toLocaleString() + ' words'}
                </p>
                {phase.stageCodes.length > 0 && (
                  <div>
                    <p className="font-semibold uppercase tracking-wider text-[var(--ink-primary)]">Stage codes</p>
                    <ul className="list-disc pl-5 text-[var(--ink-secondary)]">
                      {phase.stageCodes.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {phase.sourceGaps.length > 0 && (
                  <div>
                    <p className="font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                      Source gaps (pending live verification)
                    </p>
                    <ul className="list-disc pl-5 text-[var(--ink-secondary)] space-y-1">
                      {phase.sourceGaps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              {phase.sections.map((sec) => {
                const isOpen = Boolean(openSections[sec.code]);
                const hindi =
                  language === 'hi' ? resolveHindiAcademicSection(sec) : null;
                // Punjabi mode: label sections whose body has no
                // Punjabi text (e.g. English-only AC34–AC40 drafts)
                // instead of presenting English as Punjabi. Sections
                // with a Punjabi body need no fallback label; the
                // phase draft badge already covers review status.
                const punjabi =
                  language === 'pa' ? resolvePunjabiAcademicSection(sec) : null;
                const punjabiFallbackLabel =
                  punjabi && !punjabi.usesPunjabiContent ? punjabi.label : null;
                const references =
                  sec.references && sec.references.length > 0 ? (
                    <div className="mt-4 space-y-2 text-xs">
                      <p className="font-semibold">Source references — applicability and review pending</p>
                      <ul className="list-disc pl-5 space-y-2">
                        {sec.references.map((ref) => (
                          <li key={ref.url}>
                            <a href={ref.url} target="_blank" rel="noopener noreferrer" className="underline text-[var(--link-color)]">{ref.name}</a>
                            <p>{ref.note}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null;
                return (
                  <div
                    key={sec.code}
                    className="border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection(sec.code)}
                      aria-expanded={isOpen}
                      aria-controls={anchorId + '-' + sec.code + '-body'}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-canvas)]"
                    >
                      <div className="flex items-start gap-3">
                        <span className="font-mono-legal text-[11px] font-semibold text-[var(--accent-burgundy-ink)] mt-0.5">
                          {sec.code}
                        </span>
                        {hindi ? (
                          <span className="text-sm font-medium text-[var(--ink-primary)]">
                            <span
                              lang={hindi.titleLanguage}
                              className={hindi.usesHindiTitle ? 'font-devanagari' : undefined}
                            >
                              {hindi.title}
                            </span>
                            <span className="block text-[11px] font-normal text-[var(--ink-secondary)]">
                              {hindi.label}
                            </span>
                          </span>
                        ) : (
                          <span className="text-sm font-medium text-[var(--ink-primary)]">{sec.title}{sec.titlePa && <span lang="pa" className="block font-gurmukhi text-[var(--ink-secondary)]">{sec.titlePa}</span>}{punjabiFallbackLabel && <span className="block text-[11px] font-normal text-[var(--ink-secondary)]">{punjabiFallbackLabel}</span>}</span>
                        )}
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {isOpen && (
                      <div id={anchorId + '-' + sec.code + '-body'} className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45 text-sm text-[var(--ink-primary)] leading-relaxed whitespace-pre-line break-words">
                        {hindi ? (
                          <>
                            <p
                              lang={hindi.contentLanguage}
                              className={hindi.usesHindiContent ? 'font-devanagari' : undefined}
                            >
                              {hindi.content}
                            </p>
                            {references}
                          </>
                        ) : sec.contentEn && sec.contentPa ? (
                          <>
                            <p lang="en">{sec.contentEn}</p>
                            <p lang="pa" className="font-gurmukhi mt-4">{sec.contentPa}</p>
                            {references}
                          </>
                        ) : punjabiFallbackLabel ? (
                          <>
                            <p lang="en">{sec.content}</p>
                            {references}
                          </>
                        ) : sec.content}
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

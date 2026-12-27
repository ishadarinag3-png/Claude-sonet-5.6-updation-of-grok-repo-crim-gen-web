'use client';

import React, { useId, useRef, useState, useMemo, type RefObject } from 'react';
import Link from 'next/link';
import { X, Search, ArrowRight } from 'lucide-react';
import { useModalFocusTrap } from '@/components/ui/useModalFocusTrap';
// Slim generated search index (only the fields the search below reads);
// importing the full source datasets would pull every lesson body and the
// whole lib/legal-data module graph into the client bundle on search open.
import {
  ACADEMY_COURSES,
  CANONICAL_LOCALITY_PROFILES,
  CRIMINAL_CASE_ROADMAP,
  PRACTICAL_QUESTIONS,
  PRACTICE_DIRECTORIES,
  PUNJAB_COURT_GLOSSARY,
  PUNJAB_CRIMINAL_LAWS,
  PUNJAB_POLICE_REGISTERS,
  SAMPLE_JUDGMENTS,
  SPECIAL_STATUTE_WORKSPACES,
  STATUTE_TRANSITION_TABLE,
} from '@/lib/global-search-index';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

export function AccessibleDialog({
  open,
  onClose,
  title,
  description,
  initialFocusRef,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const { language } = useAcademy();
  const dialogStrings = getUiStrings(language).sharedChrome.dialog;
  const uid = useId().replace(/:/g, '');
  const titleId = `clpa-dialog-title-${uid}`;
  const descriptionId = `clpa-dialog-description-${uid}`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useModalFocusTrap({
    open,
    containerRef: dialogRef,
    initialFocusRef: initialFocusRef ?? closeBtnRef,
    onClose,
  });

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-6 pt-12 sm:pt-16 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl border border-[var(--border-ornamental)] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-2xl max-h-[82vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 id={titleId} className="font-display text-xl font-semibold">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="text-xs text-[var(--ink-muted)] mt-0.5">{description}</p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={dialogStrings.closeDialog}
            className="inline-flex items-center justify-center w-11 h-11 border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

interface SearchHit {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  href: string;
  status?: 'available' | 'pending';
}

export function GlobalSearchDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { language } = useAcademy();
  const strings = getUiStrings(language);
  const dialogStrings = strings.sharedChrome.dialog;
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const hits: SearchHit[] = [];

    if (['65-phase development roadmap', '40-phase development roadmap', 'engineering milestones', 'ਅਕੈਡਮੀ ਦੇ 65 ਪੜਾਅ', 'ਅਕੈਡਮੀ ਦੇ 40 ਪੜਾਅ', 'phase 40', 'phase 65'].some(term=>term.includes(q))) {
      hits.push({id:'academy-development-roadmap',category:'Academy tools',title:'65-phase Development Roadmap',subtitle:'Academic, engineering, research and professional practice workspaces',href:'/development-roadmap',status:'available'});
    }

    for (const course of ACADEMY_COURSES) {
      const modCode = String(course.moduleNumber).padStart(2, '0');
      if (
        course.title.toLowerCase().includes(q) ||
        course.titlePa.includes(query) ||
        course.titleHi.includes(query) ||
        course.subjectTag.toLowerCase().includes(q) ||
        course.summary.toLowerCase().includes(q)
      ) {
        hits.push({
          id: course.id,
          category: `Module ${modCode} Directory`,
          title: course.title,
          subtitle: `${course.titlePa} · ${course.lessons.length} ${course.lessons.length === 1 ? 'chapter' : 'chapters'}`,
          href: `/courses/${course.slug}`,
          status: 'available',
        });
      }

      for (const lesson of course.lessons) {
        if (
          lesson.title.toLowerCase().includes(q) ||
          lesson.titlePa.includes(query) ||
          lesson.titleHi.includes(query) ||
          lesson.governingStatute.toLowerCase().includes(q) ||
          lesson.whichOffice.toLowerCase().includes(q)
        ) {
          hits.push({
            id: lesson.id,
            category: `Module ${modCode} Chapter`,
            title: lesson.title,
            subtitle: `${lesson.titlePa} · ${lesson.governingStatute}`,
            href: `/courses/${course.slug}/${lesson.slug}`,
            status: 'available',
          });
        }
      }
    }

    for (const term of PUNJAB_COURT_GLOSSARY) {
      if (
        term.romanPunjabi.toLowerCase().includes(q) ||
        term.gurmukhi.includes(query) ||
        term.devanagari.includes(query) ||
        term.englishLegal.toLowerCase().includes(q) ||
        term.officeContext.toLowerCase().includes(q)
      ) {
        hits.push({
          id: term.id,
          category: 'Punjab Court Terminology',
          title: `${term.romanPunjabi} (${term.gurmukhi} · ${term.devanagari})`,
          subtitle: `${term.englishLegal} — ${term.officeContext}`,
          href: '/#glossary',
          status: 'available',
        });
      }
    }

    for (const row of STATUTE_TRANSITION_TABLE) {
      if (
        row.topic.toLowerCase().includes(q) ||
        row.oldSection.toLowerCase().includes(q) ||
        row.newSection.toLowerCase().includes(q) ||
        row.oldCode.toLowerCase().includes(q) ||
        row.newCode.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `${row.oldSection}-${row.newSection}`,
          category: 'Statutory Transition',
          title: `${row.topic}: ${row.oldSection} ${row.oldCode} → ${row.newSection} ${row.newCode}`,
          subtitle: row.applicabilityNote,
          href: '/#transitions',
          status: 'available',
        });
      }
    }

    for (const stage of CRIMINAL_CASE_ROADMAP) {
      if (
        stage.title.toLowerCase().includes(q) ||
        stage.titlePa.includes(query) ||
        stage.titleHi.includes(query) ||
        stage.keyStatuteNew.toLowerCase().includes(q) ||
        stage.keyStatuteOld.toLowerCase().includes(q) ||
        stage.officeResponsible.toLowerCase().includes(q)
      ) {
        hits.push({
          id: stage.id,
          category: `Roadmap Stage ${stage.stageCode}`,
          title: stage.title,
          subtitle: `${stage.officeResponsible} · ${stage.keyStatuteNew} (${stage.keyStatuteOld})`,
          href: '/#roadmap',
          status: 'available',
        });
      }
    }

    for (const pq of PRACTICAL_QUESTIONS) {
      if (
        pq.question.toLowerCase().includes(q) ||
        pq.punjabiHint.includes(query) ||
        pq.officeContext.toLowerCase().includes(q)
      ) {
        hits.push({
          id: pq.id,
          category: 'Practical Question',
          title: pq.question,
          subtitle: `${pq.punjabiHint} · ${pq.officeContext}`,
          href: pq.href,
          status: pq.status === 'available' ? 'available' : 'pending',
        });
      }
    }

    for (const dir of PRACTICE_DIRECTORIES) {
      if (
        dir.title.toLowerCase().includes(q) ||
        dir.punjabiTitle.includes(query) ||
        dir.scope.toLowerCase().includes(q)
      ) {
        hits.push({
          id: dir.slug,
          category: 'Practice Directory',
          title: `${dir.title} (${dir.punjabiTitle})`,
          subtitle: dir.scope,
          href: dir.href,
          status: dir.status === 'available' ? 'available' : 'pending',
        });
      }
    }

    for (const j of SAMPLE_JUDGMENTS) {
      if (
        j.caseTitle.toLowerCase().includes(q) ||
        j.citation.toLowerCase().includes(q) ||
        j.statutes.some((s) => s.toLowerCase().includes(q))
      ) {
        hits.push({
          id: j.id,
          category: j.isSample ? 'Sample Judgment Preview' : 'Judgment',
          title: j.caseTitle,
          subtitle: `${j.courtName} · ${j.statutes.join(' / ')}`,
          href: `/judgments/${j.slug}`,
          status: 'available',
        });
      }
    }

    for (const law of PUNJAB_CRIMINAL_LAWS) {
      if (
        law.actName.toLowerCase().includes(q) ||
        law.title.toLowerCase().includes(q) ||
        law.titlePa.includes(query) ||
        law.titleHi.includes(query) ||
        law.summaryEn.toLowerCase().includes(q) ||
        law.keyProvisions.some((p) => p.toLowerCase().includes(q))
      ) {
        hits.push({
          id: law.id,
          category: 'Punjab Criminal Laws',
          title: `${law.actName} — ${law.title}`,
          subtitle: `${law.titlePa} · ${law.responsibleForum}`,
          href: '/explore/punjab-criminal-laws',
          status: 'available',
        });
      }
    }

    for (const reg of PUNJAB_POLICE_REGISTERS) {
      if (
        reg.registerNo.toLowerCase().includes(q) ||
        reg.punjabiName.includes(query) ||
        reg.punjabiName.toLowerCase().includes(q) ||
        reg.governingRule.toLowerCase().includes(q) ||
        reg.purposeInTrial.toLowerCase().includes(q)
      ) {
        hits.push({
          id: reg.registerNo,
          category: 'Punjab Police Rules Register',
          title: `${reg.registerNo} (${reg.punjabiName})`,
          subtitle: `${reg.governingRule} · ${reg.purposeInTrial}`,
          href: '/explore/punjab-criminal-laws',
          status: 'available',
        });
      }
    }

    for (const loc of CANONICAL_LOCALITY_PROFILES) {
      if (
        loc.name.toLowerCase().includes(q) ||
        loc.namePa.includes(query) ||
        loc.jurisdictionSummary.toLowerCase().includes(q) ||
        loc.id.toLowerCase().includes(q)
      ) {
        hits.push({
          id: loc.id,
          category: 'Punjab Court Locality Profile',
          title: `${loc.name} (${loc.namePa})`,
          subtitle: `${loc.jurisdictionSummary} · Official notices, calendars & visit planner`,
          href: '/practice-lab?tab=localities',
          status: 'available',
        });
      }
    }

    for (const ws of SPECIAL_STATUTE_WORKSPACES) {
      if (
        ws.shortName.toLowerCase().includes(q) ||
        ws.formalActTitle.toLowerCase().includes(q) ||
        ws.titlePa.includes(query) ||
        ws.slug.includes(q)
      ) {
        hits.push({
          id: `ss-${ws.slug}`,
          category: 'Special Criminal Statute Workspace',
          title: `${ws.shortName} — ${ws.formalActTitle}`,
          subtitle: `${ws.titlePa} · 10 independent review tasks`,
          href: '/special-statutes',
          status: 'available',
        });
      }
    }

    const phase06Workspaces = [
      {
        id: 'ws-practice-lab',
        title: 'Punjab Practice Lab — Judicial File Movement Tracker, Drafting & Virtual Courtroom',
        subtitle: 'Trace MATTER-PB-SYN-001 from application through scrutiny objection, correction, courtroom & hearing sheet.',
        href: '/practice-lab',
        keywords: 'tracker practice lab scrutiny objection courtroom hearing desk drafting superdari bail remand',
      },
      {
        id: 'ws-evidence-workbench',
        title: 'Criminal Evidence Workbench (BSA 2023 & IEA 1872)',
        subtitle: 'Witness proof, exhibits, objections & 3-question CCTV electronic evidence workbench.',
        href: '/evidence-workbench',
        keywords: 'evidence workbench cctv electronic 63 bsa 65b iea exhibits objections',
      },
      {
        id: 'ws-law-comparison',
        title: 'IPC/BNS · CrPC/BNSS · IEA/BSA Comparison & 3-Axis Transition Analyzer',
        subtitle: 'Versioned statutory comparison and independent substantive/procedural/evidence applicability.',
        href: '/law-comparison',
        keywords: 'comparison transition ipc bns crpc bnss iea bsa 531 indeterminate',
      },
    ];

    for (const item of phase06Workspaces) {
      if (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.keywords.includes(q)
      ) {
        hits.push({
          id: item.id,
          category: 'Practice Workbench',
          title: item.title,
          subtitle: item.subtitle,
          href: item.href,
          status: 'available',
        });
      }
    }

    return hits.slice(0, 14);
  }, [query]);

  return (
    <AccessibleDialog
      open={open}
      onClose={onClose}
      initialFocusRef={inputRef}
      title={dialogStrings.globalSearchTitle}
      description={dialogStrings.globalSearchDescription}
    >
      <div className="space-y-4">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search" autoComplete="off" enterKeyHint="search"
            suppressHydrationWarning
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={dialogStrings.searchAcademyContentAria}
            placeholder={dialogStrings.globalSearchPlaceholder}
            className="w-full pl-10 pr-4 py-3 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:border-[var(--accent-burgundy)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
          <span>{strings.practiceHub.quickQueries}</span>
          {['Ahlmad', 'ਚਲਾਨ', 'Excise', 'Register XIX', '531 BNSS', 'Superdari', '148 BSA'].map(
            (preset) => (
              <button
                key={preset}
                type="button"
                suppressHydrationWarning
                onClick={() => setQuery(preset)}
                className="inline-flex items-center min-h-11 px-3 py-1 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] transition-colors"
              >
                {preset}
              </button>
            )
          )}
        </div>

        <p role="status" className="sr-only">
          {query.trim() === '' ? '' : `${results.length} result${results.length === 1 ? '' : 's'}`}
        </p>
        {query.trim() === '' ? (
          <div className="p-5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-secondary)] leading-relaxed space-y-2">
            <p className="font-medium text-[var(--ink-primary)]">
              {dialogStrings.sampleMaterialHeading}
            </p>
            <p>
              {dialogStrings.sampleMaterialSummary}
            </p>
          </div>
        ) : results.length === 0 ? (
          <div className="p-6 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-center space-y-2">
            <p className="font-display text-lg text-[var(--ink-primary)]">
              {dialogStrings.noIndexedMatch.replace('{query}', query)}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">
              Try a broader statute code (BNSS, BSA, NDPS), Roman Punjabi court term (Challan, Malkhana, Ahlmad), or open the AI Research Chamber for grounded study assistance.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)]">
            {results.map((hit) => (
              <li key={`${hit.category}-${hit.id}`}>
                <Link
                  href={hit.href}
                  onClick={onClose}
                  className="flex items-start justify-between gap-3 p-3.5 hover:bg-[var(--bg-subtle)]/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-[11px] font-medium text-[var(--link-color)]">
                        {hit.category}
                      </span>
                      {hit.status === 'pending' && (
                        <StatusIndicator kind="pending" label={dialogStrings.contentPending} />
                      )}
                    </div>
                    <p className="text-sm font-medium text-[var(--ink-primary)]">{hit.title}</p>
                    <p className="text-xs text-[var(--ink-muted)] mt-0.5 line-clamp-2">
                      {hit.subtitle}
                    </p>
                  </div>
                  <ArrowRight
                    className="w-4 h-4 text-[var(--ink-muted)] shrink-0 mt-1"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AccessibleDialog>
  );
}

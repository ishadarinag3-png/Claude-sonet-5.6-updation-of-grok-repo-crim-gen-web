'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, CheckCircle2, Search } from 'lucide-react';
import { ACADEMY_COURSE_METADATA, type CourseMetadata } from '@/lib/course-metadata';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { EmptyState } from '@/components/ui/States';
import dynamic from 'next/dynamic';

const panelLoading = () => {
  // Module-level fallback (no hook available): honour the persisted UI language.
  let lang: 'en' | 'pa' | 'hi' = 'en';
  try {
    const saved = window.localStorage.getItem('clpa_lang');
    if (saved === 'pa' || saved === 'hi') lang = saved;
  } catch {
    // storage unavailable; English fallback
  }
  return (
    <p role="status" className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4 text-sm text-[var(--ink-secondary)]">
      {getUiStrings(lang).courses.loadingModule}
    </p>
  );
};

// Heavy subject/academic panels are code-split and mounted only on user
// intent (or matching hash deep-link), keeping their corpora out of the
// /courses First Load JS. Content is unchanged once opened.
const LAZY_PANELS: Array<{ id: string; title: string; Panel: React.ComponentType<{ headingLevel?: 2 | 3 }> }> = [
  { id: 'academic-phase-01-companion', title: 'Academic Phase 01 · Deep Study Companion', Panel: dynamic(() => import('@/components/AcademicPhase01CompanionPanel').then((m) => m.AcademicPhase01CompanionPanel), { ssr: false, loading: panelLoading }) },
  { id: 'academic-phases-companion', title: 'Academic Phases · Deep Study Companions', Panel: dynamic(() => import('@/components/AcademicPhasesCompanionPanel').then((m) => m.AcademicPhasesCompanionPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase11-complaint-to-police-report', title: 'Phase 11 · Complaint to Police Report', Panel: dynamic(() => import('@/components/courses/Phase11ComplaintJourneyPanel').then((m) => m.Phase11ComplaintJourneyPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase12-custody-bail-offices', title: 'Phase 12 · Custody, Bail & Court Offices', Panel: dynamic(() => import('@/components/courses/Phase12CustodyBailOfficesPanel').then((m) => m.Phase12CustodyBailOfficesPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase13-medical-forensic-records', title: 'Phase 13 · Medical & Forensic Records', Panel: dynamic(() => import('@/components/courses/Phase13MedicalForensicRecordsPanel').then((m) => m.Phase13MedicalForensicRecordsPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase14-exhibits-electronic-evidence', title: 'Phase 14 · Exhibits & Electronic Evidence', Panel: dynamic(() => import('@/components/courses/Phase14ExhibitsElectronicEvidencePanel').then((m) => m.Phase14ExhibitsElectronicEvidencePanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase15-trial-advocacy', title: 'Phase 15 · Trial Advocacy', Panel: dynamic(() => import('@/components/courses/Phase15TrialAdvocacyPanel').then((m) => m.Phase15TrialAdvocacyPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase16-vigilance-ndps-arms', title: 'Phase 16 · Vigilance, NDPS & Arms Act', Panel: dynamic(() => import('@/components/courses/Phase16VigilanceNdpsArmsPanel').then((m) => m.Phase16VigilanceNdpsArmsPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase17-matrimonial-protective-remedies', title: 'Phase 17 · Matrimonial & Protective Remedies', Panel: dynamic(() => import('@/components/courses/Phase17MatrimonialProtectiveRemediesPanel').then((m) => m.Phase17MatrimonialProtectiveRemediesPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase18-motor-accidents-mact', title: 'Phase 18 · Motor Accidents & MACT', Panel: dynamic(() => import('@/components/courses/Phase18MotorAccidentsMactPanel').then((m) => m.Phase18MotorAccidentsMactPanel), { ssr: false, loading: panelLoading }) },
  { id: 'phase18-practice-supplement', title: 'Phase 18 Supplement · Motor Accident Practice Points', Panel: dynamic(() => import('@/components/courses/Phase18PracticeSupplement').then((m) => m.Phase18PracticeSupplement), { ssr: false, loading: panelLoading }) },
  { id: 'phase19-punjab-special-cyber-financial', title: 'Phase 19 · Punjab Special, Cyber & Financial', Panel: dynamic(() => import('@/components/courses/Phase19PunjabSpecialCyberFinancialPanel').then((m) => m.Phase19PunjabSpecialCyberFinancialPanel), { ssr: false, loading: panelLoading }) },
  { id: 'essential-law-books', title: 'Reference · Essential Law Books & Bare Acts', Panel: dynamic(() => import('@/components/courses/EssentialLawBooksReference').then((m) => m.EssentialLawBooksReference), { ssr: false, loading: panelLoading }) },
];

function LazyPanelShell({ id, title, Panel }: { id: string; title: string; Panel: React.ComponentType<{ headingLevel?: 2 | 3 }> }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const checkHash = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash === id || (id.startsWith('academic-') && hash.startsWith('academic-phase-'))) {
        setMounted(true);
        setOpen(true);
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, [id]);

  return (
    <section id={mounted ? undefined : id} className="mt-6 border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <h2>
        <button
          type="button"
          suppressHydrationWarning
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => {
            setMounted(true);
            setOpen((v) => !v);
          }}
          className="flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-3 text-left font-display text-lg font-semibold text-[var(--ink-primary)]"
        >
          <span>{title}</span>
          <span aria-hidden="true" className="text-[var(--link-color)]">{open ? '−' : '+'}</span>
        </button>
      </h2>
      {mounted && (
        <div id={`${id}-body`} hidden={!open}>
          {/* Panels sit under this shell's <h2>; dual-use panels take headingLevel to nest correctly. */}
          <Panel headingLevel={3} />
        </div>
      )}
    </section>
  );
}

type TrackFilter = 'all' | 'pre-trial' | 'special-property' | 'trial-evidence' | 'appellate-remedies';

interface CustomCourseRow {
  id: string;
  slug: string;
  moduleNumber: number;
  title: string;
  titlePa?: string;
  titleHi?: string;
  subjectTag: string;
  jurisdictionFocus?: string;
  summary: string;
}

const TRACK_FILTERS = [
  { id: 'all', labelKey: 'trackAll' },
  { id: 'pre-trial', labelKey: 'trackPreTrial' },
  { id: 'special-property', labelKey: 'trackSpecialProperty' },
  { id: 'trial-evidence', labelKey: 'trackTrialEvidence' },
  { id: 'appellate-remedies', labelKey: 'trackAppellate' },
] as const satisfies ReadonlyArray<{ id: TrackFilter; labelKey: string }>;

function matchesTrack(moduleNumber: number, track: TrackFilter): boolean {
  if (track === 'all') return true;
  if (track === 'pre-trial') return moduleNumber >= 0 && moduleNumber <= 2;
  if (track === 'special-property') return moduleNumber >= 3 && moduleNumber <= 5;
  if (track === 'trial-evidence') return moduleNumber >= 6 && moduleNumber <= 8;
  return moduleNumber >= 9;
}

export function CoursesDirectoryClient() {
  const { language, progressMap } = useAcademy();
  const strings = getUiStrings(language);
  const [track, setTrack] = useState<TrackFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [ownerCourses, setOwnerCourses] = useState<CustomCourseRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    // Lazy: Firestore stays out of /courses First Load JS; bundled
    // canonical modules render first, published owner courses merge in.
    import('@/lib/public-firestore-client')
      .then(({ publicFirestoreClient: fs }) =>
        fs.getDocs(
          fs.query(
            fs.collection(fs.db, 'courses'),
            fs.where('status', '==', 'published'),
            fs.limit(30)
          )
        )
      )
      .then((snap) => {
        if (cancelled || snap.empty) return;
        const rows: CustomCourseRow[] = [];
        const baseIds = new Set(ACADEMY_COURSE_METADATA.map((c) => c.id));
        snap.forEach((docSnap) => {
          if (baseIds.has(docSnap.id)) return;
          const d = docSnap.data();
          rows.push({
            id: docSnap.id,
            slug: String(d.slug || docSnap.id),
            moduleNumber: Number(d.moduleNumber ?? 11),
            title: String(d.title || ''),
            titlePa: d.titlePa ? String(d.titlePa) : undefined,
            titleHi: d.titleHi ? String(d.titleHi) : undefined,
            subjectTag: String(d.subjectTag || 'Published Module'),
            jurisdictionFocus: d.jurisdictionFocus ? String(d.jurisdictionFocus) : 'Punjab & India',
            summary: String(d.summary || ''),
          });
        });
        rows.sort((a, b) => a.moduleNumber - b.moduleNumber);
        setOwnerCourses(rows);
      })
      .catch(() => {
        // Fallback cleanly to canonical bundled modules
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalLessons = ACADEMY_COURSE_METADATA.reduce((sum, c) => sum + c.lessons.length, 0);
  const completedLessons = ACADEMY_COURSE_METADATA.reduce(
    (sum, c) => sum + c.lessons.filter((l) => progressMap[l.id]?.completed).length,
    0
  );

  const filteredCourses = useMemo<CourseMetadata[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return ACADEMY_COURSE_METADATA.filter((course) => {
      if (!matchesTrack(course.moduleNumber, track)) return false;
      if (!q) return true;
      return (
        course.title.toLowerCase().includes(q) ||
        course.titlePa.includes(searchQuery.trim()) ||
        course.titleHi.includes(searchQuery.trim()) ||
        course.subjectTag.toLowerCase().includes(q) ||
        course.summary.toLowerCase().includes(q) ||
        course.lessons.some(
          (l) =>
            l.title.toLowerCase().includes(q) ||
            l.governingStatute.toLowerCase().includes(q)
        )
      );
    });
  }, [track, searchQuery]);

  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-10">
      <Breadcrumbs
        items={[
          { label: strings.nav.home, href: '/' },
          { label: strings.courses.practiceDirectories, href: '/#practice-directories' },
          { label: strings.courses.canonicalCurriculum },
        ]}
        parentHref="/#practice-directories"
        parentLabel={strings.courses.practiceDirectories}
        showRoadmapReturn
      />

      {/* Editorial Header */}
      <header className="pb-8 border-b border-[var(--border-hairline)] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold tracking-wider uppercase text-[var(--link-color)] mb-2">
            {strings.courses.eyebrow}
          </p>
          <h1 className="type-chapter-heading text-3xl sm:text-4xl lg:text-5xl text-balance">
            {strings.courses.title}
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed">
            Eleven structured, trilingual criminal litigation modules engineered around the real procedural sequence of Punjab trial courts (Sunam &amp; Sangrur) and the Punjab and Haryana High Court—covering both pre-01 July 2024 transitional law and BNS/BNSS/BSA 2023.
          </p>
        </div>

        <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4 shrink-0 min-w-[220px]">
          <p className="text-xs text-[var(--ink-muted)]">{strings.courses.canonicalProgress}</p>
          <p className="font-mono-legal text-2xl font-semibold text-[var(--ink-primary)] tabular-nums mt-1">
            {completedLessons} / {totalLessons} {strings.courses.lessons}
          </p>
          <p className="text-[11px] text-[var(--ink-muted)] mt-1">
            {ACADEMY_COURSE_METADATA.length} {strings.courses.modulesActiveFree}
          </p>
        </div>
      </header>

      {/* Subject Phase Jump Links */}
      <nav aria-label="Subject phase modules on this page" className="pt-5 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold uppercase tracking-wider text-[var(--ink-muted)]">{strings.courses.jumpToSubject}</span>
        <a
          href="#phase11-complaint-to-police-report"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 11 · Complaint to Police Report
        </a>
        <a
          href="#phase12-custody-bail-offices"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 12 · Custody, Bail &amp; Court Offices
        </a>
        <a
          href="#phase13-medical-forensic-records"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 13 · Medical &amp; Forensic Records
        </a>
        <a
          href="#phase14-exhibits-electronic-evidence"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 14 · Exhibits &amp; Electronic Evidence
        </a>
        <a
          href="#phase15-trial-advocacy"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 15 · Trial Advocacy
        </a>
        <a
          href="#phase16-vigilance-ndps-arms"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 16 · Vigilance, NDPS &amp; Arms Act
        </a>
        <a
          href="#phase17-matrimonial-protective-remedies"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 17 · Matrimonial &amp; Protective Remedies
        </a>
        <a
          href="#phase18-motor-accidents-mact"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 18 · Motor Accidents &amp; MACT
        </a>
        <a
          href="#phase19-punjab-special-cyber-financial"
          className="inline-flex items-center min-h-11 px-3 py-1.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:underline"
        >
          Phase 19 · Punjab Special, Cyber &amp; Financial
        </a>
      </nav>

      {/* Search & Track Filter Controls */}
      <div className="py-6 border-b border-[var(--border-hairline)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search" autoComplete="off" enterKeyHint="search"
            suppressHydrationWarning
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={strings.courses.filterAria}
            placeholder={strings.courses.filterPlaceholder}
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1 p-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          role="group"
          aria-label={strings.courses.trackFilterAria}
        >
          {TRACK_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              suppressHydrationWarning
              aria-pressed={track === item.id}
              onClick={() => setTrack(item.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-11 ${
                track === item.id
                  ? 'bg-[var(--accent-burgundy)] text-white'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {strings.courses[item.labelKey]}
            </button>
          ))}
        </div>
      </div>

      {/* Module Catalogue Grid */}
      <section className="py-8" aria-label="Canonical Curriculum Modules">
        {filteredCourses.length === 0 ? (
          <EmptyState
            headingLevel={2}
            statusKind="info"
            statusLabel={strings.courses.noMatchStatus}
            title={strings.courses.noMatchTitle}
            description={strings.courses.noMatchBody}
            actionHref="/#roadmap"
            actionLabel={strings.courses.roadmapAction}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => {
              const moduleCode = String(course.moduleNumber).padStart(2, '0');
              const doneCount = course.lessons.filter(
                (l) => progressMap[l.id]?.completed
              ).length;
              const allDone = doneCount === course.lessons.length && course.lessons.length > 0;
              const firstLesson = course.lessons[0];

              return (
                <article
                  key={course.id}
                  className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col justify-between"
                >
                  <div className="p-6 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)] font-mono-legal tabular-nums">
                      <span>
                        {strings.courses.module} {moduleCode} · {course.subjectTag}
                      </span>
                      <span>
                        {course.lessons.length}{' '}
                        {course.lessons.length === 1 ? strings.courses.chapter : strings.courses.chapters}
                      </span>
                    </div>

                    <h2 className="font-display text-xl font-semibold text-[var(--ink-primary)] leading-snug">
                      <Link
                        href={`/courses/${course.slug}`}
                        className="hover:text-[var(--link-color)] transition-colors"
                      >
                        {language === 'pa'
                          ? course.titlePa
                          : language === 'hi'
                            ? course.titleHi
                            : course.title}
                      </Link>
                    </h2>

                    {language === 'bilingual' && (
                      <p lang="pa" className="font-gurmukhi text-sm text-[var(--link-color)]">
                        {course.titlePa}
                      </p>
                    )}

                    <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                      {language === 'pa' ? course.summaryPa : course.summary}
                    </p>

                    <p className="text-xs text-[var(--ink-muted)] pt-1">
                      {strings.courses.jurisdiction} {course.jurisdictionFocus}
                    </p>

                    {/* Compact Chapter Preview List */}
                    <ul className="pt-3 border-t border-[var(--border-hairline)] space-y-1.5 text-xs">
                      {course.lessons.map((lesson, idx) => {
                        const lessonDone = Boolean(progressMap[lesson.id]?.completed);
                        return (
                          <li key={lesson.id} className="flex items-start justify-between gap-2">
                            <Link
                              href={`/courses/${course.slug}/${lesson.slug}`}
                              className="text-[var(--ink-primary)] hover:text-[var(--link-color)] hover:underline leading-snug"
                            >
                              {idx + 1}. {lesson.title}
                            </Link>
                            {lessonDone && (
                              <CheckCircle2
                                className="w-3.5 h-3.5 text-[var(--status-success-fg)] shrink-0 mt-0.5"
                                role="img"
                                aria-label={strings.courses.completedAria}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="px-6 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--ink-muted)] inline-flex items-center gap-1.5 tabular-nums">
                      {allDone ? (
                        <>
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-[var(--status-success-fg)]"
                            aria-hidden="true"
                          />
                          <span>{strings.courses.completed} ({doneCount}/{course.lessons.length})</span>
                        </>
                      ) : (
                        <>
                          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {doneCount}/{course.lessons.length} {strings.courses.done}
                          </span>
                        </>
                      )}
                    </span>

                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <Link
                        href={`/courses/${course.slug}`}
                        className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline whitespace-nowrap"
                      >
                        {strings.courses.overview}
                      </Link>
                      {firstLesson && (
                        <Link
                          href={`/courses/${course.slug}/${firstLesson.slug}`}
                          className="inline-flex items-center gap-1 text-[var(--link-color)] hover:underline whitespace-nowrap"
                        >
                          <span>{strings.courses.start}</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {LAZY_PANELS.map(({ id, title, Panel }) => (
        <LazyPanelShell key={id} id={id} title={title} Panel={Panel} />
      ))}

      {/* Owner-Published Custom Firestore Modules (if any) */}
      {ownerCourses.length > 0 && (
        <section className="pt-8 border-t border-[var(--border-hairline)] space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--link-color)]">
              Owner-Published Supplemental Modules · Firestore Live
            </p>
            <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)] mt-1">
              Additional Chambers Curriculum
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ownerCourses.map((c) => (
              <article
                key={c.id}
                className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-2"
              >
                <p className="font-mono-legal text-xs text-[var(--ink-muted)]">
                  Module {String(c.moduleNumber).padStart(2, '0')} · {c.subjectTag}
                </p>
                <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                  {c.title}
                </h3>
                {c.titlePa && (
                  <p lang="pa" className="font-gurmukhi text-xs text-[var(--link-color)]">
                    {c.titlePa}
                  </p>
                )}
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{c.summary}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

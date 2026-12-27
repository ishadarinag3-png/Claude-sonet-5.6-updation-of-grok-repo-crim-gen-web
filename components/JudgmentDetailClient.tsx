'use client';

import React, { useEffect, useState } from 'react';
import { DateTimeValue, TemplatedDateTime } from '@/components/ui/DateTimeValue';
import Link from 'next/link';
import {
  ExternalLink,
  BookmarkPlus,
  Flag,
  Check,
  FileText,
  BookOpen,
  AlertTriangle,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useAcademy } from '@/components/AcademyProvider';
import type { JudgmentDocumentClass, JudgmentRecord } from '@/lib/sample-judgments';
import { isDraftVerificationPending } from '@/lib/judgment-draft-status';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { StatusIndicator } from '@/components/ui/StatusIndicator';

// perf5: the archive record is resolved by the server page and passed in,
// so this client no longer statically imports judgments-archive (and,
// through it, the phase07 precedent corpus), sample-judgments or
// course-metadata. The report panel only renders on demand.
const ReportErrorPanel = dynamic(() => import('@/components/phase07/ReportErrorPanel').then((m) => m.ReportErrorPanel), { ssr: false });

async function loadFirestore() {
  const { publicFirestoreClient } = await import('@/lib/public-firestore-client');
  return publicFirestoreClient;
}

function isSafeHttpsUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function JudgmentDetailClient({ slug, initialJudgment }: { slug: string; initialJudgment: JudgmentRecord | null }) {
  const { language, user, signIn } = useAcademy();
  const detail = getUiStrings(language).judgmentDetail;
  const documentClasses = getUiStrings(language).judgmentsArchive.results.documentClasses;
  const [judgment, setJudgment] = useState<JudgmentRecord | null>(initialJudgment);
  const [lessonLinks, setLessonLinks] = useState<Record<string, { courseSlug: string; lessonSlug: string; title: string }>>({});

  // Connected-lesson links need course metadata; load it only when the
  // displayed record actually flags affected lessons.
  const affectedLessonSlugs = judgment?.affectedLessonSlugs;
  useEffect(() => {
    if (!affectedLessonSlugs || affectedLessonSlugs.length === 0) return;
    let cancelled = false;
    void import('@/lib/course-metadata').then(({ ACADEMY_COURSE_METADATA }) => {
      if (cancelled) return;
      const links: Record<string, { courseSlug: string; lessonSlug: string; title: string }> = {};
      for (const lessonSlug of affectedLessonSlugs) {
        const found = ACADEMY_COURSE_METADATA.flatMap((c) =>
          c.lessons.map((l) => ({ courseSlug: c.slug, lesson: l }))
        ).find((pair) => pair.lesson.slug === lessonSlug);
        if (found) links[lessonSlug] = { courseSlug: found.courseSlug, lessonSlug: found.lesson.slug, title: found.lesson.title };
      }
      setLessonLinks(links);
    });
    return () => { cancelled = true; };
  }, [affectedLessonSlugs]);
  const [loading, setLoading] = useState(!judgment);
  const [saved, setSaved] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);

  // Correction Report (M11 / P07.14-P07.15)
  const [showReport, setShowReport] = useState(false);

  useEffect(() => {
    const fetchJudgment = async () => {
      try {
        const fs = await loadFirestore();
        const q = fs.query(
          fs.collection(fs.db, 'judgments'),
          fs.where('slug', '==', slug),
          fs.where('status', '==', 'published'),
          fs.limit(1)
        );
        const snap = await fs.getDocs(q);
        if (!snap.empty) {
          const docSnap = snap.docs[0];
          const d = docSnap.data();
          setJudgment({
            id: docSnap.id,
            slug: String(d.slug || slug),
            caseTitle: String(d.caseTitle || ''),
            citation: String(d.citation || ''),
            courtName: String(d.courtName || ''),
            bench: String(d.bench || ''),
            decisionDate: String(d.decisionDate || ''),
            statutes: Array.isArray(d.statutes) ? d.statutes.map(String) : [],
            headnote: String(d.headnote || ''),
            headnotePa: String(d.headnotePa || ''),
            headnoteHi: String(d.headnoteHi || ''),
            fullSummary: String(d.fullSummary || ''),
            pdfUrl: d.pdfUrl ? String(d.pdfUrl) : undefined,
            officialSourceUrl: String(d.officialSourceUrl || ''),
            documentClass: d.documentClass ? (String(d.documentClass) as JudgmentDocumentClass) : undefined,
            caseNumbers: Array.isArray(d.caseNumbers) ? d.caseNumbers.map(String) : undefined,
            orderSeries: d.orderSeries ? String(d.orderSeries) : undefined,
            sourcePostingDate: d.sourcePostingDate ? String(d.sourcePostingDate) : undefined,
            academyPublicationDate: d.academyPublicationDate ? String(d.academyPublicationDate) : undefined,
            gazettePublicationDate: d.gazettePublicationDate ? String(d.gazettePublicationDate) : undefined,
            commencementDate: d.commencementDate ? String(d.commencementDate) : undefined,
            effectiveDate: d.effectiveDate ? String(d.effectiveDate) : undefined,
            contentHash: d.contentHash ? String(d.contentHash) : undefined,
            revisionNumber: typeof d.revisionNumber === 'number' ? d.revisionNumber : undefined,
            affectedLessonSlugs: Array.isArray(d.affectedLessonSlugs) ? d.affectedLessonSlugs.map(String) : undefined,
            withdrawalReason: d.withdrawalReason ? String(d.withdrawalReason) : undefined,
            status: 'published',
            isSample: Boolean(d.isSample),
          });
        }
      } catch {
        // Fallback to sample judgment if present
      } finally {
        setLoading(false);
      }
    };
    void fetchJudgment();
  }, [slug]);

  const handleBookmark = async () => {
    if (!judgment || savingBookmark) return;
    if (!user) {
      await signIn();
      return;
    }
    setSavingBookmark(true);
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.addDoc(fs.collection(fs.db, 'users', user.uid, 'notes'), {
        ownerId: user.uid,
        title: `Judgment: ${judgment.caseTitle}`.slice(0, 180),
        content: `Citation: ${judgment.citation}\nCourt: ${judgment.courtName}\nDate: ${judgment.decisionDate}\nStatutes: ${judgment.statutes.join(', ')}\n\nRatio / Headnote:\n${judgment.headnote}`.slice(
          0,
          8000
        ),
        category: 'bookmark',
        linkedSlug: judgment.slug.slice(0, 160),
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.CREATE, `users/${user.uid}/notes`);
    } finally {
      setSavingBookmark(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[960px] px-4 sm:px-6 py-12">
        <div className="h-64 border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse" />
      </div>
    );
  }

  if (!judgment) {
    return (
      <div className="mx-auto max-w-[960px] px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold text-[var(--ink-primary)]">
          {detail.notFoundHeading}
        </h1>
        <p className="text-sm text-[var(--ink-muted)] mt-2">
          {detail.notFoundBody}
        </p>
        <Link
          href="/judgments"
          className="inline-block mt-6 px-5 py-2.5 text-sm font-medium bg-[var(--accent-burgundy)] text-white"
        >
          {detail.backToPortal}
        </Link>
      </div>
    );
  }

  const safeOfficialUrl = isSafeHttpsUrl(judgment.officialSourceUrl);
  const safePdfUrl = isSafeHttpsUrl(judgment.pdfUrl);

  return (
    <article className="mx-auto max-w-[960px] px-4 sm:px-6 py-10">
      <Breadcrumbs
        items={[
          { label: detail.breadcrumbHome, href: '/' },
          { label: detail.breadcrumbDaily, href: '/daily-judgments' },
          { label: detail.breadcrumbArchive, href: '/judgments' },
          { label: judgment.caseTitle },
        ]}
        parentHref="/judgments"
        parentLabel={detail.breadcrumbArchive}
      />

      <header className="pb-6 border-b border-[var(--border-hairline)] space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusIndicator
            kind='unverified'
            label={judgment.isSample ? detail.statusSample : isDraftVerificationPending(judgment) ? detail.statusDraftPending : detail.statusPublishedUnrecorded}
          />
          {judgment.documentClass && (
            <span className="px-2 py-0.5 text-[11px] font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]">
              {documentClasses[judgment.documentClass]}
            </span>
          )}
          <p className="text-xs font-mono-legal text-[var(--link-color)]">
            {judgment.courtName} · {judgment.citation} · <TemplatedDateTime template={detail.decidedOn} value={judgment.decisionDate} />
          </p>
        </div>
        <h1 className="type-chapter-heading text-3xl sm:text-4xl mt-2 leading-tight">
          {judgment.caseTitle}
        </h1>
        <p className="text-sm text-[var(--ink-muted)] mt-2">
          {detail.benchAuthority.replace('{bench}', judgment.bench)}
          {judgment.caseNumbers && judgment.caseNumbers.length > 0
            ? ` · ${detail.caseNos.replace('{numbers}', judgment.caseNumbers.join(', '))}`
            : ''}
          {judgment.orderSeries
            ? ` · ${detail.series.replace('{series}', judgment.orderSeries)}`
            : ''}
        </p>
        <p className="text-xs font-mono-legal text-[var(--ink-secondary)] mt-2">
          {detail.keyStatutes.replace('{statutes}', judgment.statutes.join(' · '))}
        </p>

        {/* Separated Legal, Source Posting, Gazette & Commencement Dates (P08.24–P08.25) */}
        {(judgment.sourcePostingDate ||
          judgment.academyPublicationDate ||
          judgment.gazettePublicationDate ||
          judgment.commencementDate ||
          judgment.effectiveDate ||
          judgment.revisionNumber) && (
          <dl className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 p-3.5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs">
            <div>
              <dt className="text-[var(--ink-muted)]">{detail.dates.decision}</dt>
              <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.decisionDate} /></dd>
            </div>
            {judgment.sourcePostingDate && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.sourcePosting}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.sourcePostingDate} /></dd>
              </div>
            )}
            {judgment.academyPublicationDate && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.academyPublished}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.academyPublicationDate} /></dd>
              </div>
            )}
            {judgment.gazettePublicationDate && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.gazette}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.gazettePublicationDate} /></dd>
              </div>
            )}
            {judgment.commencementDate && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.commencement}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.commencementDate} /></dd>
              </div>
            )}
            {judgment.effectiveDate && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.effective}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]"><DateTimeValue value={judgment.effectiveDate} /></dd>
              </div>
            )}
            {judgment.revisionNumber && (
              <div>
                <dt className="text-[var(--ink-muted)]">{detail.dates.revision}</dt>
                <dd className="font-mono-legal text-[var(--ink-primary)]">
                  {detail.dates.revisionValue.replace('{number}', String(judgment.revisionNumber))}
                  {judgment.contentHash ? ` (${judgment.contentHash.slice(0, 8)})` : ''}
                </dd>
              </div>
            )}
          </dl>
        )}

        {judgment.withdrawalReason && (
          <div className="mt-3 p-3.5 border border-[var(--accent-burgundy)] bg-[var(--bg-surface)] text-xs text-[var(--accent-burgundy-ink)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">{detail.withdrawalHeading}</p>
              <p className="mt-0.5 text-[var(--ink-primary)]">{judgment.withdrawalReason}</p>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savingBookmark}
            onClick={() => void handleBookmark()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 whitespace-nowrap"
          >
            {saved ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{saved ? detail.bookmarked : detail.saveToNotebook}</span>
          </button>
          <span className="sr-only" role="status">{saved ? detail.bookmarked : ''}</span>

          {safePdfUrl && (
            <a
              href={safePdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{detail.openOfficialPdf}</span>
            </a>
          )}

          {safeOfficialUrl && (
            <a
              href={safeOfficialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{detail.verifyOnPortal}</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowReport((prev) => !prev)}
            aria-expanded={showReport}
            aria-controls="judgment-report-correction"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--accent-burgundy-ink)] whitespace-nowrap"
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{detail.reportCorrection}</span>
          </button>
        </div>
      </header>

      {/* Ratio Decidendi / Multilingual Headnote */}
      <section className="py-8 border-b border-[var(--border-hairline)] space-y-5">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)] mb-2">
            {detail.headnoteHeading}
          </h2>
          <p className="text-base text-[var(--ink-secondary)] leading-relaxed legal-prose">
            {judgment.headnote}
          </p>
        </div>

        {(language === 'pa' || language === 'bilingual') && judgment.headnotePa && (
          <div className="p-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
            <p className="text-xs font-semibold text-[var(--accent-burgundy-ink)] mb-1">
              <span lang="pa">ਪੰਜਾਬੀ ਸਾਰ</span> (Punjabi Gurmukhi Headnote)
            </p>
            <p lang="pa" className="text-sm text-[var(--ink-primary)] leading-relaxed">
              {judgment.headnotePa}
            </p>
          </div>
        )}

        {language === 'hi' && judgment.headnoteHi && (
          <div className="p-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
            <p className="text-xs font-semibold text-[var(--accent-burgundy-ink)] mb-1">
              <span lang="hi">हिन्दी सार</span> (Hindi Headnote)
            </p>
            <p lang="hi" className="text-sm text-[var(--ink-primary)] leading-relaxed">
              {judgment.headnoteHi}
            </p>
          </div>
        )}
      </section>

      {/* Full Analytical Summary */}
      <section className="py-8 border-b border-[var(--border-hairline)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)] mb-3">
          {detail.fullAnalysisHeading}
        </h2>
        <div className="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed whitespace-pre-line legal-prose">
          {judgment.fullSummary}
        </div>
      </section>

      {/* Flagged Academy Chapters (P08.24) */}
      {judgment.affectedLessonSlugs && judgment.affectedLessonSlugs.length > 0 && (
        <section className="py-6 border-b border-[var(--border-hairline)] space-y-3">
          <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
            {detail.connectedLessonsHeading}
          </h2>
          <div className="flex flex-wrap gap-2">
            {judgment.affectedLessonSlugs.map((lessonSlug) => {
              const found = lessonLinks[lessonSlug];
              if (!found) {
                return (
                  <span
                    key={lessonSlug}
                    className="px-2.5 py-1 text-xs font-mono-legal border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]"
                  >
                    {lessonSlug}
                  </span>
                );
              }
              return (
                <Link
                  key={lessonSlug}
                  href={`/courses/${found.courseSlug}/${found.lessonSlug}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--link-color)] hover:border-[var(--accent-burgundy)]"
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{found.title}</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Source Correction & Local Variation Form (M11 / P07.14-P07.15) */}
      {showReport && (
        <div className="mt-8" id="judgment-report-correction">
          <ReportErrorPanel
            targetType="judgment"
            targetId={judgment.id}
            targetTitle={judgment.caseTitle}
            currentRevision={judgment.revisionNumber ? detail.dates.revisionValue.replace('{number}', String(judgment.revisionNumber)) : 'v1.0'}
            defaultAffectedLabel={judgment.citation}
            defaultOpen={true}
          />
        </div>
      )}
    </article>
  );
}

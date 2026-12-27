'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { TemplatedDateTime } from '@/components/ui/DateTimeValue';
import Link from 'next/link';
import {
  Trash2,
  Plus,
  BookOpen,
  CheckCircle2,
  Download,
  AlertTriangle,
  ExternalLink,
  Scale,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { ACADEMY_COURSE_METADATA } from '@/lib/course-metadata';
import { isSafeHttpUrl } from '@/lib/governance';
import type {
  PrecedentRecord,
  PrivateResearchCard,
  StudyChangeNotice,
} from '@/lib/phase07/precedent-data';

// perf5: precedent-data (121 kB source) is only used for signed-in
// research cards, so it loads on demand after auth instead of sitting in
// /notebook First Load for every guest.
type PrecedentDataModule = typeof import('@/lib/phase07/precedent-data');

async function loadFirestore() {
  const { publicFirestoreClient } = await import('@/lib/public-firestore-client');
  return publicFirestoreClient;
}

interface NoteItem {
  id: string;
  title: string;
  content: string;
  category: 'note' | 'bookmark' | 'draft' | 'checklist';
  linkedSlug?: string;
}

export function NotebookClient() {
  const { user, authReady, signIn, progressMap, language } = useAcademy();
  const strings = getUiStrings(language);
  const nb = strings.notebook;
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [researchCards, setResearchCards] = useState<PrivateResearchCard[]>([]);
  const [precedentData, setPrecedentData] = useState<PrecedentDataModule | null>(null);
  const [precedents, setPrecedents] = useState<PrecedentRecord[]>([]);
  const [notices, setNotices] = useState<StudyChangeNotice[]>([]);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Research card comment editing & export preview
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editingComment, setEditingComment] = useState('');
  const [exportFormat, setExportFormat] = useState<'markdown' | 'text'>('markdown');
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [exportSummary, setExportSummary] = useState<string | null>(null);

  // New note form
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<'note' | 'bookmark' | 'draft' | 'checklist'>('note');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [missingFields, setMissingFields] = useState(false);

  const uid = user?.uid ?? null;
  const loading = Boolean(authReady && uid && loadedUid !== uid);

  const fetchNotesList = useCallback(async (targetUid: string): Promise<NoteItem[]> => {
    const fs = await loadFirestore();
    const q = fs.query(
      fs.collection(fs.db, 'users', targetUid, 'notes'),
      fs.where('ownerId', '==', targetUid),
      fs.limit(50)
    );
    const snap = await fs.getDocs(q);
    const list: NoteItem[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      list.push({
        id: docSnap.id,
        title: String(d.title || ''),
        content: String(d.content || ''),
        category:
          d.category === 'bookmark' ||
          d.category === 'draft' ||
          d.category === 'checklist'
            ? d.category
            : 'note',
        linkedSlug: d.linkedSlug ? String(d.linkedSlug) : undefined,
      });
    });
    return list;
  }, []);

  const fetchResearchCardsList = useCallback(async (targetUid: string): Promise<PrivateResearchCard[]> => {
    const fs = await loadFirestore();
    const q = fs.query(
      fs.collection(fs.db, 'users', targetUid, 'researchCards'),
      fs.where('ownerId', '==', targetUid),
      fs.limit(50)
    );
    const snap = await fs.getDocs(q);
    const cards: PrivateResearchCard[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      cards.push({
        id: docSnap.id,
        ownerId: String(d.ownerId || targetUid),
        precedentId: String(d.precedentId || ''),
        precedentTitle: String(d.precedentTitle || ''),
        proposition: String(d.proposition || ''),
        passageLocator: String(d.passageLocator || ''),
        sourceVersion: String(d.sourceVersion || 'v1.0'),
        sourceRevisionStatus:
          d.sourceRevisionStatus === 'corrected' ||
          d.sourceRevisionStatus === 'superseded' ||
          d.sourceRevisionStatus === 'withdrawn'
            ? d.sourceRevisionStatus
            : 'active',
        accessDate: String(d.accessDate || ''),
        officialSourceUrl: d.officialSourceUrl ? String(d.officialSourceUrl) : undefined,
        contentClassification:
          d.contentClassification === 'quotation' ||
          d.contentClassification === 'paraphrase' ||
          d.contentClassification === 'commentary' ||
          d.contentClassification === 'local_practice'
            ? d.contentClassification
            : 'fictional_illustration',
        learnerComment: String(d.learnerComment || ''),
        redactedOrConfidential: Boolean(d.redactedOrConfidential),
      });
    });
    return cards;
  }, []);

  const loadNotes = useCallback(async () => {
    if (!uid) return;
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      const [list, cards] = await Promise.all([
        fetchNotesList(uid),
        fetchResearchCardsList(uid),
      ]);
      setNotes(list);
      setResearchCards(cards);
      setLoadedUid(uid);
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.LIST, `users/${uid}/notes`);
    }
  }, [uid, fetchNotesList, fetchResearchCardsList]);

  useEffect(() => {
    if (!authReady || !uid) return;
    let cancelled = false;
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    loadFirestore()
      .then((loaded) => {
        fs = loaded;
        return Promise.all([
          fetchNotesList(uid),
          fetchResearchCardsList(uid),
          import('@/lib/phase07/precedent-data'),
          loaded
            .getDocs(
              loaded.query(
                loaded.collection(loaded.db, 'precedents'),
                loaded.where('reviewState', 'in', ['approved', 'withdrawn']),
                loaded.limit(40)
              )
            )
            .catch(() => null),
          loaded
            .getDocs(
              loaded.query(
                loaded.collection(loaded.db, 'studyChangeNotices'),
                loaded.where('editorialStatus', '==', 'approved'),
                loaded.limit(30)
              )
            )
            .catch(() => null),
        ]);
      })
      .then(([list, cards, precedentModule, precSnap, noticeSnap]) => {
        if (cancelled) return;
        setPrecedentData(precedentModule);
        setNotes(list);
        setResearchCards(cards);

        if (precSnap && !precSnap.empty) {
          const merged = new Map<string, PrecedentRecord>(
            precedentModule.SAMPLE_PRECEDENT_RECORDS.map((p) => [p.precedentId, p])
          );
          precSnap.forEach((docSnap) => {
            const d = docSnap.data();
            merged.set(docSnap.id, {
              ...(precedentModule.SAMPLE_PRECEDENT_RECORDS[0]),
              precedentId: String(d.precedentId || docSnap.id),
              slug: String(d.slug || docSnap.id),
              title: String(d.title || ''),
              revisionLabel: String(d.revisionLabel || 'v1.0'),
              reviewState:
                d.reviewState === 'withdrawn' || d.reviewState === 'draft' || d.reviewState === 'in_review'
                  ? d.reviewState
                  : 'approved',
              withdrawalReason: d.withdrawalReason ? String(d.withdrawalReason) : undefined,
              redactedOrConfidential: Boolean(d.redactedOrConfidential),
            });
          });
          setPrecedents(Array.from(merged.values()));
        } else {
          setPrecedents(precedentModule.SAMPLE_PRECEDENT_RECORDS);
        }

        if (noticeSnap && !noticeSnap.empty) {
          const mergedNotices = new Map<string, StudyChangeNotice>(
            precedentModule.filterApprovedStudyNotices(precedentModule.SAMPLE_STUDY_CHANGE_NOTICES).map((n) => [n.noticeId, n])
          );
          noticeSnap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d.editorialStatus === 'approved') {
              mergedNotices.set(docSnap.id, {
                noticeId: String(d.noticeId || docSnap.id),
                targetType: 'precedent',
                targetId: String(d.targetId || ''),
                targetTitle: String(d.targetTitle || ''),
                changeType:
                  d.changeType === 'withdrawal' ||
                  d.changeType === 'textual_correction' ||
                  d.changeType === 'local_variation'
                    ? d.changeType
                    : 'pinpoint_repair',
                revisionFrom: String(d.revisionFrom || 'v1.0'),
                revisionTo: String(d.revisionTo || 'v1.1'),
                summary: String(d.summary || ''),
                affectedLessons: Array.isArray(d.affectedLessons) ? d.affectedLessons.map(String) : [],
                affectedTranslations: Array.isArray(d.affectedTranslations) ? d.affectedTranslations.map(String) : [],
                affectedDiagrams: Array.isArray(d.affectedDiagrams) ? d.affectedDiagrams.map(String) : [],
                editorialStatus: 'approved',
              });
            }
          });
          setNotices(Array.from(mergedNotices.values()));
        } else {
          setNotices(precedentModule.filterApprovedStudyNotices(precedentModule.SAMPLE_STUDY_CHANGE_NOTICES));
        }

        setLoadedUid(uid);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadedUid(uid);
          if (fs) fs.handleFirestoreError(error, fs.OperationType.LIST, `users/${uid}/notes`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, fetchNotesList, fetchResearchCardsList]);

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    if (!title.trim() || !content.trim()) {
      setMissingFields(true);
      setFormError(nb.formErrorMissing);
      return;
    }
    setSaving(true);
    setMissingFields(false);
    setFormError(null);
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.addDoc(fs.collection(fs.db, 'users', uid, 'notes'), {
        ownerId: uid,
        title: title.trim().slice(0, 180),
        content: content.trim().slice(0, 8000),
        category,
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      });
      setTitle('');
      setContent('');
      await loadNotes();
    } catch (error) {
      setFormError(nb.formErrorSave);
      try {
        if (fs) fs.handleFirestoreError(error, fs.OperationType.CREATE, `users/${uid}/notes`);
      } catch {
        // Logged
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!uid) return;
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.deleteDoc(fs.doc(fs.db, 'users', uid, 'notes', noteId));
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.DELETE, `users/${uid}/notes/${noteId}`);
    }
  };

  const handleUpdateCardComment = async (card: PrivateResearchCard) => {
    if (!uid) return;
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.updateDoc(fs.doc(fs.db, 'users', uid, 'researchCards', card.id), {
        learnerComment: editingComment.trim().slice(0, 4000),
        updatedAt: fs.serverTimestamp(),
      });
      setResearchCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, learnerComment: editingComment.trim() } : c))
      );
      setEditingCardId(null);
      setEditingComment('');
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.UPDATE, `users/${uid}/researchCards/${card.id}`);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    if (!uid) return;
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.deleteDoc(fs.doc(fs.db, 'users', uid, 'researchCards', cardId));
      setResearchCards((prev) => prev.filter((c) => c.id !== cardId));
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.DELETE, `users/${uid}/researchCards/${cardId}`);
    }
  };

  const handleExportResearchCards = () => {
    if (!precedentData) return;
    const result = precedentData.exportResearchCardsRestricted(researchCards, precedents, notices, exportFormat);
    setExportPreview(result.exportedText);
    setExportSummary(
      nb.exportSummary
        .replace('{included}', String(result.includedCount))
        .replace('{blocked}', String(result.blockedWithdrawnIds.length))
        .replace('{redacted}', String(result.redactedCardIds.length))
    );
  };

  if (!authReady) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 sm:px-6 py-16">
        <div className="h-48 border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-[760px] px-4 sm:px-6 py-20 text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-2">
          {nb.signInEyebrow}
        </p>
        <h1 className="font-display text-4xl font-semibold text-[var(--ink-primary)]">
          {nb.signInHeading}
        </h1>
        <p className="text-sm sm:text-base text-[var(--ink-secondary)] mt-3 max-w-lg mx-auto">
          {nb.signInBody}
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="mt-6 px-6 py-3 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)]"
        >
          {nb.signInButton}
        </button>
      </div>
    );
  }

  const allLessons = ACADEMY_COURSE_METADATA.flatMap((c) =>
    c.lessons.map((l) => ({ course: c, lesson: l }))
  );
  const completedLessons = allLessons.filter(
    ({ lesson }) => progressMap[lesson.id]?.completed
  ).length;

  const filteredNotes =
    categoryFilter === 'all'
      ? notes
      : notes.filter((n) => n.category === categoryFilter);

  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6 py-12">
      <div className="pb-8 border-b border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider uppercase text-[var(--accent-burgundy-ink)] mb-2">
            {nb.workspaceEyebrow}
          </p>
          <h1 className="font-display text-4xl font-semibold text-[var(--ink-primary)]">
            {nb.notebookHeading.replace('{name}', user.displayName || nb.advocateFallback)}
          </h1>
          <p className="text-sm text-[var(--ink-muted)] mt-1">
            {nb.progressLine
              .replace('{email}', user.email ?? '')
              .replace('{completed}', String(completedLessons))
              .replace('{total}', String(allLessons.length))}
          </p>
        </div>
      </div>

      {/* Canonical Progress Overview */}
      <section className="py-8 border-b border-[var(--border-hairline)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)] mb-4">
          {nb.curriculumHeading}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {allLessons.map(({ course, lesson }) => {
            const p = progressMap[lesson.id];
            return (
              <Link
                key={lesson.id}
                href={`/courses/${course.slug}/${lesson.slug}`}
                className="p-4 border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-burgundy)] transition-colors"
              >
                <p className="text-xs text-[var(--ink-muted)]">
                  {nb.moduleLabel.replace('{number}', String(course.moduleNumber))}
                </p>
                <p className="text-sm font-semibold text-[var(--ink-primary)] mt-1 line-clamp-2">
                  {lesson.title}
                </p>
                <p className="text-xs mt-3 inline-flex items-center gap-1.5 text-[var(--accent-burgundy-ink)]">
                  {p?.completed ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {nb.completedMcq
                          .replace('{score}', String(p.mcqScore))
                          .replace('{total}', String(p.mcqTotal))}
                      </span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                      <span className="text-[var(--ink-muted)]">{nb.inProgress}</span>
                    </>
                  )}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Phase 07 Private Research Reference Cards & Restricted Citation Export (P07.13, P07.16-17, A07.01) */}
      <section className="py-8 border-b border-[var(--border-hairline)] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-1">
              {nb.researchEyebrow}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)]">
              {nb.researchHeading.replace('{count}', String(researchCards.length))}
            </h2>
            <p className="text-xs text-[var(--ink-secondary)] mt-1">
              {nb.researchIntro}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={nb.exportFormatAria}
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'markdown' | 'text')}
              className="px-3 py-2 text-xs border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] min-h-11"
            >
              <option value="markdown">{nb.markdownOption}</option>
              <option value="text">{nb.plainTextOption}</option>
            </select>
            <button
              type="button"
              onClick={handleExportResearchCards}
              disabled={researchCards.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--accent-navy)] text-white disabled:opacity-50 min-h-11"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{nb.exportButton}</span>
            </button>
            <Link
              href="/precedents"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] min-h-11"
            >
              <Scale className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{nb.browsePrecedents}</span>
            </Link>
          </div>
        </div>

        {exportPreview && (
          <div className="p-4 border border-[var(--accent-navy)] bg-[var(--bg-surface)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--accent-navy-ink)]">{exportSummary}</span>
              <button
                type="button"
                onClick={() => setExportPreview(null)}
                className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] underline"
              >
                {nb.closeExportPreview}
              </button>
            </div>
            <pre tabIndex={0} role="region" aria-label={nb.exportPreviewAria} className="p-3 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs whitespace-pre-wrap font-mono-legal max-h-72 overflow-y-auto">
              {exportPreview}
            </pre>
          </div>
        )}

        {researchCards.length === 0 ? (
          <div className="p-6 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm text-[var(--ink-muted)]">
            {nb.noCardsBefore}{' '}
            <Link href="/precedents" className="text-[var(--link-color)] underline">
              {nb.noCardsLink}
            </Link>{' '}
            {nb.noCardsAfter}
          </div>
        ) : (
          <div className="space-y-4">
            {(precedentData ? precedentData.propagateCorrectionOrWithdrawal(researchCards, precedents, notices) : []).map((state) => {
              const { card } = state;
              const isWithdrawn = state.effectiveStatus === 'withdrawn';
              const isCorrected = state.effectiveStatus === 'corrected';
              return (
                <article
                  key={card.id}
                  className="p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-2">
                    <div className="space-y-1">
                      <p className="text-[11px] font-mono-legal text-[var(--accent-burgundy-ink)]">
                        {precedentData?.CONTENT_CLASSIFICATION_LABELS[card.contentClassification] ?? ''} ·{' '}
                        <TemplatedDateTime
                          template={nb.locatorLine
                            .replace('{locator}', card.passageLocator)
                            .replace('{version}', card.sourceVersion)}
                          value={card.accessDate}
                        />
                      </p>
                      <h3 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                        {card.precedentTitle}
                      </h3>
                    </div>
                    <button
                      type="button"
                      aria-label={nb.deleteCardAria.replace('{title}', card.precedentTitle)}
                      onClick={() => void handleDeleteCard(card.id)}
                      className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--accent-burgundy-ink)]"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  {(isWithdrawn || isCorrected || card.redactedOrConfidential) && (
                    <div
                      className={`p-3 border text-xs flex items-start gap-2 ${
                        isWithdrawn
                          ? 'border-[var(--accent-burgundy)] bg-[var(--accent-burgundy)]/10 text-[var(--accent-burgundy-ink)]'
                          : 'border-[var(--accent-navy)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>
                          {isWithdrawn
                            ? nb.withdrawnAlert
                            : card.redactedOrConfidential
                              ? nb.restrictedAlert
                              : nb.correctionAlert}
                        </strong>{' '}
                        {state.statusNote}
                      </span>
                    </div>
                  )}

                  <div className="p-3.5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                      {nb.propositionHeading}
                    </p>
                    <p className="text-[var(--ink-primary)]">{card.proposition}</p>
                  </div>

                  <div className="p-3.5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        {nb.learnerCommentHeading}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCardId(card.id);
                          setEditingComment(card.learnerComment);
                        }}
                        className="text-[var(--link-color)] hover:underline"
                      >
                        {nb.editComment}
                      </button>
                    </div>
                    {editingCardId === card.id ? (
                      <div className="space-y-2">
                        <textarea
                          aria-label={nb.learnerCommentHeading}
                          aria-describedby={`note-comment-count-${card.id}`}
                          rows={2}
                          maxLength={4000}
                          value={editingComment}
                          onChange={(e) => setEditingComment(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                        />
                        <p id={`note-comment-count-${card.id}`} className="mt-1 text-right text-xs text-[var(--ink-muted)]">{editingComment.length} / 4000</p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleUpdateCardComment(card)}
                            className="px-3 py-1.5 text-xs font-semibold bg-[var(--accent-navy)] text-white"
                          >
                            {nb.saveComment}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCardId(null)}
                            className="px-3 py-1.5 text-xs border border-[var(--border-hairline)] text-[var(--ink-secondary)]"
                          >
                            {nb.cancel}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[var(--ink-secondary)]">
                        {card.learnerComment || nb.noComment}
                      </p>
                    )}
                  </div>

                  {card.officialSourceUrl && isSafeHttpUrl(card.officialSourceUrl) && (
                    <a
                      href={card.officialSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--link-color)] hover:underline"
                    >
                      <span>{nb.verifySource}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Private Notes & Bookmarks */}
      <section className="py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          suppressHydrationWarning
          onSubmit={handleCreateNote}
          className="lg:col-span-4 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <h2 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
            {nb.addNoteHeading}
          </h2>

          <div>
            <label htmlFor="note-title" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              {nb.titleLabel}
            </label>
            <input
              id="note-title"
              type="text"
              aria-required="true"
              aria-invalid={missingFields && !title.trim() || undefined}
              aria-describedby={missingFields && !title.trim() ? 'note-form-error note-title-count' : 'note-title-count'}
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={nb.titlePlaceholder}
              className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
            />
            <p id="note-title-count" className="mt-1 text-right text-xs text-[var(--ink-muted)]">{title.length} / 180</p>
          </div>

          <div>
            <label htmlFor="note-category" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              {nb.categoryLabel}
            </label>
            <select
              id="note-category"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as 'note' | 'bookmark' | 'draft' | 'checklist')
              }
              className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
            >
              <option value="note">{nb.categoryNote}</option>
              <option value="bookmark">{nb.categoryBookmark}</option>
              <option value="draft">{nb.categoryDraft}</option>
              <option value="checklist">{nb.categoryChecklist}</option>
            </select>
          </div>

          <div>
            <label htmlFor="note-content" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              {nb.detailsLabel}
            </label>
            <textarea
              id="note-content"
              aria-required="true"
              aria-invalid={missingFields && !content.trim() || undefined}
              aria-describedby={missingFields && !content.trim() ? 'note-form-error note-content-count' : 'note-content-count'}
              rows={5}
              maxLength={8000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={nb.detailsPlaceholder}
              className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
            />
            <p id="note-content-count" className="mt-1 text-right text-xs text-[var(--ink-muted)]">{content.length} / 8000</p>
          </div>

          {formError && <p id="note-form-error" role="alert" className="text-xs text-[var(--accent-burgundy-ink)]">{formError}</p>}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? nb.saving : nb.saveNote}</span>
          </button>
        </form>

        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-2xl font-semibold text-[var(--ink-primary)]">
              {nb.savedHeading.replace('{count}', String(filteredNotes.length))}
            </h2>

            <div className="flex flex-wrap gap-1 p-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              {(['all', 'note', 'bookmark', 'draft', 'checklist'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={categoryFilter === cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium capitalize ${
                    categoryFilter === cat
                      ? 'bg-[var(--accent-navy)] text-white'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {
                    {
                      all: nb.filterAll,
                      note: nb.filterNote,
                      bookmark: nb.filterBookmark,
                      draft: nb.filterDraft,
                      checklist: nb.filterChecklist,
                    }[cat]
                  }
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-40 border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse" />
          ) : filteredNotes.length === 0 ? (
            <div className="p-8 border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-center text-sm text-[var(--ink-muted)]">
              {nb.noEntries}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredNotes.map((note) => (
                <article
                  key={note.id}
                  className="p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                >
                  <div className="flex items-start justify-between gap-3 pb-2 border-b border-[var(--border-hairline)]">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-[var(--accent-burgundy-ink)]">
                        {
                          {
                            note: nb.filterNote,
                            bookmark: nb.filterBookmark,
                            draft: nb.filterDraft,
                            checklist: nb.filterChecklist,
                          }[note.category]
                        }
                      </p>
                      <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                        {note.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      aria-label={nb.deleteNoteAria.replace('{title}', note.title)}
                      onClick={() => void handleDeleteNote(note.id)}
                      className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--accent-burgundy-ink)]"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <pre className="mt-3 whitespace-pre-wrap font-sans text-sm text-[var(--ink-secondary)] leading-relaxed">
                    {note.content}
                  </pre>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

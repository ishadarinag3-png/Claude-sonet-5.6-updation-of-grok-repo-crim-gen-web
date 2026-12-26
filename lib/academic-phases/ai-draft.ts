import type { AcademicPhaseLessonLink, AcademicStudyPhase } from './types';

/** Shared frame for companions drafted by an AI agent and not yet reviewed by a lawyer. */
export function buildAiDraftPhase(draft: {
  clpavPhase: number;
  slug: string;
  titleEn: string;
  titlePa: string;
  lessonLinks: AcademicPhaseLessonLink[];
  sourceGaps: string[];
  sections: [title: string, content: string][];
}): AcademicStudyPhase {
  const academicPhase = `AC${draft.clpavPhase}`;
  const sections = draft.sections.map(([title, content], i) => ({
    code: `S${String(i + 1).padStart(2, '0')}`,
    title,
    content,
  }));
  const title = `${academicPhase} (CLPAV4 Phase ${draft.clpavPhase}): ${draft.titleEn}`;
  return {
    academicPhase,
    clpavPhase: draft.clpavPhase,
    proposedChapterId: `CLPAV4-${academicPhase}-PH${draft.clpavPhase}-${draft.slug}`,
    titleEn: title,
    titlePa: `${academicPhase}: ${draft.titlePa}`,
    statusBadge: 'Draft — Legal Verification Pending',
    verificationBanner:
      'AI-written draft, not reviewed by a lawyer. Statute sections were checked against official BNS, BNSS and BSA Gazette texts; old IPC/CrPC/IEA numbers were not. No case law is cited. Practice files are fictional.',
    sourceModel: 'OpenHands AI agent',
    sourceWordCount: sections.reduce((sum, s) => sum + s.content.split(/\s+/).filter(Boolean).length, 0),
    stageCodes: sections.map((s) => `${s.code} — ${s.title}`),
    sourceGaps: draft.sourceGaps,
    documentTitleLines: [title],
    lessonLinks: draft.lessonLinks,
    sections,
  };
}

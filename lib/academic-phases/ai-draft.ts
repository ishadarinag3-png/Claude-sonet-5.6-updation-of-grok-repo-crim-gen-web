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
    // Panel heading already prefixes the phase id; keep titleEn bare so
    // it is not duplicated there or in the generated index.
    titleEn: draft.titleEn,
    titlePa: draft.titlePa,
    statusBadge: 'Draft — Legal Verification Pending',
    // Honest provenance (audit P1, 2026-12-27): the drafting agent's
    // Gazette check is reported in the closing section but has not
    // been independently verified in this repository, so the banner
    // must not present it as established fact.
    verificationBanner:
      'AI-written draft, not reviewed by a lawyer. The drafting agent reported checking statute sections against official BNS, BNSS and BSA Gazette texts; that check has not been independently verified, and old IPC/CrPC/IEA numbers were not checked. No case law is cited. Practice files are fictional. Sections are English except one Punjabi summary section; there is no Hindi edition, and English fallback is labelled in Punjabi/Hindi modes.',
    sourceModel: 'OpenHands AI agent',
    sourceWordCount: sections.reduce((sum, s) => sum + s.content.split(/\s+/).filter(Boolean).length, 0),
    stageCodes: sections.map((s) => `${s.code} — ${s.title}`),
    sourceGaps: draft.sourceGaps,
    documentTitleLines: [title],
    lessonLinks: draft.lessonLinks,
    sections,
  };
}

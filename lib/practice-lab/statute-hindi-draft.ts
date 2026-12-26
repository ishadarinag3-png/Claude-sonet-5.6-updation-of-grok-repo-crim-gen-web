import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
  HINDI_PARTIAL_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';
import type { SpecialStatuteLesson } from './special-statute-lessons';

/**
 * Hindi draft staging for special-statute lessons (QP-STATUTE units).
 *
 * `titleHi` / `bodyHi` are optional while Hindi is staged statute by
 * statute (17/18 at batch-2 staging; arms extraction pending). Present Hindi is a Gemini Neon High draft
 * only: NOT legal or language verified, NOT filing-ready, batch frozen
 * pending human audit, and must always render with HINDI_DRAFT_LABEL.
 * Missing/blank Hindi must never be presented as Hindi — the client
 * shows HINDI_FALLBACK_LABEL and the existing English/Punjabi lesson
 * remains the fallback. Staging Hindi changes no reviewTasks status.
 */
export interface StatuteHindiDraftMeta {
  /** Source education-gemini unit, e.g. 'QP-STATUTE-ndps-HI-01'. */
  sourceUnitId: string;
  status: 'draft_unverified';
  verified: false;
  filingReady: false;
  review: 'legal_and_language_review_pending';
}

export interface StatuteHindiDisplay {
  titleHi: string | null;
  bodyHi: string | null;
  /** True only when both title and body Hindi are present. */
  hasHindi: boolean;
  /** True when Hindi was expected but any part is missing. */
  isFallback: boolean;
  label: string;
  sourceUnitId: string | null;
}

function present(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function resolveStatuteHindi(
  lesson: Pick<SpecialStatuteLesson, 'titleHi' | 'bodyHi' | 'hindiDraft'>,
): StatuteHindiDisplay {
  const titleHi = present(lesson.titleHi) ? lesson.titleHi : null;
  const bodyHi = present(lesson.bodyHi) ? lesson.bodyHi : null;
  const hasHindi = titleHi !== null && bodyHi !== null;
  return {
    titleHi,
    bodyHi,
    hasHindi,
    isFallback: !hasHindi,
    label: hasHindi
      ? HINDI_DRAFT_LABEL
      : titleHi !== null || bodyHi !== null
        ? HINDI_PARTIAL_FALLBACK_LABEL
        : HINDI_FALLBACK_LABEL,
    sourceUnitId: lesson.hindiDraft?.sourceUnitId ?? null,
  };
}

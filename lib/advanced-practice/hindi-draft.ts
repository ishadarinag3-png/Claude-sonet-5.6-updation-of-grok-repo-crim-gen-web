import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
  HINDI_PARTIAL_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';
import type { Chapter } from './catalogue';

/**
 * Hindi draft schema for Advanced Practice chapters (Phases 20-30, QP-ADV units).
 *
 * `titleHi` / `bodyHi` are optional while Hindi is staged chapter by
 * chapter (0/110 at schema). Present Hindi is a Gemini Neon High draft
 * only: NOT legal or language verified, NOT filing-ready, and must
 * always render with HINDI_DRAFT_LABEL. Missing/blank Hindi must never
 * be presented as Hindi — the reader shows HINDI_FALLBACK_LABEL and the
 * existing English title/body remains the fallback. Staging Hindi
 * changes no editorial status.
 */
export interface AdvancedHindiDraftMeta {
  /** Source education-gemini unit, e.g. 'QP-ADV-ADV20.01-HI-01'. */
  sourceUnitId: string;
  status: 'draft_unverified';
  verified: false;
  filingReady: false;
  review: 'legal_and_language_review_pending';
}

export interface AdvancedHindiDisplay {
  title: string;
  body: string | null;
  titleLanguage: 'hi' | 'en';
  bodyLanguage: 'hi' | 'en';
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

export function resolveAdvancedHindi(
  chapter: Pick<Chapter, 'title' | 'contentEn' | 'titleHi' | 'bodyHi' | 'hindiDraft'>,
): AdvancedHindiDisplay {
  const titleHi = present(chapter.titleHi) ? chapter.titleHi : null;
  const bodyHi = present(chapter.bodyHi) ? chapter.bodyHi : null;
  const hasHindi = titleHi !== null && bodyHi !== null;
  return {
    title: titleHi ?? chapter.title,
    body: bodyHi ?? (present(chapter.contentEn) ? chapter.contentEn : null),
    titleLanguage: titleHi !== null ? 'hi' : 'en',
    bodyLanguage: bodyHi !== null ? 'hi' : 'en',
    hasHindi,
    isFallback: !hasHindi,
    label: hasHindi
      ? HINDI_DRAFT_LABEL
      : titleHi !== null || bodyHi !== null
        ? HINDI_PARTIAL_FALLBACK_LABEL
        : HINDI_FALLBACK_LABEL,
    sourceUnitId: chapter.hindiDraft?.sourceUnitId ?? null,
  };
}

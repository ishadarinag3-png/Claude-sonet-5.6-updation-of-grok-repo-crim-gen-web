import type { AcademicPhaseSection } from './types';

/**
 * Hindi rendering prerequisite for academic education sections.
 *
 * Hindi fields are optional while translation is commissioned section by
 * section. A missing or blank Hindi field must never be presented as Hindi:
 * the panel falls back to the existing English title/body and labels that
 * fallback honestly. Even when Hindi text is present it remains a draft
 * until legal and language review is recorded elsewhere.
 */
export const HINDI_DRAFT_LABEL =
  'Hindi draft — legal and language review pending';
export const HINDI_FALLBACK_LABEL =
  'Hindi draft not yet available — showing English fallback (draft; legal and language review pending)';
export const HINDI_PARTIAL_FALLBACK_LABEL =
  'Hindi draft incomplete — showing English fallback for the missing part (draft; legal and language review pending)';

export interface HindiAcademicSectionDisplay {
  title: string;
  content: string;
  titleLanguage: 'hi' | 'en';
  contentLanguage: 'hi' | 'en';
  usesHindiTitle: boolean;
  usesHindiContent: boolean;
  /** True when either the title or the body had to fall back to English. */
  isFallback: boolean;
  label: string;
}

function present(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function resolveHindiAcademicSection(
  section: AcademicPhaseSection,
): HindiAcademicSectionDisplay {
  const titleHi = present(section.titleHi) ? section.titleHi : undefined;
  const contentHi = present(section.contentHi) ? section.contentHi : undefined;
  const usesHindiTitle = titleHi !== undefined;
  const usesHindiContent = contentHi !== undefined;
  const isFallback = !usesHindiTitle || !usesHindiContent;

  return {
    title: titleHi ?? section.title,
    content: contentHi !== undefined
      ? contentHi
      : present(section.contentEn)
        ? section.contentEn
        : section.content,
    titleLanguage: usesHindiTitle ? 'hi' : 'en',
    contentLanguage: usesHindiContent ? 'hi' : 'en',
    usesHindiTitle,
    usesHindiContent,
    isFallback,
    label:
      usesHindiTitle && usesHindiContent
        ? HINDI_DRAFT_LABEL
        : usesHindiTitle || usesHindiContent
          ? HINDI_PARTIAL_FALLBACK_LABEL
          : HINDI_FALLBACK_LABEL,
  };
}

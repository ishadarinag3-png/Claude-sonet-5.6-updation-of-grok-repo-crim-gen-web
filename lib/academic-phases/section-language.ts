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

const MAX_SECTION_FIELD_LENGTH = 200_000;
const DEVANAGARI = /[\u0900-\u097F]/;

function present(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_SECTION_FIELD_LENGTH &&
    value.trim().length > 0
  );
}

/** Hindi is claimed only for bounded text actually containing Devanagari. */
function hindi(value: unknown): string | undefined {
  return present(value) && DEVANAGARI.test(value) ? value : undefined;
}

function snapshot(section: AcademicPhaseSection, key: keyof AcademicPhaseSection): unknown {
  try {
    return section?.[key];
  } catch {
    return undefined;
  }
}

export function resolveHindiAcademicSection(
  section: AcademicPhaseSection,
): HindiAcademicSectionDisplay {
  // Snapshot every field exactly once: flipping/throwing getters must not
  // change the language decision or break rendering.
  const titleHi = hindi(snapshot(section, 'titleHi'));
  const contentHi = hindi(snapshot(section, 'contentHi'));
  const titleEn = snapshot(section, 'title');
  const contentEn = snapshot(section, 'contentEn');
  const content = snapshot(section, 'content');
  const usesHindiTitle = titleHi !== undefined;
  const usesHindiContent = contentHi !== undefined;
  const isFallback = !usesHindiTitle || !usesHindiContent;

  return {
    title: titleHi ?? (present(titleEn) ? titleEn : ''),
    content: contentHi !== undefined
      ? contentHi
      : present(contentEn)
        ? contentEn
        : present(content)
          ? content
          : '',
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

import type { LanguageMode } from '@/lib/legal-data';
import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';

/**
 * Hindi draft staging for subject panels (Phase 18/19 QP-PNL units).
 *
 * `titleHi` / `summaryHi` are optional while Hindi is staged stage by
 * stage. Present Hindi is a Gemini Neon High draft only: it is NOT legal
 * or language verified, NOT filing-ready, and must always render with
 * HINDI_DRAFT_LABEL. A missing/blank Hindi field must never be presented
 * as Hindi — the panel falls back to English and labels that fallback
 * honestly (HINDI_FALLBACK_LABEL). English/Punjabi rendering is unchanged;
 * `bilingual` keeps English primary with Punjabi rendered separately.
 */
export interface PanelHindiDraftMeta {
  /** Source education-gemini unit, e.g. 'QP-PNL-PH18-STG01-HI-01'. */
  sourceUnitId: string;
  status: 'draft_unverified';
  verified: false;
  filingReady: false;
  review: 'legal_and_language_review_pending';
}

export interface PanelHindiFieldDisplay {
  text: string;
  lang: 'en' | 'pa' | 'hi';
  /** True only when Hindi was requested but English had to be shown. */
  isFallback: boolean;
  /** Honest draft/fallback label for Hindi mode; null otherwise. */
  label: string | null;
}

function present(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function resolvePanelHindiField(
  language: LanguageMode,
  field: { en: string; pa: string; hi?: string },
): PanelHindiFieldDisplay {
  if (language === 'pa') {
    return { text: field.pa, lang: 'pa', isFallback: false, label: null };
  }
  if (language === 'hi') {
    if (present(field.hi)) {
      return { text: field.hi, lang: 'hi', isFallback: false, label: HINDI_DRAFT_LABEL };
    }
    return { text: field.en, lang: 'en', isFallback: true, label: HINDI_FALLBACK_LABEL };
  }
  // 'en' and 'bilingual' (Punjabi secondary is rendered separately).
  return { text: field.en, lang: 'en', isFallback: false, label: null };
}

/**
 * Special Statutes workspace lesson bodies (register entry S-04).
 *
 * Educational draft content in English + Punjabi (Gurmukhi) for all 18 special-statute
 * workspaces, plus staged Hindi (Devanagari) draft bodies for 18/18 (
 * QP-STATUTE units, draft_unverified, verified 0).
 * workspaces, organised by the ten independent P06.17 commissioning fields.
 *
 * Governance:
 * - Every lesson is editorialStage 'draft' and labelled 'Draft — Legal Verification Pending'.
 * - Adding lesson text does NOT change any reviewTasks status; all substantive fields stay pending.
 * - No case citations are included; authorities remain pending retrieval of official judgment PDFs.
 * - Items marked 'VERIFICATION PENDING' or 'PENDING LOCAL VERIFICATION' were not confirmed
 *   against a current official text or on-site local practice.
 *
 * Types + status label only (perf4): lesson bodies live one file per
 * statute under special-statute-lessons-data/ and load on demand via
 * special-statute-lesson-loader, so importing this module never pulls
 * the 18-lesson corpus into a route's First Load JS.
 */

import type { SpecialStatuteReviewFieldKey } from './special-statutes';
import type { StatuteHindiDraftMeta } from './statute-hindi-draft';

export interface SpecialStatuteBilingualText {
  en: string;
  pa: string;
}

export interface SpecialStatuteLessonSection extends SpecialStatuteBilingualText {
  field: SpecialStatuteReviewFieldKey;
}

export interface SpecialStatuteLessonSupplement extends SpecialStatuteBilingualText {
  id: string;
  titleEn: string;
  titlePa: string;
}

export interface SpecialStatuteLesson {
  slug: string;
  editorialStage: 'draft';
  statusLabel: 'Draft — Legal Verification Pending';
  statusLabelPa: string;
  sections: SpecialStatuteLessonSection[];
  defenceCheckpoints: SpecialStatuteBilingualText[];
  prosecutionCheckpoints: SpecialStatuteBilingualText[];
  /** Optional extra draft study sections (not part of the ten commissioning fields). */
  supplements?: SpecialStatuteLessonSupplement[];
  /** Hindi draft title (QP-STATUTE); absent = labelled English fallback. */
  titleHi?: string;
  /** Hindi draft body (QP-STATUTE); draft_unverified, filingReady false. */
  bodyHi?: string;
  hindiDraft?: StatuteHindiDraftMeta;
}

export const SPECIAL_STATUTE_LESSON_STATUS_PA = 'ਖਰੜਾ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ';

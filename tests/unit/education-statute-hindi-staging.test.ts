import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { SPECIAL_STATUTE_LESSONS } from '@/lib/practice-lab/special-statute-lessons';
import { resolveStatuteHindi } from '@/lib/practice-lab/statute-hindi-draft';
import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
  HINDI_PARTIAL_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';

const STAGED = ['ndps', 'corruption', 'pocso', 'sc-st-atrocities', 'ni-act', 'it-act', 'juvenile-justice', 'domestic-violence', 'motor-vehicles', 'pmla', 'uapa', 'electricity', 'essential-commodities', 'drugs-cosmetics', 'punjab-excise', 'prison-law', 'temporary-release', 'arms'];

describe('statute Hindi draft staging (QP-STATUTE)', () => {
  it('stages 18/18 Hindi title/body drafts, unverified, filingReady false', () => {
    for (const slug of STAGED) {
      const lesson = SPECIAL_STATUTE_LESSONS[slug];
      assert.ok(lesson, slug);
      assert.ok(lesson.titleHi && /[\u0900-\u097F]/.test(lesson.titleHi), slug);
      assert.ok(lesson.bodyHi && lesson.bodyHi.length > 4000, slug);
      assert.match(lesson.bodyHi!, /[\u0900-\u097F]/);
      assert.match(lesson.bodyHi!, /legal and language review pending/);
      assert.match(lesson.bodyHi!, /filingReady: false/);
      assert.deepEqual(lesson.hindiDraft, {
        sourceUnitId: `QP-STATUTE-${slug}-HI-01`,
        status: 'draft_unverified',
        verified: false,
        filingReady: false,
        review: 'legal_and_language_review_pending',
      });
      assert.equal(lesson.editorialStage, 'draft');
      const display = resolveStatuteHindi(lesson);
      assert.equal(display.hasHindi, true);
      assert.equal(display.isFallback, false);
      assert.equal(display.label, HINDI_DRAFT_LABEL);
      assert.equal(display.sourceUnitId, `QP-STATUTE-${slug}-HI-01`);
    }
  });

  it('stages all 18 statutes, none left on Hindi fallback', () => {
    const staged = Object.values(SPECIAL_STATUTE_LESSONS).filter((l) => l.hindiDraft);
    assert.equal(staged.length, 18);
    for (const lesson of Object.values(SPECIAL_STATUTE_LESSONS)) {
      if (STAGED.includes(lesson.slug)) continue;
      assert.equal(lesson.titleHi, undefined, lesson.slug);
      assert.equal(lesson.bodyHi, undefined, lesson.slug);
      const display = resolveStatuteHindi(lesson);
      assert.equal(display.hasHindi, false);
      assert.equal(display.isFallback, true);
      assert.equal(display.label, HINDI_FALLBACK_LABEL);
      assert.equal(display.sourceUnitId, null);
    }
  });

  it('partial Hindi falls back honestly, blank counts as missing', () => {
    const partial = resolveStatuteHindi({ titleHi: 'शीर्षक', bodyHi: '  ' });
    assert.equal(partial.hasHindi, false);
    assert.equal(partial.label, HINDI_PARTIAL_FALLBACK_LABEL);
    assert.equal(partial.bodyHi, null);
  });

  it('renders Hindi draft block with label and fallback in client', () => {
    // perf4: Hindi block markup moved verbatim into the lazy lesson panel.
    const src = readFileSync('components/practice-lab/SpecialStatuteLessonPanel.tsx', 'utf8');
    assert.match(src, /resolveStatuteHindi\(selectedLesson\)/);
    assert.match(src, /hindi\.label/);
    assert.match(src, /hindi\.sourceUnitId/);
    assert.match(src, /Hindi draft not yet staged/);
    assert.match(src, /lang="hi"/);
  });
});

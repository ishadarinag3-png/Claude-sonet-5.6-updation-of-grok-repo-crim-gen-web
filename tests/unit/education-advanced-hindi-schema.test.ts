import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { PHASES, CHAPTERS } from '@/lib/advanced-practice/catalogue';
import { resolveAdvancedHindi } from '@/lib/advanced-practice/hindi-draft';
import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
  HINDI_PARTIAL_FALLBACK_LABEL,
} from '@/lib/academic-phases/section-language';

describe('advanced Hindi schema (Phases 20-30, QP-ADV)', () => {
  it('110 chapters phases 20-30, Hindi content 0/110, draft locks intact', () => {
    assert.equal(PHASES.length, 11);
    assert.deepEqual(PHASES.map((p) => p.number), [20,21,22,23,24,25,26,27,28,29,30]);
    assert.equal(CHAPTERS.length, 110);
    for (const ch of CHAPTERS) {
      assert.equal(ch.titleHi, undefined, ch.id);
      assert.equal(ch.bodyHi, undefined, ch.id);
      assert.equal(ch.hindiDraft, undefined, ch.id);
      assert.equal(ch.status, 'draft', ch.id);
      const d = resolveAdvancedHindi(ch);
      assert.equal(d.hasHindi, false, ch.id);
      assert.equal(d.isFallback, true, ch.id);
      assert.equal(d.label, HINDI_FALLBACK_LABEL, ch.id);
      assert.equal(d.title, ch.title, ch.id);
      assert.equal(d.titleLanguage, 'en', ch.id);
      assert.equal(d.bodyLanguage, 'en', ch.id);
      assert.equal(d.sourceUnitId, null, ch.id);
    }
  });

  it('present Hindi resolves as draft with source unit; partial/blank falls back per part', () => {
    const base = CHAPTERS[0];
    const full = resolveAdvancedHindi({
      ...base,
      titleHi: 'शीर्षक',
      bodyHi: 'पाठ',
      hindiDraft: {
        sourceUnitId: `QP-ADV-${base.id}-HI-01`,
        status: 'draft_unverified',
        verified: false,
        filingReady: false,
        review: 'legal_and_language_review_pending',
      },
    });
    assert.equal(full.hasHindi, true);
    assert.equal(full.isFallback, false);
    assert.equal(full.label, HINDI_DRAFT_LABEL);
    assert.equal(full.titleLanguage, 'hi');
    assert.equal(full.bodyLanguage, 'hi');
    assert.equal(full.sourceUnitId, `QP-ADV-${base.id}-HI-01`);

    const partial = resolveAdvancedHindi({ ...base, titleHi: 'शीर्षक', bodyHi: '  ' });
    assert.equal(partial.hasHindi, false);
    assert.equal(partial.label, HINDI_PARTIAL_FALLBACK_LABEL);
    assert.equal(partial.titleLanguage, 'hi');
    assert.equal(partial.body, base.contentEn ?? null);
    assert.equal(partial.bodyLanguage, 'en');
  });

  it('ChapterReader wires Hindi mode with honest label, EN/PA modes unchanged', () => {
    const src = readFileSync('components/advanced-practice/ChapterReader.tsx', 'utf8');
    assert.match(src, /resolveAdvancedHindi/);
    assert.match(src, /<option value="hi" lang="hi">हिन्दी<\/option>/);
    assert.match(src, /Verified Hindi: 0/);
    assert.match(src, /font-devanagari/);
    assert.match(src, /<option value="parallel">English \+ ਪੰਜਾਬੀ<\/option>/);
    assert.match(src, /<option value="en">English<\/option>/);
    assert.match(src, /<option value="pa" lang="pa">ਪੰਜਾਬੀ<\/option>/);
  });
});

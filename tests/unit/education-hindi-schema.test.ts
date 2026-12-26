import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AcademicPhaseSection } from '../../lib/academic-phases/types';
import {
  HINDI_DRAFT_LABEL,
  HINDI_FALLBACK_LABEL,
  HINDI_PARTIAL_FALLBACK_LABEL,
  resolveHindiAcademicSection,
} from '../../lib/academic-phases/section-language';

const base: AcademicPhaseSection = {
  code: 'S01',
  title: 'English title',
  content: 'Legacy English body',
  titlePa: 'ਪੰਜਾਬੀ ਸਿਰਲੇਖ',
  contentEn: 'English body',
  contentPa: 'ਪੰਜਾਬੀ ਪਾਠ',
};

describe('education Hindi schema prerequisite', () => {
  it('keeps titleHi/contentHi optional and accepts them when present', () => {
    const withoutHindi: AcademicPhaseSection = { ...base };
    const withHindi: AcademicPhaseSection = {
      ...base,
      titleHi: 'हिंदी शीर्षक',
      contentHi: 'हिंदी पाठ',
    };
    assert.equal(withoutHindi.titleHi, undefined);
    assert.equal(withoutHindi.contentHi, undefined);
    assert.equal(withHindi.titleHi, 'हिंदी शीर्षक');
    assert.equal(withHindi.contentHi, 'हिंदी पाठ');
  });

  it('renders present Hindi as a labelled draft, not as verified text', () => {
    const display = resolveHindiAcademicSection({
      ...base,
      titleHi: 'हिंदी शीर्षक',
      contentHi: 'हिंदी पाठ',
    });
    assert.deepEqual(
      {
        title: display.title,
        content: display.content,
        titleLanguage: display.titleLanguage,
        contentLanguage: display.contentLanguage,
        isFallback: display.isFallback,
        label: display.label,
      },
      {
        title: 'हिंदी शीर्षक',
        content: 'हिंदी पाठ',
        titleLanguage: 'hi',
        contentLanguage: 'hi',
        isFallback: false,
        label: HINDI_DRAFT_LABEL,
      },
    );
    assert.match(display.label, /draft/i);
    assert.match(display.label, /review pending/i);
  });

  it('falls back honestly to English when Hindi is absent', () => {
    const display = resolveHindiAcademicSection(base);
    assert.equal(display.title, 'English title');
    assert.equal(display.content, 'English body');
    assert.equal(display.titleLanguage, 'en');
    assert.equal(display.contentLanguage, 'en');
    assert.equal(display.isFallback, true);
    assert.equal(display.label, HINDI_FALLBACK_LABEL);
    assert.match(display.label, /not yet available/i);
    assert.match(display.label, /English fallback/i);
  });

  it('treats blank Hindi as absent and labels partial Hindi as incomplete', () => {
    const blank = resolveHindiAcademicSection({
      ...base,
      titleHi: '   ',
      contentHi: '\n\t',
    });
    assert.equal(blank.titleLanguage, 'en');
    assert.equal(blank.contentLanguage, 'en');
    assert.equal(blank.label, HINDI_FALLBACK_LABEL);

    const partial = resolveHindiAcademicSection({
      ...base,
      titleHi: 'हिंदी शीर्षक',
    });
    assert.equal(partial.title, 'हिंदी शीर्षक');
    assert.equal(partial.titleLanguage, 'hi');
    assert.equal(partial.content, 'English body');
    assert.equal(partial.contentLanguage, 'en');
    assert.equal(partial.isFallback, true);
    assert.equal(partial.label, HINDI_PARTIAL_FALLBACK_LABEL);
  });

  it('uses legacy content only when no English body field exists', () => {
    const display = resolveHindiAcademicSection({
      code: 'S02',
      title: 'Legacy title',
      content: 'Legacy body',
    });
    assert.equal(display.content, 'Legacy body');
    assert.equal(display.contentLanguage, 'en');
  });

  it('wires the companion panel to global Hindi language without removing EN/PA rendering', () => {
    const panel = readFileSync(
      join(process.cwd(), 'components/AcademicPhasesCompanionPanel.tsx'),
      'utf8',
    );
    assert.match(panel, /useAcademy\(\)/);
    assert.match(panel, /language === 'hi'/);
    assert.match(panel, /resolveHindiAcademicSection\(sec\)/);
    assert.match(panel, /lang=\{hindi\.titleLanguage\}/);
    assert.match(panel, /lang=\{hindi\.contentLanguage\}/);
    assert.match(panel, /font-devanagari/);
    assert.match(panel, /\{hindi\.label\}/);
    // Existing non-Hindi preservation: English title, Gurmukhi title/body.
    assert.match(panel, /lang="pa" className="block font-gurmukhi/);
    assert.match(panel, /<p lang="en">\{sec\.contentEn\}<\/p>/);
    assert.match(panel, /<p lang="pa" className="font-gurmukhi mt-4">\{sec\.contentPa\}<\/p>/);
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

const NEW_KEYS = [
  'filterCaseLifecyclePhases',
  'compiledDraftPreview',
  'aiChamberTools',
  'studyPathways',
] as const;

describe('Residual home aria i18n (monkey/residual-aria2 2026-12-25)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

  test('EN homeAria copy is byte-identical to the previous hardcoded aria-labels', () => {
    const en = getUiStrings('en');
    assert.equal(en.homeAria.filterCaseLifecyclePhases, 'Filter case lifecycle phases');
    assert.equal(en.homeAria.compiledDraftPreview, 'Compiled draft preview');
    assert.equal(en.homeAria.aiChamberTools, 'AI Chamber Tools');
    assert.equal(en.homeAria.studyPathways, 'Study pathways');
  });

  test('new homeAria keys exist in PA/HI, localised, no English fallback', () => {
    const en = getUiStrings('en').homeAria;
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = getUiStrings(locale).homeAria;
      assert.deepEqual(
        Object.keys(localised).sort(),
        Object.keys(en).sort(),
        `${locale} homeAria key set`,
      );
      for (const key of NEW_KEYS) {
        const value = localised[key];
        assert.ok(value.trim().length > 0, `${locale}.homeAria.${key} empty`);
        assert.match(value, script, `${locale}.homeAria.${key} lacks target script: ${value}`);
        assert.notEqual(value, en[key], `${locale}.homeAria.${key} is English fallback`);
      }
    }
    // PA and HI drafts differ from each other too.
    for (const key of NEW_KEYS) {
      assert.notEqual(getUiStrings('pa').homeAria[key], getUiStrings('hi').homeAria[key]);
    }
  });

  test('readingToolbar selector aria labels already have PA/HI values', () => {
    // Verified residual check: displayModeSelectorAria / readingLanguageSelectorAria
    // were already localised by monkey/reading-toolbar-i18n; assert they stay so.
    assert.equal(getUiStrings('en').readingToolbar.displayModeSelectorAria, 'Display mode selector');
    assert.equal(getUiStrings('en').readingToolbar.readingLanguageSelectorAria, 'Reading language selector');
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      for (const key of ['displayModeSelectorAria', 'readingLanguageSelectorAria'] as const) {
        const value = getUiStrings(locale).readingToolbar[key];
        assert.match(value, script, `${locale}.readingToolbar.${key} lacks target script: ${value}`);
        assert.notEqual(value, getUiStrings('en').readingToolbar[key]);
      }
    }
    // Breadcrumb aria was already localised by monkey/shared-chrome-i18n.
    assert.equal(getUiStrings('en').sharedChrome.breadcrumbs.breadcrumbAria, 'Breadcrumb');
    assert.match(getUiStrings('pa').sharedChrome.breadcrumbs.breadcrumbAria, GURMUKHI);
    assert.match(getUiStrings('hi').sharedChrome.breadcrumbs.breadcrumbAria, DEVANAGARI);
  });

  test('bilingual mode falls back to EN strings (existing getUiStrings behaviour)', () => {
    assert.equal(getUiStrings('bilingual'), getUiStrings('en'));
  });

  test('touched components keep no hardcoded residual aria-labels', () => {
    const residual: Record<string, string[]> = {
      'components/CriminalRoadmapSection.tsx': ['aria-label="Filter case lifecycle phases"'],
      'components/DraftingLabSection.tsx': ['aria-label="Compiled draft preview"'],
      'components/AiChamberSection.tsx': ['aria-label="AI Chamber Tools"'],
      'components/HomeWorkbenchClient.tsx': ['aria-label="Study pathways"'],
    };
    const wiring: Record<string, RegExp> = {
      'components/CriminalRoadmapSection.tsx': /strings\.homeAria\.filterCaseLifecyclePhases/,
      'components/DraftingLabSection.tsx': /strings\.homeAria\.compiledDraftPreview/,
      'components/AiChamberSection.tsx': /strings\.homeAria\.aiChamberTools/,
      'components/HomeWorkbenchClient.tsx': /strings\.homeAria\.studyPathways/,
    };
    for (const [file, strings] of Object.entries(residual)) {
      const text = source(file);
      for (const s of strings) assert.ok(!text.includes(s), `${file} still hardcodes: ${s}`);
      assert.match(text, /getUiStrings\(language\)/, `${file} does not resolve strings by language`);
      assert.match(text, /useAcademy\(\)/, `${file} does not read language from AcademyProvider`);
      assert.match(text, wiring[file], `${file} does not use its homeAria string`);
    }
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

describe('Reading toolbar i18n (monkey/reading-toolbar-i18n 2026-12-25)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN readingToolbar copy is byte-identical to the previous hardcoded strings', () => {
    const en = getUiStrings('en');
    assert.equal(en.readingToolbar.displayModeSelectorAria, 'Display mode selector');
    assert.deepEqual(en.readingToolbar.themeShortLabels, {
      classical: 'Light',
      imperial: 'Dark',
      reading: 'Reading',
    });
    // Full theme labels are reused from the existing `themes` group.
    assert.deepEqual(en.themes, {
      classical: 'Classical Light',
      imperial: 'Imperial Dark',
      reading: 'Focused Reading',
    });
    assert.equal(en.readingToolbar.readingLanguageSelectorAria, 'Reading language selector');
    assert.equal(en.readingToolbar.readingLanguage, 'Reading language');
    assert.equal(
      en.readingToolbar.jurisdictionLine,
      'Jurisdiction: India · Punjab · Sangrur District Courts · Sunam Court Complex · P&H High Court',
    );
    assert.equal(
      en.readingToolbar.readingControlsLine,
      'Reading Controls · Preferences persist across reloads',
    );
    assert.equal(
      en.readingToolbar.focusedReadingActive,
      'Focused Reading Mode active — reduced ornamentals & adjustable measure',
    );
    assert.equal(en.readingToolbar.readingColumnWidthAria, 'Reading column width');
    assert.equal(en.readingToolbar.widthNarrow, 'Narrow');
    assert.equal(en.readingToolbar.widthStandard, 'Standard');
    assert.equal(en.readingToolbar.widthWide, 'Wide');
    assert.equal(en.readingToolbar.readingFontSizeAria, 'Reading font size');
  });

  test('readingToolbar keys exist in all 3 languages, PA/HI localised, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').readingToolbar));
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(flatten(getUiStrings(locale).readingToolbar));
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.readingToolbar.${key} empty`);
        assert.match(value, script, `${locale}.readingToolbar.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.readingToolbar.${key} is English fallback`);
      }
    }
  });

  test('theme accessible name (full label) contains visible short and full labels in every language', () => {
    for (const locale of ['en', 'pa', 'hi'] as const) {
      const strings = getUiStrings(locale);
      for (const id of ['classical', 'imperial', 'reading'] as const) {
        assert.ok(
          strings.themes[id].includes(strings.readingToolbar.themeShortLabels[id]),
          `${locale} ${id}: aria-label "${strings.themes[id]}" must contain visible short label "${strings.readingToolbar.themeShortLabels[id]}"`,
        );
      }
    }
  });

  test('bilingual mode falls back to EN strings (existing getUiStrings behaviour)', () => {
    assert.equal(getUiStrings('bilingual'), getUiStrings('en'));
  });

  test('ReadingToolbar and settings page keep no hardcoded residual copy', () => {
    const residual: Record<string, string[]> = {
      'components/ui/ReadingToolbar.tsx': [
        'aria-label="Display mode selector"',
        "'Classical Light'",
        "'Imperial Dark'",
        "'Focused Reading'",
        "shortLabel: 'Light'",
        "shortLabel: 'Dark'",
        "shortLabel: 'Reading'",
        'aria-label="Reading language selector"',
        '<span className="sr-only">Reading language</span>',
        'Jurisdiction: India',
        'Reading Controls · Preferences persist across reloads',
        'Focused Reading Mode active',
        'aria-label="Reading column width"',
        "label: 'Narrow'",
        "label: 'Standard'",
        "label: 'Wide'",
        'aria-label="Reading font size"',
      ],
      'components/settings/SettingsClient.tsx': [
        'aria-label="Reading column width"',
        'aria-label="Reading font size"',
      ],
    };
    for (const [file, strings] of Object.entries(residual)) {
      const text = source(file);
      for (const s of strings) assert.ok(!text.includes(s), `${file} still hardcodes: ${s}`);
      assert.match(text, /getUiStrings\(language\)/, `${file} does not resolve strings by language`);
      assert.match(text, /useAcademy\(\)/, `${file} does not read language from AcademyProvider`);
    }
    // Settings reuses the same two strings; the rest of the page is untouched here.
    assert.match(source('components/settings/SettingsClient.tsx'), /strings\.readingToolbar\.readingColumnWidthAria/);
    assert.match(source('components/settings/SettingsClient.tsx'), /strings\.readingToolbar\.readingFontSizeAria/);
    // A/A+/A++ font-size labels stay as-is.
    for (const s of ["label: 'A'", "label: 'A+'", "label: 'A++'"]) {
      assert.ok(source('components/ui/ReadingToolbar.tsx').includes(s), `missing ${s}`);
    }
  });
});

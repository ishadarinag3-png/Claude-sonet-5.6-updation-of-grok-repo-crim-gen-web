import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { getGroupedNavigation } from '@/lib/navigation-groups';
import { getLocalizedJudgmentSearchStrings } from '@/lib/judgment-search';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

describe('PA/HI chrome parity (Monkey Night Manager 28)', () => {
  test('every nav label and mobile label is localised in PA and HI', () => {
    const en = getGroupedNavigation('en').flatMap((g) => g.items);
    const pa = getGroupedNavigation('pa').flatMap((g) => g.items);
    const hi = getGroupedNavigation('hi').flatMap((g) => g.items);
    assert.equal(pa.length, en.length);
    assert.equal(hi.length, en.length);
    en.forEach((item, i) => {
      assert.match(pa[i].label, GURMUKHI, `PA label for ${item.href}`);
      assert.match(pa[i].mobileLabel, GURMUKHI, `PA mobile label for ${item.href}`);
      assert.match(hi[i].label, DEVANAGARI, `HI label for ${item.href}`);
      assert.match(hi[i].mobileLabel, DEVANAGARI, `HI mobile label for ${item.href}`);
      assert.notEqual(pa[i].label, item.label);
      assert.notEqual(hi[i].label, item.label);
    });
  });

  test('chrome, courses-filter and practice-hub strings carry PA/HI script', () => {
    const pa = getUiStrings('pa');
    const hi = getUiStrings('hi');
    for (const section of ['navMobile', 'chrome', 'courses', 'practiceHub'] as const) {
      for (const [key, value] of Object.entries(pa[section])) {
        assert.match(value, GURMUKHI, `pa.${section}.${key}`);
      }
      for (const [key, value] of Object.entries(hi[section])) {
        assert.match(value, DEVANAGARI, `hi.${section}.${key}`);
      }
    }
    // Courses track filters specifically (Sim review: HI filters were English)
    assert.match(pa.courses.trackAll, GURMUKHI);
    assert.match(hi.courses.trackAll, DEVANAGARI);
    assert.match(hi.courses.trackTrialEvidence, DEVANAGARI);
  });

  test('judgment-search filter "all" options are localised in PA and HI', () => {
    const pa = getLocalizedJudgmentSearchStrings('pa');
    const hi = getLocalizedJudgmentSearchStrings('hi');
    for (const key of ['allCourts', 'allBenches', 'allTreatmentStatuses', 'allStatutes', 'anyYear'] as const) {
      assert.match(pa[key], GURMUKHI, `pa.${key}`);
      assert.match(hi[key], DEVANAGARI, `hi.${key}`);
    }
  });
});

describe('Full chrome dictionary parity (i18n audit 2026-12-24)', () => {
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };
  // Brand name and credit line intentionally stay in English in every locale.
  const ENGLISH_BY_DESIGN = new Set(['brandTitle', 'credit']);

  test('ui-strings: identical key sets, no empty or English-fallback PA/HI values', () => {
    const en = new Map(flatten(getUiStrings('en')));
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(flatten(getUiStrings(locale)));
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        if (ENGLISH_BY_DESIGN.has(key)) continue;
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
      }
    }
  });

  test('judgment-search strings: identical key sets, PA/HI script throughout', () => {
    const en = getLocalizedJudgmentSearchStrings('en');
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = getLocalizedJudgmentSearchStrings(locale);
      assert.deepEqual(Object.keys(localised).sort(), Object.keys(en).sort(), `${locale} key set`);
      for (const [key, value] of Object.entries(localised)) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en[key as keyof typeof en], `${locale}.${key} is English fallback`);
      }
    }
  });

  test('footer chrome is localised in PA and HI', () => {
    for (const [key, value] of Object.entries(getUiStrings('pa').footer)) {
      assert.match(value, GURMUKHI, `pa.footer.${key}`);
    }
    for (const [key, value] of Object.entries(getUiStrings('hi').footer)) {
      assert.match(value, DEVANAGARI, `hi.footer.${key}`);
    }
  });
});

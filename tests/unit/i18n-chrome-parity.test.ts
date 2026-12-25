import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

describe('Grouped-search + home aria residual (2026-12-25)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

  test('groupedSearch and homeAria keys exist in all 3 languages, PA/HI localised', () => {
    const en = getUiStrings('en');
    for (const group of ['groupedSearch', 'homeAria'] as const) {
      for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
        const localised = getUiStrings(locale)[group];
        assert.deepEqual(Object.keys(localised).sort(), Object.keys(en[group]).sort(), `${locale}.${group} key set`);
        for (const [key, value] of Object.entries(localised)) {
          assert.ok(value.trim().length > 0, `${locale}.${group}.${key} empty`);
          assert.match(value, script, `${locale}.${group}.${key} lacks target script: ${value}`);
          assert.notEqual(value, en[group][key as keyof (typeof en)[typeof group]], `${locale}.${group}.${key} is English fallback`);
        }
      }
    }
    // Honesty semantics preserved in EN source strings.
    assert.match(en.groupedSearch.heading, /sample records only/);
    assert.match(en.groupedSearch.noBadgeNotice, /No official-verified badge is shown: Level A count is currently 0/);
    assert.match(en.groupedSearch.requestFailed, /not an empty result set/);
    assert.match(en.groupedSearch.emptyStatus, /search completed successfully/);
  });

  test('touched components contain no remaining hardcoded English aria/copy from the residual list', () => {
    const residual: Record<string, string[]> = {
      'components/research/GroupedSearchPrototype.tsx': [
        'Grouped judgment search (sample records)',
        'Grouped Judgment Search — sample records only',
        'No official-verified badge is shown',
        'Search sample judgments',
        'bail, quashing, citation or CNR',
        'Searching…',
        'Search failed.',
        'Search request failed',
        'No matching judgments in these sample records',
        'Sample record ·',
        'Level {r.authenticationLevel}',
      ],
      'components/home/ContinueLearningSection.tsx': ['Draft lesson completion percentage'],
      'components/home/PracticeDirectoriesSection.tsx': ['Filter practice directories by availability'],
      'components/home/StatuteTransitionSection.tsx': [
        'Filter statutory comparison table by legal category',
        'Scrollable reference table',
      ],
      'components/home/TerminologyOfDaySection.tsx': ['Filter Punjab court terminology glossary'],
    };
    for (const [file, strings] of Object.entries(residual)) {
      const text = source(file);
      for (const s of strings) assert.ok(!text.includes(s), `${file} still hardcodes: ${s}`);
      assert.match(text, /getUiStrings\(language\)/, `${file} does not use ui-strings`);
      assert.match(text, /useAcademy\(\)/, `${file} does not read language from AcademyProvider`);
    }
    // LEVEL_DEFINITIONS legal wording intentionally untouched (documented residual).
    assert.match(source('components/research/GroupedSearchPrototype.tsx'), /LEVEL_DEFINITIONS\.A/);
    assert.match(source('components/research/GroupedSearchPrototype.tsx'), /r\.levelDefinition/);
  });
});

describe('Shared guest chrome residual (monkey/shared-chrome-i18n 2026-12-25)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const groups = ['dialog', 'breadcrumbs', 'status', 'states', 'errorBoundary'] as const;

  test('sharedChrome keys exist in all 3 languages, PA/HI localised, no English fallback', () => {
    const en = getUiStrings('en').sharedChrome;
    for (const group of groups) {
      for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
        const localised = getUiStrings(locale).sharedChrome[group];
        assert.deepEqual(Object.keys(localised).sort(), Object.keys(en[group]).sort(), `${locale}.sharedChrome.${group} key set`);
        for (const [key, value] of Object.entries(localised)) {
          assert.ok(value.trim().length > 0, `${locale}.sharedChrome.${group}.${key} empty`);
          assert.match(value, script, `${locale}.sharedChrome.${group}.${key} lacks target script: ${value}`);
          assert.notEqual(value, en[group][key as keyof (typeof en)[typeof group]], `${locale}.sharedChrome.${group}.${key} is English fallback`);
        }
      }
    }
    // 13 status default labels, templates keep their placeholders in every locale.
    assert.equal(Object.keys(en.status).length, 13);
    for (const locale of ['en', 'pa', 'hi'] as const) {
      assert.match(getUiStrings(locale).sharedChrome.breadcrumbs.upToParent, /\{parent\}/);
      assert.match(getUiStrings(locale).sharedChrome.dialog.noIndexedMatch, /\{query\}/);
    }
  });

  test('EN shared-chrome copy is byte-identical to the previous hardcoded strings', () => {
    const en = getUiStrings('en');
    assert.equal(en.sharedChrome.dialog.closeDialog, 'Close dialog');
    assert.equal(en.sharedChrome.dialog.globalSearchTitle, 'Global Academy Search Foundation');
    assert.equal(
      en.sharedChrome.dialog.globalSearchDescription,
      'Search draft and sample modules, Punjab court terms (English, ਗੁਰਮੁਖੀ, हिन्दी, Roman Punjabi), BNS/BNSS/BSA sections, roadmap stages, or practical questions. Material is for study and still being reviewed — check the official source before relying on it.',
    );
    assert.equal(en.sharedChrome.dialog.searchAcademyContentAria, 'Search academy content');
    assert.equal(
      en.sharedChrome.dialog.globalSearchPlaceholder,
      'Try: Ahlmad, ਚਲਾਨ, Excise, Register XIX, 531 BNSS, Superdari, 148 BSA...',
    );
    assert.equal(
      en.sharedChrome.dialog.sampleMaterialHeading,
      'Multilingual Curriculum, Punjab Laws & Statutory Search — draft/sample material under review',
    );
    assert.match(en.sharedChrome.dialog.sampleMaterialSummary, /^Indexes 11 modules \(Modules 00–10\)/);
    assert.equal(en.sharedChrome.dialog.noIndexedMatch, 'No Indexed Records Match “{query}”');
    assert.equal(en.sharedChrome.dialog.contentPending, 'Content pending');
    assert.equal(en.sharedChrome.breadcrumbs.breadcrumbAria, 'Breadcrumb');
    assert.equal(en.sharedChrome.breadcrumbs.upToParent, 'Up to {parent}');
    assert.equal(en.sharedChrome.breadcrumbs.returnToRoadmap, 'Return to Roadmap (00–17)');
    assert.equal(en.actions.back, 'Back');
    assert.equal(en.practiceHub.quickQueries, 'Quick queries:');
    assert.deepEqual(Object.values(en.sharedChrome.status), [
      'Verified', 'Awaiting legal review', 'Superseded law', 'Educational content pending',
      'Available', 'Integration pending', 'Official source available',
      'Source temporarily unavailable', 'Proposed — Not active', 'Completed', 'Notice',
      'Error', 'Information',
    ]);
    assert.equal(en.sharedChrome.states.loadingRecords, 'Loading academy records...');
    assert.equal(en.sharedChrome.states.unableToLoadRecords, 'Unable to Load Records');
    assert.equal(en.sharedChrome.states.tryAgain, 'Try Again');
    assert.equal(en.sharedChrome.errorBoundary.applicationNotice, 'Application Notice');
    assert.equal(en.sharedChrome.errorBoundary.reloadAcademy, 'Reload Academy');
  });

  test('touched components reference ui-strings and keep no hardcoded residual copy', () => {
    const residual: Record<string, string[]> = {
      'components/ui/AccessibleDialog.tsx': [
        'aria-label="Close dialog"', 'Global Academy Search Foundation',
        'Search draft and sample modules', 'aria-label="Search academy content"',
        'Try: Ahlmad', '<span>Quick queries:</span>',
        'Multilingual Curriculum, Punjab Laws', 'Indexes 11 modules',
        'No Indexed Records Match', 'label="Content pending"',
      ],
      'components/ui/Breadcrumbs.tsx': [
        'aria-label="Breadcrumb"', '<span>Back</span>', 'Up to ${parentLabel}',
        'Return to Roadmap (00–17)',
      ],
      'components/ui/StatusIndicator.tsx': [
        "'Verified'", "'Awaiting legal review'", "'Superseded law'",
        "'Educational content pending'", "'Available'", "'Integration pending'",
        "'Official source available'", "'Source temporarily unavailable'",
        "'Proposed — Not active'", "'Completed'", "'Notice'", "'Error'", "'Information'",
      ],
      'components/ui/States.tsx': [
        "'Loading academy records...'", "'Unable to Load Records'", '<span>Try Again</span>',
      ],
      'components/AcademyProvider.tsx': ['Application Notice', 'Reload Academy'],
    };
    for (const [file, strings] of Object.entries(residual)) {
      const text = source(file);
      for (const s of strings) assert.ok(!text.includes(s), `${file} still hardcodes: ${s}`);
      assert.match(text, /getUiStrings\(/, `${file} does not use ui-strings`);
    }
    for (const file of [
      'components/ui/AccessibleDialog.tsx',
      'components/ui/Breadcrumbs.tsx',
      'components/ui/StatusIndicator.tsx',
      'components/ui/States.tsx',
    ]) {
      assert.match(source(file), /useAcademy\(\)/, `${file} does not read language from AcademyProvider`);
      assert.match(source(file), /getUiStrings\(language\)/, `${file} does not resolve strings by language`);
    }
    // Caller-supplied status label still wins over the localised default.
    assert.match(source('components/ui/StatusIndicator.tsx'), /label \|\| defaultLabels\[kind\]/);
    // Error boundary wraps the provider: it reads the stored 'clpa_lang'
    // preference (the same source the provider hydrates from), not context.
    assert.match(source('components/AcademyProvider.tsx'), /readStoredLanguage/);
    assert.match(source('components/AcademyProvider.tsx'), /localStorage\.getItem\('clpa_lang'\)/);
    assert.match(source('components/AcademyProvider.tsx'), /getUiStrings\(readStoredLanguage\(\)\)\.sharedChrome\.errorBoundary/);
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Judgments archive (/judgments) header + primary search/filter toolbar
// chrome only. Judgment records/headnotes, advanced drawer, results,
// alerts and owner surfaces stay as they were. PA/HI are Sim-review drafts.
describe('Judgments archive header/toolbar chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').judgmentsArchive, {
      breadcrumbAria: 'Breadcrumb',
      breadcrumbHome: 'Home',
      breadcrumbDailyPortal: 'Daily Judgments Entry Portal',
      breadcrumbCurrent: 'Judgments Archive',
      upToPortals: 'Up to Official Court Portals ↑',
      eyebrow: 'Daily Judgments · Educational summaries & official court links',
      heading: 'Indian Criminal Law Judgments & Multilingual Headnotes',
      intro:
        'Filter sample and draft judgment summaries by court, document type, case number, statutory section (BNS, BNSS, BSA, NDPS, NI Act), case title, neutral citation, bench, multilingual headnote, and decision date range. Every record shows its verification status; none is official-source-verified yet (Level A: 0). Always check the official court portal before relying on or citing any record.',
      hideCourtLinks: 'Hide official court links',
      showCourtLinks: 'Official court links & direct search',
      chooseCourtAria: 'Choose a court',
      searchSectionAria: 'Daily Judgments Archive Search and Filters',
      keywordAria: 'Keyword search across all judgment fields',
      keywordPlaceholder:
        'Search title, citation, case number, bench, or EN/PA/HI headnote (use "exact phrase")...',
      clearKeywordAria: 'Clear keyword search',
      filterCourtAria: 'Filter by court',
      allCourts: 'All Courts',
      filterStatuteAria: 'Filter by statutory section',
      allStatutes: 'All Statutory Sections',
      filterVerificationAria: 'Filter by verification status',
      verificationAll: 'All Records',
      verificationOwnerReviewed: 'Owner-Reviewed Only',
      verificationSample: 'Sample Previews Only',
      hideAdvanced: 'Hide Multi-Field & Date Filters',
      showAdvanced: 'Multi-Field Search & Date Range',
      resetAll: 'Reset All ({count})',
      sortBy: 'Sort by',
      sortAria: 'Sort judgments',
      sort: {
        dateDesc: 'Newest Decision First',
        publicationDesc: 'Latest Published / Updated First',
        dateAsc: 'Oldest Decision First',
        relevance: 'Best Match / Relevance',
        titleAsc: 'Case Title (A–Z)',
      },
    });
    assert.equal(
      getUiStrings('en').judgmentsArchive.resetAll.replace('{count}', '3'),
      'Reset All (3)',
    );
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').judgmentsArchive, 'judgmentsArchive'));
    assert.equal(en.size, 33);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).judgmentsArchive, 'judgmentsArchive'),
      );
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        if (en.get(key)?.includes('{count}')) {
          assert.ok(value.includes('{count}'), `${locale}.${key} lost {count}`);
        }
      }
      // Statutory/honesty anchors retained in every language.
      const intro = getUiStrings(locale).judgmentsArchive.intro;
      for (const anchor of ['BNS', 'BNSS', 'BSA', 'NDPS', 'NI Act', 'Level A: 0']) {
        assert.ok(intro.includes(anchor), `${locale} intro lost anchor ${anchor}`);
      }
    }
  });

  test('whole ui-strings key parity EN = PA = HI; bilingual falls back to EN', () => {
    const enKeys = flatten(getUiStrings('en')).map(([k]) => k).sort();
    for (const locale of ['pa', 'hi'] as const) {
      assert.deepEqual(
        flatten(getUiStrings(locale)).map(([k]) => k).sort(),
        enKeys,
        `${locale} parity`,
      );
    }
    assert.equal(getUiStrings('bilingual'), getUiStrings('en'));
  });

  test('PA/HI drafts are marked TODO(Sim review) in ui-strings', () => {
    const text = source('lib/i18n/ui-strings.ts');
    assert.match(text, /TODO\(Sim review\): PA judgments-archive/);
    assert.match(text, /TODO\(Sim review\): HI judgments-archive/);
  });

  test('portal renders header/toolbar from ui-strings, no hardcoded residuals', () => {
    const text = source('components/JudgmentsPortalClient.tsx');
    for (const hardcoded of [
      'aria-label="Breadcrumb"',
      'Daily Judgments Entry Portal',
      'Up to Official Court Portals',
      'Daily Judgments · Educational summaries',
      'Indian Criminal Law Judgments &amp; Multilingual Headnotes',
      'Filter sample and draft judgment summaries',
      "'Hide official court links'",
      "'Official court links & direct search'",
      'aria-label="Choose a court"',
      'aria-label="Daily Judgments Archive Search and Filters"',
      'aria-label="Keyword search across all judgment fields"',
      'Search title, citation, case number, bench',
      'aria-label="Clear keyword search"',
      'aria-label="Filter by court"',
      'aria-label="Filter by statutory section"',
      '>All Statutory Sections<',
      'aria-label="Filter by verification status"',
      '>All Records<',
      '>Owner-Reviewed Only<',
      '>Sample Previews Only<',
      "'Hide Multi-Field & Date Filters'",
      "'Multi-Field Search & Date Range'",
      'Reset All ({activeFilters.length})',
      'aria-label="Sort judgments"',
      "'Newest Decision First'",
      "'Latest Published / Updated First'",
      "'Oldest Decision First'",
      "'Best Match / Relevance'",
      "'Case Title (A–Z)'",
    ]) {
      assert.ok(!text.includes(hardcoded), `JudgmentsPortalClient still hardcodes: ${hardcoded}`);
    }
    assert.match(text, /getUiStrings\(language\)\.judgmentsArchive/);
    // 'All Courts' remains the filter value; only its display label localises.
    assert.ok(text.includes("'All Courts'"), 'court filter value must stay unchanged');
    assert.match(text, /value=\{c\}/);
    assert.match(text, /c === 'All Courts' \? strings\.allCourts : c/);
  });
});

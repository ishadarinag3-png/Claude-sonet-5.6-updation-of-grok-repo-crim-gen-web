import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Judgments archive (/judgments) header, primary toolbar, advanced
// multi-field/date drawer and results-list chrome only. Judgment
// records/headnotes, alerts and owner surfaces stay as they were.
// PA/HI drafts.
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
      advanced: {
        heading: 'Multi-Field Legal Search',
        hint: 'All populated fields combine with AND logic; wrap phrases in quotes for exact matches.',
        fields: {
          caseTitle: 'Case Title / Parties',
          caseTitlePlaceholder: 'e.g., State of Punjab, Grounds of Arrest...',
          citation: 'Neutral / Reporter Citation',
          citationPlaceholder: 'e.g., 2024 INSC, 2025:PHHC, SCC...',
          caseNumber: 'Case Number / Appeal No.',
          caseNumberPlaceholder: 'e.g., CRM-M, CRA-S, Crl. Appeal...',
          bench: 'Bench / Coram',
          benchPlaceholder: "e.g., Hon'ble Justice, Division Bench...",
          statute: 'Statute / Section Free-Text',
          statutePlaceholder: 'e.g., 52A NDPS, 531 BNSS, Article 22(1)...',
          documentClass: 'Document Class',
          allDocumentClasses: 'All Document Classes',
          headnote:
            'Headnote / Ratio & Full Summary (English, ਪੰਜਾਬੀ Gurmukhi, हिन्दी)',
          headnotePlaceholder:
            'e.g., representative sampling, ਧਾਰਾ 531, लंबित, chain of custody...',
        },
        dateHeading: 'Decision Date Range & Statutory Era',
        dateBoundaryNote: '01 July 2024 marks the BNS / BNSS / BSA commencement boundary',
        dateFrom: 'Decision Date From',
        dateTo: 'Decision Date To',
        pdfOnly: 'Show only judgments with an attached official PDF link',
        presetsAria: 'Quick decision date range presets',
        presets: {
          all: 'All Dates',
          preBns: 'Pre-01 Jul 2024 (IPC/CrPC/IEA)',
          postBns: 'Post-01 Jul 2024 (BNS/BNSS/BSA)',
          last30Days: 'Last 30 Days',
          last90Days: 'Last 90 Days',
          currentYear: 'This Year',
        },
        swapDates: 'Swap Start & End Dates',
        clearDates: 'Clear Dates',
      },
      results: {
        showing: 'Showing {shown} of {total} records',
        clearAllFilters: 'Clear all filters',
        activeFiltersAria: 'Active search filters',
        removeFilterAria: 'Remove {label} filter: {value}',
        archiveIncomplete:
          'Complete live archive unavailable. Sample previews only; do not interpret this as an empty court archive.',
        invalidRangeHeading: 'Invalid Decision Date Range',
        clearDateRange: 'Clear Date Range',
        emptyHeading: 'No Judgments Match Your Filter',
        emptyBody:
          'An empty Academy list means no reviewed entries match your active criteria yet — never that the selected court issued zero orders. Adjust your search fields or check official court portals directly.',
        resetFilters: 'Reset Filters',
        decidedOn: 'Decided {date}',
        samplePreview: 'Sample Preview Record',
        draftPending: 'Draft — Legal Verification Pending',
        publishedUnrecorded: 'Published record — verification status not recorded',
        pdfAttached: 'PDF Attached',
        benchAuthority: 'Bench / Authority: {bench}',
        caseNos: 'Case Nos: {numbers}',
        academyPublished: 'Academy Published: {date}',
        matchedIn: 'Matched in: {fields}',
        openDigest: 'Open Full Digest & Sources →',
        filterLabels: {
          courtTab: 'Court Desk',
          query: 'Keyword',
          titleQuery: 'Case Title',
          citationQuery: 'Citation',
          caseNumberQuery: 'Case Number',
          benchQuery: 'Bench / Coram',
          statuteQuery: 'Section Query',
          headnoteQuery: 'Headnote / Ratio',
          courtFilter: 'Court',
          statuteFilter: 'Statute Tag',
          docClassFilter: 'Doc Class',
          verificationFilter: 'Verification',
          dateRange: 'Decision Date',
          hasPdfOnly: 'PDF',
        },
        filterValues: {
          pdfOnly: 'Attached PDF Only',
          dateAny: 'Any',
          datePresent: 'Present',
          dateRange: '{from} to {to}',
        },
        documentClasses: {
          judgment: 'Judgment',
          daily_order: 'Daily Order / Zimni',
          circular: 'Practice Circular',
          statutory_amendment: 'Statutory Amendment',
          commencement_notification: 'Commencement Notification',
        },
        matchedFields: {
          caseTitle: 'Case Title',
          citation: 'Citation',
          caseNumber: 'Case Number',
          bench: 'Bench / Coram',
          statutes: 'Statutes',
          headnoteEn: 'Headnote (EN)',
          headnotePa: 'Headnote (PA)',
          headnoteHi: 'Headnote (HI)',
        },
        dateErrors: {
          startInvalid: 'Start date must be a valid calendar date (YYYY-MM-DD).',
          endInvalid: 'End date must be a valid calendar date (YYYY-MM-DD).',
          startAfterEnd:
            'Start date cannot be later than end date. Adjust the decision date range to filter records.',
        },
      },
    });
    assert.equal(
      getUiStrings('en').judgmentsArchive.resetAll.replace('{count}', '3'),
      'Reset All (3)',
    );
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').judgmentsArchive, 'judgmentsArchive'));
    assert.equal(en.size, 117);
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
        const placeholders = (text: string) =>
          [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        assert.deepEqual(
          placeholders(value),
          placeholders(en.get(key) ?? ''),
          `${locale}.${key} placeholder parity`,
        );
      }
      // Statutory/honesty anchors retained in every language.
      const adv = getUiStrings(locale).judgmentsArchive.advanced;
      for (const anchor of ['IPC/CrPC/IEA']) assert.ok(adv.presets.preBns.includes(anchor));
      for (const anchor of ['BNS/BNSS/BSA']) assert.ok(adv.presets.postBns.includes(anchor));
      for (const anchor of ['01', '2024', 'BNS', 'BNSS', 'BSA'])
        assert.ok(adv.dateBoundaryNote.includes(anchor), `${locale} boundary lost ${anchor}`);
      assert.ok(adv.pdfOnly.includes('PDF'));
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
    assert.match(text, /TODO\(Sim review\): PA judgments results-list/);
    assert.match(text, /TODO\(Sim review\): HI judgments results-list/);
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
      '>Multi-Field Legal Search<',
      'All populated fields combine with AND logic',
      'Case Title / Parties',
      'e.g., State of Punjab, Grounds of Arrest...',
      'Neutral / Reporter Citation',
      'e.g., 2024 INSC, 2025:PHHC, SCC...',
      'Case Number / Appeal No.',
      'e.g., CRM-M, CRA-S, Crl. Appeal...',
      '>Bench / Coram<',
      "e.g., Hon'ble Justice, Division Bench...",
      'Statute / Section Free-Text',
      'e.g., 52A NDPS, 531 BNSS, Article 22(1)...',
      '>Document Class<',
      '>All Document Classes<',
      'Headnote / Ratio &amp; Full Summary',
      'e.g., representative sampling',
      'Decision Date Range &amp; Statutory Era',
      '01 July 2024 marks the BNS',
      'Decision Date From',
      'Decision Date To',
      'Show only judgments with an attached official PDF link',
      'aria-label="Quick decision date range presets"',
      "'All Dates'",
      "'Pre-01 Jul 2024 (IPC/CrPC/IEA)'",
      "'Post-01 Jul 2024 (BNS/BNSS/BSA)'",
      "'Last 30 Days'",
      "'Last 90 Days'",
      "'This Year'",
      'Showing{',
      '>Clear all filters<',
      'aria-label="Active search filters"',
      'Remove ${item.label} filter',
      'Complete live archive unavailable',
      'Invalid Decision Date Range',
      'Clear Date Range',
      'No Judgments Match Your Filter',
      'An empty Academy list means',
      '>Reset Filters<',
      'Decided {j.decisionDate}',
      'Sample Preview Record',
      'Draft — Legal Verification Pending',
      'Published record — verification status not recorded',
      "' · PDF Attached'",
      'Bench / Authority: {j.bench}',
      'Case Nos: ${j.caseNumbers',
      'Academy Published: ${j.academyPublicationDate}',
      'Matched in: {matchedFields',
      'Open Full Digest &amp; Sources',
      'DOCUMENT_CLASS_LABELS',
    ]) {
      assert.ok(!text.includes(hardcoded), `JudgmentsPortalClient still hardcodes: ${hardcoded}`);
    }
    assert.match(text, /getUiStrings\(language\)\.judgmentsArchive/);
    // 'All Courts' remains the filter value; only its display label localises.
    assert.ok(text.includes("'All Courts'"), 'court filter value must stay unchanged');
    assert.match(text, /value=\{c\}/);
    assert.match(text, /c === 'All Courts' \? strings\.allCourts : c/);
    // Filter/preset values unchanged; only labels localise.
    for (const id of ['all', 'pre-bns-cutoff', 'post-bns-cutoff', 'last-30-days', 'last-90-days', 'current-year'])
      assert.ok(text.includes(`id: '${id}'`), `preset id ${id} changed`);
    assert.match(text, /<option value="all">\{strings\.advanced\.fields\.allDocumentClasses\}<\/option>/);
    assert.match(text, /strings\.advanced\.presets\[preset\.labelKey\]/);
    // Drawer alert buttons localised (results-area duplicates remain residual).
    assert.ok(text.includes('{strings.advanced.swapDates}'));
    assert.ok(text.includes('{strings.advanced.clearDates}'));
  });
});

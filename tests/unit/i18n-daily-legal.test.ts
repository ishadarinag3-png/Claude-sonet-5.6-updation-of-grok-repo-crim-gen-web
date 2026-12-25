import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

describe('Daily judgments + legal notices i18n (monkey/daily-legal-i18n 2026-12-25)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded strings', () => {
    const en = getUiStrings('en');
    assert.equal(en.sharedChrome.breadcrumbs.academyHome, 'Academy Home');
    assert.deepEqual(en.dailyJudgments, {
      breadcrumbCurrent: 'Daily Judgments Entry Portal',
      statusLinksToOfficialPortals: 'Links to official court portals',
      statusAutoUpdatesOffCheckedByHand:
        'Automatic updates not switched on — links checked by hand',
      heading: 'Daily Judgments & Official Court Sources',
      intro:
        'Direct links to official Indian judicial repositories for daily criminal orders, neutral citations, and statutory notifications. Automatic updates are not switched on — links are checked by hand; an empty Academy feed never means courts issued zero orders.',
      courtDeskNavAria: 'Configured Court Desk Links',
      courtDeskTabs: {
        all: 'All Courts',
        sci: 'Supreme Court (SCI)',
        phhc: 'Punjab & Haryana HC',
        sangrur: 'Sangrur / Sunam Courts',
        statutes: 'Statutes & Gazette',
      },
      primaryPortalsHeading: 'Primary Court Portals & Source Status',
      statusAutoUpdatesOff: 'Automatic updates not switched on',
      statusNoReviewedJudgments: 'No reviewed judgments available',
      judgmentDateLabel: 'Judgment Date',
      judgmentDateValue: 'Per Official Order',
      uploadDateLabel: 'Upload Date',
      uploadDateValue: 'Owner Review Required',
      lastSourceCheckLabel: 'Last Source Check',
      openOfficialPortal: 'Open Official Portal',
      directOrderSearchFallback: 'Direct Order Search',
      connectorHeading: 'Official Court Links & Update Status',
      connectorIntro:
        'Shows official date/direct-search portals and update status. An empty list here never means a court issued no orders.',
      reviewedFeedHeading: 'Academy-Reviewed Daily Digests',
      reviewedFeedIntro:
        'Distinguishes court judgment date, source posting date, academy publication date, and statutory commencement dates.',
      openSearchableArchive: 'Open Searchable Judgments Archive & Example Records',
      emptyStatusLabel: 'Awaiting Owner-approved official entries',
      emptyTitle: 'Daily Intake Governance Ready — awaiting owner-approved entries',
      emptyDescription:
        'Only editor-reviewed rulings, daily orders, and statutory notifications appear in the Academy feed. Use the official direct order search buttons above or browse structured records in the Judgments Archive.',
      openJudgmentsArchive: 'Open Judgments Archive',
      statutoryHeading: 'Statutory & Legal Research Repositories (official links)',
    });
    assert.deepEqual(en.legalNotices, {
      breadcrumbCurrent: 'Educational Notices, Privacy, Terms & Accessibility',
      statusGovernance: 'Institutional Governance (P02.18)',
      heading: 'Educational Notice, Privacy, Terms & Accessibility',
      draftTranslationNotice:
        'Draft translation: headings are translated for convenience; the English text below is authoritative pending review.',
      educationalPurposeHeading: '1. Educational Purpose & Non-Affiliation',
      privacyHeading: '2. Privacy Overview',
      termsHeading: '3. Terms of Educational Use',
      accessibilityHeading: '4. Accessibility Statement (WCAG 2.2 AA Target)',
    });
    // Reused existing strings render the previous hardcoded copy.
    assert.equal(en.nav.home, 'Home');
    assert.equal(en.sharedChrome.status.sourceAvailable, 'Official source available');
    assert.equal(`${en.brandTitle} · ${en.credit}`, 'Criminal Law Practice Academy · Developed by Shergill');
  });

  test('new keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = getUiStrings('en');
    const enNew = new Map([
      ...flatten(en.dailyJudgments, 'dailyJudgments'),
      ...flatten(en.legalNotices, 'legalNotices'),
      ['sharedChrome.breadcrumbs.academyHome', en.sharedChrome.breadcrumbs.academyHome] as [string, string],
    ]);
    assert.equal(enNew.size, 40);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const strings = getUiStrings(locale);
      const localised = new Map([
        ...flatten(strings.dailyJudgments, 'dailyJudgments'),
        ...flatten(strings.legalNotices, 'legalNotices'),
        ['sharedChrome.breadcrumbs.academyHome', strings.sharedChrome.breadcrumbs.academyHome] as [string, string],
      ]);
      assert.deepEqual([...localised.keys()].sort(), [...enNew.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, enNew.get(key), `${locale}.${key} is English fallback`);
      }
    }
  });

  test('whole ui-strings key parity EN = PA = HI', () => {
    const enKeys = flatten(getUiStrings('en')).map(([k]) => k).sort();
    for (const locale of ['pa', 'hi'] as const) {
      assert.deepEqual(flatten(getUiStrings(locale)).map(([k]) => k).sort(), enKeys, `${locale} parity`);
    }
  });

  test('bilingual mode falls back to EN strings (existing getUiStrings behaviour)', () => {
    assert.equal(getUiStrings('bilingual'), getUiStrings('en'));
  });

  test('client components keep no hardcoded English chrome; pages keep metadata', () => {
    const residual: Record<string, string[]> = {
      'components/daily-judgments/DailyJudgmentsClient.tsx': [
        "'Daily Judgments Entry Portal'",
        'parentLabel="Academy Home"',
        'label="Links to official court portals"',
        'links checked by hand"',
        'Daily Judgments &amp; Official Court Sources',
        'Direct links to official Indian judicial repositories',
        'aria-label="Configured Court Desk Links"',
        'Primary Court Portals &amp; Source Status',
        'label="Official source available"',
        "'Automatic updates not switched on'",
        "'No reviewed judgments available'",
        '>Judgment Date<',
        '>Per Official Order<',
        '>Upload Date<',
        '>Owner Review Required<',
        '>Last Source Check<',
        '<span>Open Official Portal</span>',
        "'Direct Order Search'",
        'Official Court Links &amp; Update Status',
        'Shows official date/direct-search portals',
        'Academy-Reviewed Daily Digests',
        'Distinguishes court judgment date',
        'Open Searchable Judgments Archive',
        'statusLabel="Awaiting Owner-approved official entries"',
        'title="Daily Intake Governance Ready',
        'Only editor-reviewed rulings',
        'actionLabel="Open Judgments Archive"',
        'Statutory &amp; Legal Research Repositories',
      ],
      'components/legal/LegalNoticesClient.tsx': [
        "'Educational Notices, Privacy, Terms & Accessibility'",
        'parentLabel="Academy Home"',
        'label="Institutional Governance (P02.18)"',
        'Educational Notice, Privacy, Terms &amp; Accessibility',
        'Criminal Law Practice Academy · Developed by Shergill',
        '>1. Educational Purpose',
        '>2. Privacy Overview<',
        '>3. Terms of Educational Use<',
        '>4. Accessibility Statement',
      ],
    };
    for (const [file, strings] of Object.entries(residual)) {
      const text = source(file);
      for (const s of strings) assert.ok(!text.includes(s), `${file} still hardcodes: ${s}`);
      assert.match(text, /getUiStrings\(language\)/, `${file} does not resolve strings by language`);
      assert.match(text, /useAcademy\(\)/, `${file} does not read language from AcademyProvider`);
    }
    // Server pages keep their metadata and render the client components.
    assert.match(source('app/daily-judgments/page.tsx'), /title: 'Daily Judgments Entry Portal'/);
    assert.match(source('app/daily-judgments/page.tsx'), /<DailyJudgmentsClient \/>/);
    assert.match(source('app/legal/notices/page.tsx'), /title: 'Educational Notice, Privacy, Terms & Accessibility'/);
    assert.match(source('app/legal/notices/page.tsx'), /<LegalNoticesClient \/>/);
  });

  test('legal notice body stays English-authoritative with a PA/HI draft notice', () => {
    const text = source('components/legal/LegalNoticesClient.tsx');
    // Substantive body is unchanged English, not silently translated.
    assert.ok(text.includes('does not create an advocate–client relationship'));
    assert.ok(text.includes('protected by strict owner-only Firestore security rules'));
    assert.ok(text.includes('must not upload confidential real-client case files'));
    // Draft-translation notice is shown only to PA/HI readers.
    assert.match(text, /language === 'pa' \|\| language === 'hi'/);
    assert.match(text, /t\.draftTranslationNotice/);
  });

  test('catalogue/data labels remain data-driven residuals (not page chrome)', () => {
    const text = source('components/daily-judgments/DailyJudgmentsClient.tsx');
    for (const field of ['portal.courtName', 'portal.jurisdiction', 'portal.scopeNote', 'portal.lastSourceCheckLabel', 'portal.directSearchLabel', 'src.name', 'src.scope']) {
      assert.ok(text.includes(field), `missing data field ${field}`);
    }
    // Court-desk tab labels are localised by tab id with data-label fallback.
    assert.match(text, /t\.courtDeskTabs\[tab\.id\] \?\? tab\.label/);
  });
});

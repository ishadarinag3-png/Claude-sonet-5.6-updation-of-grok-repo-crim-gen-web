import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Judgment detail (/judgments/[slug]) chrome only: breadcrumbs, status
// labels, meta/date-grid labels, action buttons, section headings and
// the not-found state. The judgment record itself (case title, court,
// citation, headnote, full summary, withdrawal reason, lesson titles)
// stays authoritative as entered. PA/HI are drafts for Sim review.
describe('Judgment detail chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').judgmentDetail, {
      notFoundHeading: 'Judgment Record Not Found',
      notFoundBody:
        'The requested judgment slug does not exist or has not been published by the Sole Owner.',
      backToPortal: 'Back to Daily Judgments Portal',
      breadcrumbHome: 'Home',
      breadcrumbDaily: 'Daily Judgments',
      breadcrumbArchive: 'Judgments Archive',
      statusSample: 'Sample preview record',
      statusDraftPending: 'Draft — Legal Verification Pending',
      statusPublishedUnrecorded: 'Published record — verification status not recorded',
      decidedOn: 'Decided {date}',
      benchAuthority: 'Bench / Authority: {bench}',
      caseNos: 'Case Nos: {numbers}',
      series: 'Series: {series}',
      keyStatutes: 'Key Statutes: {statutes}',
      dates: {
        decision: 'Decision Date',
        sourcePosting: 'Source Posting',
        academyPublished: 'Academy Published',
        gazette: 'Gazette Date',
        commencement: 'Commencement Date',
        effective: 'Effective Date',
        revision: 'Revision',
        revisionValue: 'Rev. {number}',
      },
      withdrawalHeading: 'Notice of Editorial Withdrawal / Clarification',
      saveToNotebook: 'Save to Chamber Notebook',
      bookmarked: 'Bookmarked in Notebook',
      openOfficialPdf: 'Open Official PDF',
      verifyOnPortal: 'Verify on Official Court Portal',
      reportCorrection: 'Report Citation Correction',
      headnoteHeading: 'Concise Ratio Decidendi / Headnote',
      fullAnalysisHeading: 'Full Case Analysis & Practical Takeaways',
      connectedLessonsHeading: 'Connected Academy Lessons Flagged for Review',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').judgmentDetail, 'judgmentDetail'));
    assert.equal(en.size, 31);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).judgmentDetail, 'judgmentDetail'),
      );
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        const placeholders = (text: string) =>
          [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        assert.deepEqual(
          placeholders(value),
          placeholders(en.get(key) ?? ''),
          `${locale}.${key} placeholder parity`,
        );
      }
    }
    // Placeholder substitution renders the previous English meta lines.
    const detail = getUiStrings('en').judgmentDetail;
    assert.equal(detail.decidedOn.replace('{date}', '2026-01-02'), 'Decided 2026-01-02');
    assert.equal(
      detail.benchAuthority.replace('{bench}', 'Division Bench'),
      'Bench / Authority: Division Bench',
    );
    assert.equal(detail.dates.revisionValue.replace('{number}', '3'), 'Rev. 3');
  });

  test('detail client is wired through ui-strings with no residual chrome literals', () => {
    const client = source('components/JudgmentDetailClient.tsx');
    assert.ok(client.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(
      client.includes('getUiStrings(language).judgmentDetail'),
      'resolves detail strings from language mode',
    );
    // Document-class chip reuses the already-localised archive labels.
    assert.ok(
      client.includes('getUiStrings(language).judgmentsArchive.results.documentClasses'),
      'document class chip localised via archive results strings',
    );
    const residuals = [
      'Judgment Record Not Found',
      'Back to Daily Judgments Portal',
      'Sample preview record',
      'Draft — Legal Verification Pending',
      'Published record — verification status not recorded',
      'Bench / Authority:',
      'Case Nos:',
      'Key Statutes:',
      '>Decision Date<',
      '>Source Posting<',
      '>Gazette Date<',
      '>Commencement Date<',
      '>Effective Date<',
      'Notice of Editorial Withdrawal',
      'Save to Chamber Notebook',
      'Bookmarked in Notebook',
      'Open Official PDF',
      'Verify on Official Court Portal',
      'Report Citation Correction',
      'Concise Ratio Decidendi / Headnote',
      'Full Case Analysis',
      'Connected Academy Lessons Flagged for Review',
      'DOCUMENT_CLASS_LABELS',
    ];
    for (const literal of residuals) {
      assert.ok(!client.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
    // Legal body stays authoritative as entered, untranslated by chrome.
    for (const body of ['{judgment.headnote}', '{judgment.fullSummary}', '{judgment.withdrawalReason}', '{judgment.caseTitle}']) {
      assert.ok(client.includes(body), `legal body rendering retained: ${body}`);
    }
  });

  test('PA/HI detail drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA judgment-detail draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI judgment-detail draft translations'),
      'HI Sim-review marker',
    );
  });
});

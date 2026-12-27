import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Notebook (/notebook) chrome only: headings, labels, buttons, placeholders,
// aria labels, empty states and form errors. User notes, card propositions,
// learner comments, lesson titles and lib-generated export text are data, not
// chrome, and stay untouched. PA/HI are drafts for Sim review, not approved.
describe('Notebook page chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').notebook, {
      formErrorMissing: 'Enter both a title and note content.',
      formErrorSave:
        'Unable to save note. Verify you are signed in with a verified Google account.',
      exportSummary:
        'Included {included} active card(s) · Blocked withdrawn: {blocked} · Redacted suppressed: {redacted}.',
      signInEyebrow: 'Private Student Dashboard & Chamber Notebook (M08)',
      signInHeading: 'Sign In to Access Your Chamber Notebook',
      signInBody:
        'Your saved case digests, court-procedure checklists, drafting notes, and canonical multilingual MCQ progress are isolated strictly to your private account.',
      signInButton: 'Sign In with Google',
      workspaceEyebrow: 'Personal Chamber Workspace · Private Sync',
      notebookHeading: '{name}’s Chamber Notebook',
      advocateFallback: 'Advocate',
      progressLine:
        '{email} · Canonical Lesson Progress: {completed} / {total} Completed',
      curriculumHeading: 'Canonical Curriculum Progress (Shared Across All Languages)',
      moduleLabel: 'Module 0{number}',
      completedMcq: 'Completed · MCQ {score}/{total}',
      inProgress: 'In Progress',
      researchEyebrow: 'Phase 07 · Pinpoint Citation Cards & Propagation Alerts',
      researchHeading: 'Private Research Reference Cards ({count})',
      researchIntro:
        'Judicial holdings are strictly separated from your personal study comments. Withdrawn or confidential sources are automatically flagged and blocked from raw export.',
      exportFormatAria: 'Citation export format',
      markdownOption: 'Markdown (.md)',
      plainTextOption: 'Plain Text (.txt)',
      exportButton: 'Export Restricted Citations',
      browsePrecedents: 'Browse Precedent Library',
      closeExportPreview: 'Close Export Preview',
      exportPreviewAria: 'Notebook export preview',
      noCardsBefore: 'No pinpoint research cards saved yet. Open the',
      noCardsLink: 'Precedent Library & Citation Inspector',
      noCardsAfter:
        'to save structured propositions with passage locators and access dates.',
      locatorLine: 'Locator: {locator} · Version {version} · Accessed {date}',
      deleteCardAria: 'Delete research card {title}',
      withdrawnAlert: 'WITHDRAWN SOURCE ALERT:',
      restrictedAlert: 'RESTRICTED / REDACTED SOURCE:',
      correctionAlert: 'STUDY CORRECTION NOTICE:',
      propositionHeading: 'Judicial Proposition (Verified Source Text)',
      learnerCommentHeading: 'Learner Comment (Strictly Separate from Court Holding)',
      editComment: 'Edit Comment',
      saveComment: 'Save Comment',
      cancel: 'Cancel',
      noComment: 'No personal study note added yet.',
      verifySource: 'Verify Official Source URL',
      addNoteHeading: 'Add Private Chamber Note',
      titleLabel: 'Title',
      titlePlaceholder: 'e.g., Sunam Court Surety Bond Checklist',
      categoryLabel: 'Folder Category',
      categoryNote: 'Chamber Note',
      categoryBookmark: 'Case / Statute Bookmark',
      categoryDraft: 'Pleading Draft',
      categoryChecklist: 'Court Procedure Checklist',
      detailsLabel: 'Details',
      detailsPlaceholder:
        'Write hearing reminders, cross-examination questions, or section notes...',
      saving: 'Saving...',
      saveNote: 'Save Private Note',
      savedHeading: 'Saved Briefs, Drafts & Bookmarks ({count})',
      filterAll: 'all',
      filterNote: 'note',
      filterBookmark: 'bookmark',
      filterDraft: 'draft',
      filterChecklist: 'checklist',
      noEntries:
        'No saved entries in this folder yet. Save checklists from the Criminal Roadmap, drafts from the Drafting Lab, or create a note on the left.',
      deleteNoteAria: 'Delete {title}',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').notebook, 'notebook'));
    assert.equal(en.size, 60);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(flatten(getUiStrings(locale).notebook, 'notebook'));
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
    const nb = getUiStrings('en').notebook;
    assert.equal(
      nb.exportSummary
        .replace('{included}', '2')
        .replace('{blocked}', '1')
        .replace('{redacted}', '0'),
      'Included 2 active card(s) · Blocked withdrawn: 1 · Redacted suppressed: 0.',
    );
    assert.equal(nb.notebookHeading.replace('{name}', 'Advocate'), 'Advocate’s Chamber Notebook');
    assert.equal(
      nb.progressLine
        .replace('{email}', 'a@b.c')
        .replace('{completed}', '3')
        .replace('{total}', '10'),
      'a@b.c · Canonical Lesson Progress: 3 / 10 Completed',
    );
  });

  test('notebook page is wired through ui-strings with no residual chrome literals', () => {
    const page = source('components/notebook/NotebookClient.tsx');
    assert.ok(page.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(page.includes('strings.notebook'), 'resolves notebook strings');
    const residuals = [
      'Enter both a title and note content.',
      'Unable to save note.',
      'active card(s)',
      'Private Student Dashboard',
      'Sign In to Access Your Chamber Notebook',
      'Your saved case digests',
      'Sign In with Google',
      'Personal Chamber Workspace',
      'Chamber Notebook',
      "'Advocate'",
      'Canonical Lesson Progress:',
      'Canonical Curriculum Progress',
      'Module 0{',
      'Completed · MCQ',
      'In Progress',
      'Pinpoint Citation Cards',
      'Private Research Reference Cards ({researchCards',
      'Judicial holdings are strictly separated',
      'Citation export format',
      'Markdown (.md)',
      'Plain Text (.txt)',
      'Export Restricted Citations',
      'Browse Precedent Library',
      'Close Export Preview',
      'Notebook export preview',
      'No pinpoint research cards saved yet',
      'Precedent Library &amp; Citation Inspector',
      'to save structured propositions',
      'Locator: {',
      'Delete research card',
      'WITHDRAWN SOURCE ALERT',
      'RESTRICTED / REDACTED SOURCE',
      'STUDY CORRECTION NOTICE',
      'Judicial Proposition (Verified Source Text)',
      'Learner Comment (Strictly Separate',
      'Edit Comment',
      'Save Comment',
      '>Cancel<',
      'No personal study note added yet.',
      'Verify Official Source URL',
      'Add Private Chamber Note',
      'Sunam Court Surety Bond Checklist',
      'Folder Category',
      'Chamber Note',
      'Case / Statute Bookmark',
      'Pleading Draft',
      'Court Procedure Checklist',
      'Write hearing reminders',
      'Saving...',
      'Save Private Note',
      'Saved Briefs, Drafts',
      'No saved entries in this folder yet',
      'aria-label={`Delete ${',
    ];
    for (const literal of residuals) {
      assert.ok(!page.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
  });

  test('PA/HI notebook drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA notebook draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI notebook draft translations'),
      'HI Sim-review marker',
    );
  });
});

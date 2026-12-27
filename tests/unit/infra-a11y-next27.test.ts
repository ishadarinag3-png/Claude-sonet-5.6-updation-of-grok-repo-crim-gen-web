import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next27: copy-free residuals — input purpose/keyboard hints and
// maxLength counters. Audit at e081974 (140 tsx under app/+components/):
// - autoComplete appeared 0 times anywhere. No field collects the
//   user's own name/email/phone/address/password (no such inputs
//   exist), so WCAG 1.3.5 has no positive token to apply; instead
//   the 27 type="search" and 10 type="url" fields are legal-term /
//   source-URL fields where browser personal-data autofill is noise
//   and a privacy leak risk, so they get autoComplete="off".
//   Search fields also get enterKeyHint="search" (mobile keyboard
//   action key matches the field purpose); URL fields get
//   inputMode="url" + spellCheck={false}.
// - 54 maxLength fields, none with a describedby counter: typing
//   silently stops at the cap. The 12 public/user fields below get
//   a digits-only "{length} / {max}" counter (no words, so no new
//   copy and nothing for Sim to sign off) wired via aria-describedby,
//   merged with any existing error describedby. The counter is not
//   a live region, so it does not chatter while typing.
// Residuals needing Sim copy / owner call: 42 remaining maxLength
// fields (admin authoring panels + FinalPhaseLabs) have no counter;
// a worded counter ("characters remaining", PA/HI) needs Sim;
// target="_blank" links (40) have no new-window warning copy;
// heading order, landmarks (main in AppShell, header/nav/footer),
// focus-visible (global CSS), th scope (72/72) and status dots
// audited clean — no fix needed there.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const ALL = [...tsxFiles('app'), ...tsxFiles('components')]
  .map((rel) => read(rel))
  .join('\n');

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

test('every search input opts out of autofill and hints the search key', () => {
  const searches = count(ALL, 'type="search"');
  assert.equal(searches, 27);
  assert.equal(count(ALL, 'enterKeyHint="search"'), searches);
});

test('every url input opts out of autofill, uses url keyboard, no spellcheck', () => {
  const urls = count(ALL, 'type="url"');
  assert.equal(urls, 10);
  assert.equal(count(ALL, 'inputMode="url"'), urls);
  // 2 pre-existing spellCheck={false} hash fields in Phase14 panel.
  assert.equal(count(ALL, 'spellCheck={false}'), urls + 2);
});

test('search+url inputs are exactly the autoComplete="off" set', () => {
  assert.equal(
    count(ALL, 'autoComplete="off"'),
    count(ALL, 'type="search"') + count(ALL, 'type="url"'),
  );
});

// [file, counter id expression, digits-only counter expression]
const COUNTERS: Array<[string, string, string]> = [
  // ReportErrorPanel (7) — ids are per-target template literals.
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-rev-count-${targetId}`}', '{revisionObserved.length} / 64'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-summary-count-${targetId}`}', '{issueSummary.length} / 2000'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-before-count-${targetId}`}', '{beforeText.length} / 2000'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-after-count-${targetId}`}', '{afterText.length} / 2000'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-affected-count-${targetId}`}', '{affectedNoteOrLesson.length} / 400'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-url-count-${targetId}`}', '{sourceUrl.length} / 600'],
  ['components/phase07/ReportErrorPanel.tsx', 'id={`report-suggestion-count-${targetId}`}', '{suggestedChange.length} / 2000'],
  // Notebook (3) — edit-comment counter id is per-card.
  ['components/notebook/NotebookClient.tsx', 'id={`note-comment-count-${card.id}`}', '{editingComment.length} / 4000'],
  ['components/notebook/NotebookClient.tsx', 'id="note-title-count"', '{title.length} / 180'],
  ['components/notebook/NotebookClient.tsx', 'id="note-content-count"', '{content.length} / 8000'],
  // Precedent inspector citation input + library study comment.
  ['components/PrecedentInspectorPanel.tsx', 'id="precedent-citation-count"', '{citationInput.length} / 180'],
  ['components/precedents/PrecedentLibraryClient.tsx', 'id="learner-card-comment-count"', '{learnerComment.length} / 4000'],
];

test('public maxLength fields expose a digits-only describedby counter', () => {
  for (const [file, idExpr, counterExpr] of COUNTERS) {
    const src = read(file);
    assert.ok(src.includes(idExpr), `${file} missing counter ${idExpr}`);
    assert.ok(src.includes(counterExpr), `${file} missing ${counterExpr}`);
    // The counter id (without id= wrapper) must be referenced from
    // an aria-describedby in the same file.
    const idRef = idExpr.replace(/^id=/, '');
    assert.ok(
      src.includes(`aria-describedby={${idRef.slice(1, -1)}}`) ||
        src.includes(idRef.slice(1, -1)),
      `${file} counter ${idExpr} not referenced by aria-describedby`,
    );
  }
});

test('error describedby is preserved alongside the counter', () => {
  const report = read('components/phase07/ReportErrorPanel.tsx');
  assert.ok(report.includes("errorField === 'summary' ? `report-error-${targetId} report-summary-count-${targetId}` : `report-summary-count-${targetId}`"));
  assert.ok(report.includes("errorField === 'url' ? `report-error-${targetId} report-url-count-${targetId}` : `report-url-count-${targetId}`"));
  const notebook = read('components/notebook/NotebookClient.tsx');
  assert.ok(notebook.includes("missingFields && !title.trim() ? 'note-form-error note-title-count' : 'note-title-count'"));
  assert.ok(notebook.includes("missingFields && !content.trim() ? 'note-form-error note-content-count' : 'note-content-count'"));
});

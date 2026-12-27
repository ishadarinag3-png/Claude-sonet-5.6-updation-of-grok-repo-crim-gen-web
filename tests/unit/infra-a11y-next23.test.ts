import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next23 audit at 92e2bb5 (app/ + components/, excl. app/api; 138 files).
// Required-field asterisk convention: 46 labels carried a bare "*".
// 41 of their controls had native `required`, so AT announced
// "required" but also read the asterisk aloud as part of the name
// ("Case Title star"), with nothing explaining the convention.
// 5 starred controls had NO required semantics at all, so the
// requirement was visual-only: DailyIntake source-connector and
// document-class selects, LessonAuthoring parent-module select,
// RevisionGovernance target-domain select, and the public
// ReportErrorPanel discrepancy textarea (custom >=10-char check).
// Conversely SourceRegistry's required verification-date input was
// the one unstarred required field in a starred form.
// Fix: every asterisk is aria-hidden (the required state, not
// "star", is what AT announces), the 4 selects gain `required`
// (they always hold a value, so no behaviour change), the
// ReportError textarea gains aria-required (native `required`
// would block its sign-in-first submit flow), and the date label
// gains its asterisk. No new copy, so nothing new for Sim's
// PA/HI parity pass; a visible "* = required" legend per form
// remains a Sim design/copy decision (residual).
//
// Error-to-field association: aria-invalid had 0 uses and
// aria-describedby only named a dialog/artwork. Field-specific
// custom validation errors were announced (at best) as loose
// alerts with no programmatic link to the offending field:
// ReportErrorPanel summary/URL errors (error <p> had no role/id
// at all), JudgmentsPortal inverted date range (alert existed,
// date inputs unmarked), notebook title/content missing (error
// <p> had no role/id, fields unmarked and not aria-required).
// Fix reuses the existing localised error strings: error element
// gains an id + role="alert", offending field(s) gain
// aria-invalid + aria-describedby pointing at it.
// Also: 9 of 34 conditional *Error blocks rendered without
// role="alert" (notebook, AiChamber x4, EditableDiagramStudio,
// Phase18/19 brief, ReportErrorPanel), and the admin-page and
// Chamber folder/task feedback regions had no live role at all,
// so validation/action errors there were never announced.
// Residual: multi-field generic feedback (admin panels, diary)
// stays a form-level status/alert; per-field errors there need
// per-field error state that does not exist yet.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === join('app', 'api')) continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const sources = () =>
  [...tsxFiles('app'), ...tsxFiles('components')].map((file) => ({
    file,
    src: readFileSync(join(process.cwd(), file), 'utf-8'),
  }));

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf-8');

// Brace/quote-aware opening-tag extraction (JSX handlers contain '>').
function openingTags(src: string, name: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}\\b`, 'g'))) {
    let depth = 0;
    let quote: string | null = null;
    let j = m.index;
    while (j < src.length) {
      const c = src[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth += 1;
      else if (c === '}') depth -= 1;
      else if (c === '>' && depth === 0) break;
      j += 1;
    }
    out.push(src.slice(m.index, j + 1));
  }
  return out;
}

// id="x" or id={`x-${y}`} -> the literal/template text, for pairing.
function idOf(tag: string): string | null {
  const m = tag.match(/\bid=(?:"([^"]+)"|\{`([^`]+)`\})/);
  return m ? (m[1] ?? m[2]) : null;
}

test('next23: starred labels hide the asterisk from AT and their controls are required', () => {
  let starred = 0;
  for (const { file, src } of sources()) {
    const controls = new Map<string, string>();
    for (const name of ['input', 'select', 'textarea']) {
      for (const tag of openingTags(src, name)) {
        const id = idOf(tag);
        if (id) controls.set(id, tag);
      }
    }
    const fileHasStar = src.includes('aria-hidden="true">*</span>');
    for (const m of src.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
      const [, attrs, inner] = m;
      const isStarred = inner.includes('aria-hidden="true">*</span>');
      const bareStar = inner.replace(/<span aria-hidden="true">\*<\/span>/g, '');
      assert.ok(
        !/(^|\s)\*(\s|$)/.test(bareStar.replace(/\{[^}]*\}/g, '')),
        `${file}: label asterisk must be aria-hidden, not read aloud: ${inner.trim().slice(0, 90)}`,
      );
      const htmlFor = attrs.match(/htmlFor=(?:"([^"]+)"|\{`([^`]+)`\})/);
      if (!htmlFor) continue;
      const control = controls.get(htmlFor[1] ?? htmlFor[2]);
      if (!control) continue;
      const required = /(?<![\w-])required(?=[\s/>])/.test(control) || control.includes('aria-required');
      if (isStarred) {
        starred += 1;
        assert.ok(required, `${file}: starred label's control must be required/aria-required: ${control.slice(0, 140)}`);
      } else if (fileHasStar) {
        assert.ok(!required, `${file}: required control in a starred form must carry the asterisk: ${control.slice(0, 140)}`);
      }
    }
  }
  assert.equal(starred, 47, `expected 47 starred labels, found ${starred}`);
});

test('next23: every conditional error block is role="alert"', () => {
  let checked = 0;
  for (const { file, src } of sources()) {
    for (const m of src.matchAll(/\{(\w*(?:[Ee]rror|errorMsg|formError)\w*)\s*&&\s*\(?\s*<(\w+)([^>]*)/g)) {
      checked += 1;
      assert.match(m[3], /role="alert"/, `${file}: {${m[1]} && <${m[2]}>} must be role="alert"`);
    }
  }
  assert.equal(checked, 34, `expected 34 conditional error blocks, found ${checked}`);
});

test('next23: field-specific validation errors are associated via aria-invalid/aria-describedby', () => {
  const report = read('components/phase07/ReportErrorPanel.tsx');
  assert.match(report, /id=\{`report-error-\$\{targetId\}`\}\s+role="alert"/, 'ReportError error must have id + role=alert');
  const summary = openingTags(report, 'textarea').find((t) => t.includes('report-summary-'));
  assert.ok(summary?.includes('aria-required="true"'), 'ReportError summary must be aria-required');
  assert.match(summary ?? '', /aria-invalid=\{errorField === 'summary' \|\| undefined\}/);
  assert.match(summary ?? '', /aria-describedby=\{errorField === 'summary' \? `report-error-\$\{targetId\} report-summary-count-\$\{targetId\}` : `report-summary-count-\$\{targetId\}`\}/);
  const url = openingTags(report, 'input').find((t) => t.includes('report-url-'));
  assert.match(url ?? '', /aria-invalid=\{errorField === 'url' \|\| undefined\}/);
  assert.match(url ?? '', /aria-describedby=\{errorField === 'url' \? `report-error-\$\{targetId\} report-url-count-\$\{targetId\}` : `report-url-count-\$\{targetId\}`\}/);

  const portal = read('components/JudgmentsPortalClient.tsx');
  assert.match(portal, /id="filter-date-range-error"\s+role="alert"/, 'date-range alert must have an id');
  for (const id of ['filter-date-from', 'filter-date-to']) {
    const input = openingTags(portal, 'input').find((t) => t.includes(`id="${id}"`));
    assert.match(input ?? '', /aria-invalid=\{evaluation\.dateRangeError \? true : undefined\}/, `${id} aria-invalid`);
    assert.match(input ?? '', /aria-describedby=\{evaluation\.dateRangeError \? 'filter-date-range-error' : undefined\}/, `${id} aria-describedby`);
  }

  const notebook = read('components/notebook/NotebookClient.tsx');
  assert.match(notebook, /id="note-form-error"\s+role="alert"/, 'notebook form error must have id + role=alert');
  for (const [name, id] of [['input', 'note-title'], ['textarea', 'note-content']] as const) {
    const field = openingTags(notebook, name).find((t) => t.includes(`id="${id}"`));
    assert.ok(field?.includes('aria-required="true"'), `${id} must be aria-required`);
    assert.match(field ?? '', /aria-invalid=\{missingFields && !\w+\.trim\(\) \|\| undefined\}/, `${id} aria-invalid`);
    assert.match(field ?? '', /aria-describedby=\{missingFields && !\w+\.trim\(\) \? 'note-form-error note-(?:title|content)-count' : 'note-(?:title|content)-count'\}/, `${id} aria-describedby`);
  }
});

test('next23: admin and chamber feedback regions are live regions', () => {
  const admin = read('components/admin/AdminClient.tsx');
  assert.match(admin, /\{feedback && \(\s*<div role="status"/, 'admin feedback must be role=status');
  const chamber = read('components/chamber/ChamberWorkspaceClient.tsx');
  for (const name of ['folderFeedback', 'taskFeedback']) {
    assert.match(
      chamber,
      new RegExp(`\\{${name} && \\(\\s*<p\\s+role=\\{${name}\\.kind === 'err' \\? 'alert' : 'status'\\}`),
      `${name} must be alert on error, status on success`,
    );
  }
});

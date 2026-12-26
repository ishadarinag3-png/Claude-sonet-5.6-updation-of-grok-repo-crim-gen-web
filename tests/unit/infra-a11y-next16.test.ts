import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Input-semantics audit of app/ + components/ at 5fa0c05 (after next15
// button-type guard). Scripted scan, 137 .tsx files:
//   (1) Inputs: 219 total — text 98, checkbox 56, date 17, search 16,
//       radio 12, url 9, number 6, file 1, color 1, type missing 3.
//       autoComplete present on 0, inputMode on 0. No email/tel/
//       password inputs exist anywhere, and no field collects the
//       user's own name/email/phone (petitioner/respondent are
//       synthetic aliases, "Prepared For" is a dossier addressee),
//       so there is no WCAG 1.3.5 autoComplete class to fix and no
//       autoComplete churn was made. The genuine residual class is
//       wrong/missing type semantics, fixed here (attribute-only):
//       - 11 search fields typed as text (or untyped): AiChamber
//         semantic search, JudgmentsPortal primary keyword query +
//         6 advanced-search filters (case title/citation/number/
//         bench/statute/headnote), AdvancedLegalTutor section query
//         + term search, GroupedSearchPrototype query (was untyped).
//         type="search" gives the searchbox role, a native clear
//         affordance and the search keyboard/Enter behaviour the
//         16 already-search inputs have.
//       - 1 URL field typed as text: DailyIntakePanel official
//         destination URL tester (the other 9 URL fields are
//         already type="url"; malformed values now get native
//         validation, well-formed http(s) still reaches the SSRF
//         handler unchanged).
//       - 2 untyped inputs: Phase14 recorded/current hash fields
//         now carry explicit type="text" (hash strings are not
//         search/number; spellCheck was already off).
//       - 6 number inputs had no inputMode: module number, chamber
//         price (decimal), templates quota, mock credits, lab
//         minutes, lab failures now declare numeric/decimal so
//         mobile keyboards match. inputMode on the search/url/date
//         inputs would be redundant with their types, so none added.
//       Deliberately left as text: alert-watch-query (a saved watch
//       definition, not a search execution), PrecedentInspector
//       citation parser input, EditableDiagram label editors,
//       DraftingLab/PunjabPracticeLab template fields, and all
//       title/citation/statute authoring fields.
//   (2) Select/textarea labelling: 98 selects + 51 textareas, all
//       labelled (aria-label/aria-labelledby, wrapping <label>, or
//       htmlFor/id; the 2 apparent checkbox misses are htmlFor={key}
//       pairs). No residual.
//   (3) Landmarks: 21 <nav>, all labelled (13 literal aria-label,
//       8 via i18n strings); skip link present in AppShell targeting
//       #main-content (tabIndex -1). Residual for a later slice:
//       AdvocateDiaryClient renders its own <main> inside AppShell's
//       <main id="main-content"> on /advocate-diary — a duplicate
//       main landmark (global-error's <main> is standalone, fine).
//   (4) Focus: 54 outline-none occurrences in 50 className strings,
//       every one paired in the same class string with a focus/
//       focus-visible replacement (ring/border/outline). No residual.
// English-only strings touched around these fields (e.g. "Semantic
// search query", "Official destination URL to test", hash labels)
// are flagged for Sim's PA/HI pass; no copy was changed here.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

// End index of the JSX tag starting at `start`, respecting quoted
// strings and {...} expression nesting (arrow handlers contain '>').
function tagEnd(src: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '>' && depth === 0) return i;
  }
  return src.length - 1;
}

interface InputInfo {
  file: string;
  line: number;
  type: string | null;
  id: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  inputMode: string | null;
  spread: boolean;
}

function literalAttr(tag: string, name: string): string | null {
  const m = tag.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|\\{\\s*'([^']*)'\\s*\\}|\\{\\s*"([^"]*)"\\s*\\})`),
  );
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

// True only for a JSX spread attribute ({...props} at tag level),
// not for object spread inside a handler expression (next15 pattern).
function hasSpreadAttribute(tag: string): boolean {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < tag.length; i += 1) {
    const c = tag[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') {
      if (depth === 0 && /^\{\s*\.\.\./.test(tag.slice(i))) return true;
      depth += 1;
    } else if (c === '}') depth = Math.max(0, depth - 1);
  }
  return false;
}

function scanInputs(file: string, src: string): InputInfo[] {
  const out: InputInfo[] = [];
  for (const m of src.matchAll(/<input\b/g)) {
    const index = m.index ?? 0;
    const tag = src.slice(index, tagEnd(src, index) + 1);
    out.push({
      file,
      line: src.slice(0, index).split('\n').length,
      type: literalAttr(tag, 'type'),
      id: literalAttr(tag, 'id'),
      ariaLabel: literalAttr(tag, 'aria-label'),
      placeholder: literalAttr(tag, 'placeholder'),
      inputMode: literalAttr(tag, 'inputMode'),
      // A JSX spread ({...props} at tag level) could hide/override type.
      spread: hasSpreadAttribute(tag),
    });
  }
  return out;
}

const ALL = [...tsxFiles('app'), ...tsxFiles('components')];
const INPUTS = ALL.flatMap((file) =>
  scanInputs(file, readFileSync(join(process.cwd(), file), 'utf8')),
);

test('scanner detects the risky classes: untyped, search-as-text, url-as-text', () => {
  const synthetic = scanInputs(
    'synthetic.tsx',
    '<input value={q} /><input type="text" aria-label="Search cases" />' +
      '<input type="text" placeholder="https://example.gov.in/..." />' +
      '<input type="search" aria-label="Search cases" />' +
      '<input type="number" min="0" />',
  );
  assert.deepEqual(
    synthetic.map((i) => i.type),
    [null, 'text', 'text', 'search', 'number'],
  );
  assert.equal(synthetic[4].inputMode, null);
});

test('every input in app/ + components/ carries an explicit literal type', () => {
  assert.ok(INPUTS.length >= 219, `expected at least the 219 inputs at 5fa0c05, got ${INPUTS.length}`);
  const offenders = INPUTS.filter((i) => i.type === null || i.spread).map(
    (i) => `${i.file}:${i.line} type=${i.type} spread=${i.spread}`,
  );
  assert.deepEqual(offenders, []);
});

test('search/query fields use type="search", not text (saved watch query excepted)', () => {
  // Any input whose id or literal aria-label says search/query must be
  // a searchbox. alert-watch-query is a saved watch definition the
  // user authors, not a search execution, so it stays text.
  const ALLOW_TEXT = new Set(['alert-watch-query']);
  const offenders = INPUTS.filter((i) => {
    const marker = `${i.id ?? ''} ${i.ariaLabel ?? ''}`.toLowerCase();
    return /search|query/.test(marker) && i.type !== 'search' && !ALLOW_TEXT.has(i.id ?? '');
  }).map((i) => `${i.file}:${i.line} id=${i.id} aria-label=${i.ariaLabel} type=${i.type}`);
  assert.deepEqual(offenders, []);
  // The 11 fields fixed in this slice, pinned by id/aria-label/file so
  // a rename cannot silently drop them out of the pattern above.
  const pinned: Array<[string, string]> = [
    ['components/AiChamberSection.tsx', 'Semantic search query'],
    ['components/JudgmentsPortalClient.tsx', 'filter-case-title'],
    ['components/JudgmentsPortalClient.tsx', 'filter-citation'],
    ['components/JudgmentsPortalClient.tsx', 'filter-case-number'],
    ['components/JudgmentsPortalClient.tsx', 'filter-bench'],
    ['components/JudgmentsPortalClient.tsx', 'filter-statute-query'],
    ['components/JudgmentsPortalClient.tsx', 'filter-headnote'],
    ['components/tutor/AdvancedLegalTutorPanel.tsx', 'phase63-section-query'],
    ['components/tutor/AdvancedLegalTutorPanel.tsx', 'phase63-term-search'],
  ];
  for (const [file, marker] of pinned) {
    const hit = INPUTS.find((i) => i.file === file && (i.id === marker || i.ariaLabel === marker));
    assert.ok(hit, `${file} ${marker} not found`);
    assert.equal(hit.type, 'search', `${file} ${marker} must be type="search"`);
  }
  // JudgmentsPortal primary keyword query (dynamic aria-label) and the
  // GroupedSearchPrototype query (no id/aria-label) are pinned by file:
  // each file must contain at least one search input.
  for (const file of [
    'components/JudgmentsPortalClient.tsx',
    'components/research/GroupedSearchPrototype.tsx',
  ]) {
    assert.ok(
      INPUTS.some((i) => i.file === file && i.type === 'search'),
      `${file} must contain a type="search" input`,
    );
  }
  assert.ok(
    INPUTS.filter((i) => i.type === 'search').length >= 27,
    'expected at least 16 pre-existing + 11 fixed search inputs',
  );
});

test('URL fields use type="url", not text', () => {
  const offenders = INPUTS.filter((i) => {
    const marker = `${i.id ?? ''} ${i.ariaLabel ?? ''} ${i.placeholder ?? ''}`;
    return (/url/i.test(marker) || marker.includes('https://')) && i.type !== 'url';
  }).map((i) => `${i.file}:${i.line} id=${i.id} aria-label=${i.ariaLabel} type=${i.type}`);
  assert.deepEqual(offenders, []);
  const dest = INPUTS.find(
    (i) => i.file === 'components/admin/DailyIntakePanel.tsx' && i.ariaLabel === 'Official destination URL to test',
  );
  assert.ok(dest, 'DailyIntake destination URL input not found');
  assert.equal(dest.type, 'url');
});

test('hash fields are explicit text; number inputs declare inputMode', () => {
  for (const id of ['phase14-recorded-hash', 'phase14-current-hash']) {
    const hit = INPUTS.find((i) => i.id === id);
    assert.ok(hit, `${id} not found`);
    assert.equal(hit.type, 'text', `${id} must carry explicit type="text"`);
  }
  const numbers = INPUTS.filter((i) => i.type === 'number');
  assert.ok(numbers.length >= 6, `expected at least the 6 number inputs, got ${numbers.length}`);
  const offenders = numbers
    .filter((i) => i.inputMode !== 'numeric' && i.inputMode !== 'decimal')
    .map((i) => `${i.file}:${i.line} inputMode=${i.inputMode}`);
  assert.deepEqual(offenders, []);
});

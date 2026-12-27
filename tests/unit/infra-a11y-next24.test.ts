import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next24 audit at 70b9635 (app/ + components/, excl. app/api; 138 files).
// Candidates re-checked and already closed: skip link -> #main-content
// tabIndex={-1} (next18/19), focus-visible + forced-colors +
// prefers-contrast + 24px target floor (next19), aria-live/status/alert
// (next18/20/23), img alt (next17/20), heading order (next14/22),
// landmark naming incl. asides (next22), autocomplete (next16/22: no
// personal-data inputs exist), lang on PA/HI blocks (180 lang attrs;
// document lang follows selection, next19/20).
//
// Genuine residual: selection state conveyed by styling only. The
// codebase convention for selector/toggle buttons is aria-pressed
// (62 uses in 32 files: language, track, filter and tab-like
// selectors), but 34 buttons in 17 files switched their className on
// a selection predicate (accent fill / ring / border) with NO
// programmatic state at all — no aria-pressed/-selected/-current/
// -expanded/-checked — so assistive tech announced a plain button
// and never which option was active (WCAG 4.1.2 name/role/value,
// 1.3.1 info and relationships). Instances: admin tab strip,
// notebook category filter, roadmap stage rail, drafting template
// chips, chamber language/folder/tier selectors, Phase 18/19 track
// chips, diary bucket cards + matter cards, practice-lab step and
// template cards, precedent collection/source filters + directory
// cards, release language chips, tutor drill cards, Academic Phase
// 01 edition chips + section jump chips, FIR language/dossier/
// category/severity selectors, verification-audit queue cards,
// courtroom language/scenario/choice cards, precedent-intelligence
// case chips. Fix is attribute-only: aria-pressed bound to the exact
// predicate the className already switches on. No copy, design or
// language change, so nothing new for Sim's PA/HI parity pass.
// Residuals for later slices: the lone custom radiogroup (Phase 16
// NDPS bands) has no roving tabindex/arrow keys; Ctrl+K search
// trigger has no aria-keyshortcuts; mixed-language inline labels
// (advanced-practice, bulletin) still lack lang on the PA/HI part;
// displayed dates use no <time dateTime>; maxLength fields (54)
// announce no character limit/counter.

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

// Brace/quote-aware opening-tag extraction (JSX handlers contain '>').
function openingTags(src: string, name: string): { tag: string; line: number }[] {
  const out: { tag: string; line: number }[] = [];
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
    out.push({
      tag: src.slice(m.index, j + 1),
      line: src.slice(0, m.index).split('\n').length,
    });
  }
  return out;
}

const STATE_ATTRS = [
  'aria-pressed',
  'aria-selected',
  'aria-current',
  'aria-expanded',
  'aria-checked',
];

// A className whose value switches on a ternary: template literal with
// ${cond ? ...}, array-join with a ternary entry, plain ternary, or
// string concatenation with a parenthesised ternary.
function hasConditionalClassName(tag: string): boolean {
  const m = tag.match(/className=\{/);
  if (!m || m.index === undefined) return false;
  const rest = tag.slice(m.index);
  // Only the className expression itself, up to the next attribute at
  // brace depth 0 after the opening brace closes.
  let depth = 0;
  let quote: string | null = null;
  let end = rest.length;
  for (let i = 'className='.length; i < rest.length; i += 1) {
    const c = rest[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  const expr = rest.slice(0, end);
  return expr.includes('?') && expr.includes(':');
}

test('next24: every selection-styled button exposes its state programmatically', () => {
  const offenders: string[] = [];
  let conditional = 0;
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf-8');
    for (const { tag, line } of openingTags(src, 'button')) {
      if (!hasConditionalClassName(tag)) continue;
      conditional += 1;
      if (!STATE_ATTRS.some((attr) => tag.includes(attr))) {
        offenders.push(`${file}:${line}`);
      }
    }
  }
  assert.ok(conditional >= 34, `scan is load-bearing (found ${conditional} conditional-class buttons)`);
  assert.deepEqual(
    offenders,
    [],
    'buttons whose className switches on a selection predicate must carry ' +
      'aria-pressed (codebase convention) or another state attribute',
  );
});

test('next24: aria-pressed convention is the established selector pattern', () => {
  let pressed = 0;
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf-8');
    pressed += [...src.matchAll(/aria-pressed=/g)].length;
  }
  // 62 before this slice + the 34 fixed here.
  assert.ok(pressed >= 96, `expected >=96 aria-pressed uses, found ${pressed}`);
});

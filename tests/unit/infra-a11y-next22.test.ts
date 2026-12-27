import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next22 audit at f6927d2 (app/ + components/, excl. app/api; 138 files).
// Already-guarded classes re-checked and clean: heading-order skips (0),
// duplicate static ids in rendered markup (0; SVG template strings and
// mutually exclusive tab panels only), label htmlFor targets (0 missing),
// aria-controls targets (0 missing), tables (15/15 th scope="col", all
// named by aria-labelledby/aria-label/caption), number inputs (6/6
// inputMode), personal-data inputs needing autocomplete (none exist),
// outline-none without a focus class (0), cursor-pointer on
// non-interactive elements (0), colour-only status dots (0),
// aria-label on generic elements (0; sections/articles only, which take
// a name), nested interactive elements (0), skip link -> #main-content
// tabIndex={-1} (present).
// Genuine residuals:
// 1. Keyboard-scrollable regions. Only 2 of the 14 overflow-x-auto table
//    wrappers (PunjabCriminalLawsClient, StatuteTransitionSection) were
//    focusable named regions; the other 12 (admin plans, design-system,
//    Phase11-17 crosswalks, BilingualAudioParity, 2x PrecedentLibrary)
//    could not be scrolled by keyboard alone when the table is wider
//    than the viewport (WCAG 2.1.1; axe scrollable-region-focusable).
//    Fix reuses each table's existing heading/caption/label as the
//    region name (the 7 scrollable <pre> previews already complied),
//    so no new English copy is introduced for Sim's
//    PA/HI parity pass. The EditableDiagramStudio canvas is excluded:
//    its SVG is w-full, so it never actually scrolls, and it already
//    carries role="img" with a name.
// 2. Unnamed complementary landmarks. 3 of 8 <aside>s had no accessible
//    name (advanced-practice preview note, JudgmentsPortal official
//    links, StudyTime timer), indistinguishable from the labelled
//    DesktopSidebar complementary landmark on the same page. Fix names
//    two from their existing visible headings and marks the preview
//    note role="note", matching development-roadmap.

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

test('next22: every horizontally scrollable region is keyboard-focusable and named', () => {
  let checked = 0;
  for (const { file, src } of sources()) {
    for (const name of ['div', 'pre', 'section']) {
      for (const tag of openingTags(src, name)) {
        if (!tag.includes('overflow-x-auto')) continue;
        if (tag.includes('role="img"')) continue; // diagram canvas, see header
        checked += 1;
        assert.match(tag, /tabIndex=\{0\}/, `${file}: scrollable <${name}> must be tabIndex={0}: ${tag.slice(0, 160)}`);
        assert.match(tag, /role="region"/, `${file}: scrollable <${name}> must be role="region"`);
        assert.match(
          tag,
          /aria-(label|labelledby)=/,
          `${file}: scrollable <${name}> region must have an accessible name`,
        );
      }
    }
  }
  // 22 since next29 wrapped the Regenerated Document Index table.
  assert.equal(checked, 22, `expected 22 scrollable regions, found ${checked}`);
});

test('next22: every aside landmark is named or a note', () => {
  let checked = 0;
  for (const { file, src } of sources()) {
    for (const tag of openingTags(src, 'aside')) {
      checked += 1;
      assert.match(
        tag,
        /aria-(label|labelledby)=|role="note"/,
        `${file}: <aside> complementary landmark must be named (or role="note"): ${tag.slice(0, 160)}`,
      );
    }
  }
  assert.equal(checked, 8, `expected 8 asides, found ${checked}`);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next31: keyboard/AT operability residuals of composite widgets and
// scroll regions. Audit at c8b1e0b (185 tsx under app/+components/,
// excl. app/api), copy-free throughout (no new user-visible strings):
// - Clean, evidence in audit: heading order 0 file-local skips
//   (h1 46/h2 154/h3 153/h4 83/h5 30); all 21 <nav> labelled (the 2
//   unlabelled <aside> carry role="note"); 368 form controls all
//   labelled (htmlFor/wrapped/aria-label); 414 buttons + 244 links
//   all have an accessible name; 23 aria-expanded all carry
//   aria-controls with an existing target; the single aria-haspopup
//   (account menu) has expanded+controls; selector buttons/links
//   with active-state classes all expose aria-pressed/selected/
//   current; no aria-hidden on interactive elements; no positive
//   tabIndex; duplicate static ids are only alternate SVG strings,
//   a SourceLink prop and a ternary panel branch (never co-rendered);
//   dialogs/drawer trap focus + Escape + inert via useModalFocusTrap;
//   skip link focuses #main-content (tabIndex -1); reduced-motion,
//   forced-colors, prefers-contrast and the 24px target floor are
//   global in globals.css; viewport does not disable zoom.
// - Residual 1: all 24 role="tabpanel" panels lack tabIndex, so a
//   keyboard user tabbing out of a tablist lands on the first
//   focusable inside the panel (or past it entirely when the panel
//   is text-only, e.g. the LawComparison empty state and the phase
//   stage articles) instead of the panel itself. APG tabs pattern:
//   tabpanel is focusable (tabIndex={0}); the global
//   [tabindex]:focus-visible outline already styles it.
// - Residual 2: the single role="menu" (account menu) has no
//   accessible name; name it from its trigger button via
//   aria-labelledby (reuses the button's existing visible label).
// - Residual 3: of 16 boolean-toggle buttons, one disclosure lacks
//   state wiring: LegalDigestsBilingualClient showPrintable swaps
//   its label but exposes no aria-expanded/aria-controls, and the
//   printable <pre> region it toggles has no id to control.
// - Residual 4: of 37 overflow scroll containers, the
//   PrecedentGovernancePanel editorial-notices list is the only
//   text-only one (no focusable descendants; the rest contain
//   buttons/links/inputs, and text <pre> regions already carry
//   tabIndex={0} role="region"), so keyboard users cannot scroll
//   it (axe scrollable-region-focusable). Make it a labelled,
//   focusable region named by its existing heading.
// Residuals needing Sim copy / owner call (unchanged): target=_blank
// new-window warning (40 links, rel correct); worded character
// counters PA/HI; EditableDiagramStudio canvas label English-only.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (rel === 'app/api') continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const FILES = [...tsxFiles('app'), ...tsxFiles('components')];

// Brace/quote-aware JSX opening-tag scanner (arrow functions contain '>').
function openingTags(src: string): { name: string; tag: string }[] {
  const out: { name: string; tag: string }[] = [];
  for (const m of src.matchAll(/<([A-Za-z][\w.]*)\b/g)) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote: string | null = null;
    while (i < src.length) {
      const c = src[i];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth += 1;
      else if (c === '}') depth -= 1;
      else if (c === '>' && depth === 0) break;
      i += 1;
    }
    out.push({ name: m[1], tag: src.slice(m.index, i + 1) });
  }
  return out;
}

test('every tabpanel is keyboard-focusable and labelled by its tab', () => {
  const bad: string[] = [];
  let panels = 0;
  for (const rel of FILES) {
    for (const { tag } of openingTags(read(rel))) {
      if (!tag.includes('role="tabpanel"')) continue;
      panels += 1;
      if (!tag.includes('tabIndex={0}')) bad.push(`${rel}: tabpanel without tabIndex={0}`);
      if (!tag.includes('aria-labelledby')) bad.push(`${rel}: tabpanel without aria-labelledby`);
      if (!/\bid=/.test(tag)) bad.push(`${rel}: tabpanel without id`);
    }
  }
  assert.equal(panels, 24, 'tabpanel count drifted; re-audit');
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('the account menu is named by its trigger button', () => {
  let menus = 0;
  for (const rel of FILES) {
    for (const { tag } of openingTags(read(rel))) {
      if (tag.includes('role="menu"')) {
        menus += 1;
        assert.ok(
          tag.includes('aria-labelledby="clpa-account-button"'),
          `${rel}: role=menu must be named by its trigger`,
        );
      }
    }
  }
  assert.equal(menus, 1, 'menu count drifted; re-audit');
  const header = read('components/SiteHeader.tsx');
  assert.ok(header.includes('id="clpa-account-button"'), 'account button carries the referenced id');
  assert.ok(
    header.includes('aria-haspopup="menu"') && header.includes('aria-controls="clpa-account-menu"'),
    'trigger keeps haspopup/controls wiring',
  );
});

test('every boolean-toggle button exposes disclosure state', () => {
  const bad: string[] = [];
  let toggles = 0;
  for (const rel of FILES) {
    for (const { name, tag } of openingTags(read(rel))) {
      if (name !== 'button') continue;
      if (!/onClick=\{\(\) => set\w+\((!|\(?\w*\)? => !)/.test(tag)) continue;
      toggles += 1;
      if (!tag.includes('aria-expanded') && !tag.includes('aria-pressed')) {
        bad.push(`${rel}: toggle button without aria-expanded/aria-pressed: ${tag.slice(0, 160)}`);
      }
    }
  }
  assert.equal(toggles, 16, 'toggle button count drifted; re-audit');
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('printable digest disclosure controls its preview region', () => {
  const src = read('components/digests/LegalDigestsBilingualClient.tsx');
  assert.ok(src.includes('aria-expanded={showPrintable}'), 'disclosure exposes expanded state');
  assert.ok(
    src.includes('aria-controls="printable-legal-digest"'),
    'disclosure controls the preview region',
  );
  assert.ok(
    src.includes('<pre id="printable-legal-digest" tabIndex={0} role="region"'),
    'preview region carries the controlled id and stays keyboard-scrollable',
  );
});

test('text-only editorial notices scroll region is keyboard-focusable and labelled', () => {
  const src = read('components/admin/PrecedentGovernancePanel.tsx');
  assert.ok(
    src.includes('<h3 id="precedent-gov-notices-heading"'),
    'notices heading carries the referenced id',
  );
  assert.ok(
    src.includes(
      'tabIndex={0} role="region" aria-labelledby="precedent-gov-notices-heading"',
    ),
    'notices scroll region is focusable and named by its heading',
  );
});

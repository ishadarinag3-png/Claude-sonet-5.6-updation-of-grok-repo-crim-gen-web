import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// next19 audit at 35a11c8 (scope: globals.css / layout.tsx / AppShell):
//   (1) Visible focus: globals.css already outlines a/button/input/
//       select/textarea/summary/[tabindex] on :focus-visible (2px,
//       --focus-ring, offset 2px). Gap: [contenteditable] missing
//       (0 usages today; guard so a future editor is not focus-blind).
//   (2) Skip link: AppShell href="#main-content", onClick focuses
//       <main id="main-content" tabIndex={-1}>, visible on focus with
//       min-h-11. Correct — guarded, unchanged.
//   (3) html lang: layout renders lang="en" and the init script sets
//       document lang from ?lang / stored clpa_lang (pa/hi/en).
//       Correct — guarded, unchanged.
//   (4) forced-colors: 0 rules. 63 focus-visible:ring + 10 focus:ring
//       utilities rely on box-shadow, which forced-colors mode drops;
//       the outline fallback must use a system colour (Highlight) or
//       keyboard focus can vanish in Windows High Contrast.
//   (5) prefers-contrast: 0 rules. Muted ink / hairline borders /
//       2px focus ring are not strengthened for users who ask the OS
//       for more contrast.
//   (6) Target size: no CSS floor (min-height/min-block-size: 0 in
//       globals.css). Components mostly use min-h-11 (274 hits), but
//       residual small controls have no guarantee; WCAG 2.2 §2.5.8
//       (AA) floor is 24x24 CSS px. A 1.5rem min-block/inline floor
//       on button/summary/select/[role="button"] covers residuals
//       without touching inline text links (exempt) or the Roman
//       design (controls already >=24px are unaffected).

const css = () => readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf-8');
const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf-8');

/** Body of the first @media block whose prelude contains `needle`. */
function mediaBlock(source: string, needle: string): string {
  const start = source.indexOf(needle);
  assert.ok(start >= 0, `globals.css has a ${needle} block`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  assert.fail(`${needle} block is unbalanced`);
}

test('next19: focus-visible outline covers contenteditable too', () => {
  const rule = css().match(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/);
  assert.ok(rule, 'a :focus-visible rule exists');
  for (const sel of ['a:focus-visible', 'button:focus-visible', 'input:focus-visible',
    'select:focus-visible', 'textarea:focus-visible', 'summary:focus-visible',
    '[tabindex]:focus-visible', '[contenteditable]:focus-visible']) {
    assert.ok(rule[1].includes(sel), `focus rule includes ${sel}`);
  }
  assert.match(rule[2], /outline:\s*2px solid var\(--focus-ring\)/);
  assert.match(rule[2], /outline-offset:\s*2px/);
});

test('next19: skip link targets the main landmark and shows on focus', () => {
  const shell = read('components', 'AppShell.tsx');
  assert.match(shell, /href="#main-content"/);
  assert.match(shell, /getElementById\('main-content'\)\?\.focus\(\)/);
  assert.match(shell, /<main id="main-content" tabIndex=\{-1\}/);
  assert.match(shell, /sr-only focus:not-sr-only/);
  assert.match(shell, /focus:min-h-11/, 'skip link itself meets target size');
});

test('next19: document lang defaults to en and follows stored language', () => {
  const layout = read('app', 'layout.tsx');
  assert.match(layout, /<html\s+lang="en"/);
  assert.match(layout, /r\.lang=\(l==='pa'\|\|l==='hi'\)\?l:'en'/);
});

test('next19: forced-colors keeps a system-colour focus indicator', () => {
  const block = mediaBlock(css(), '@media (forced-colors: active)');
  // Box-shadow rings are dropped in forced-colors; outline must remain.
  assert.match(block, /:focus-visible[^{}]*\{[^}]*outline:\s*2px solid Highlight/);
  assert.match(block, /outline-offset:\s*2px/);
  // Links/buttons keep system colours rather than author colours.
  assert.match(block, /a\s*\{[^}]*color:\s*LinkText/);
  assert.match(block, /button[^{}]*\{[^}]*color:\s*ButtonText/);
});

test('next19: prefers-contrast strengthens ink, borders and focus', () => {
  const block = mediaBlock(css(), '@media (prefers-contrast: more)');
  assert.match(block, /--ink-muted:/, 'muted ink strengthened');
  assert.match(block, /--border-hairline:/, 'hairline border strengthened');
  assert.match(block, /:focus-visible[^{}]*\{[^}]*outline-width:\s*3px/);
});

test('next19: CSS target-size floor of 24px for standalone controls', () => {
  const source = css();
  const rule = source.match(/button,\s*summary,\s*select,\s*\[role="button"\]\s*\{([^}]*)\}/);
  assert.ok(rule, 'target-size rule for button/summary/select/[role=button]');
  assert.match(rule[1], /min-block-size:\s*1\.5rem/);
  assert.match(rule[1], /min-inline-size:\s*1\.5rem/);
});

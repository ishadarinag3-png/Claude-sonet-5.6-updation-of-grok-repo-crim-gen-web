import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Residual-class audit of app/ + components/ at de60b30 (after next17).
// Scripted scan, 137 .tsx files:
//   (1) Images: 0 raw <img>; 5 next/image <Image>, all with alt
//       (already guarded by next17). No defect.
//   (2) aria-hidden on a/button/input/select/textarea/Link: 0
//       (already guarded by next17). No defect.
//   (3) Skip link: AppShell href="#main-content", onClick focuses
//       <main id="main-content" tabIndex={-1}> in the same shell.
//       Target correct, no defect.
//   (4) outline-none: 50 class strings, 49 pair it with a
//       focus/focus-visible ring replacement in the same string;
//       the remaining 1 is the <main tabIndex={-1}> landmark itself
//       (programmatic skip-link target, not a tab stop), and
//       globals.css :focus-visible outlines cover interactive
//       elements. No defect.
//   (5) Live regions: 8 aria-live="polite" + 74 role="status"/
//       "alert" usages; the few plain "Loading…" fallbacks are
//       route-level Suspense text replaced on mount. No single
//       large defect class.
//   (6) lang: 215 lang attributes; document lang follows the
//       selected language (layout init script + AcademyProvider).
//       Residual other-language inline labels remain a Sim PA/HI
//       parity item, not a single mechanical class.
//   (7) prefers-reduced-motion is the genuine large residual:
//       globals.css honoured it only for smooth scrolling and the
//       Lady Justice scales animation, while 64 files use Tailwind
//       motion utilities (172 transition-colors, 10
//       transition-opacity, 6 transition-all, 1 transition-transform,
//       8 animate-pulse, 5 animate-spin) with 0 motion-reduce:
//       variants anywhere. That also broke the Settings promise
//       (lib/i18n reducedMotionBody: "animation is automatically
//       disabled"). Fix: one universal reduced-motion rule in
//       globals.css neutralising animation/transition durations
//       (!important is required — Tailwind utilities out-specify
//       the universal selector). No component relies on
//       transitionend/animationend, so nothing waits on motion.
//       Non-reduced-motion rendering is unchanged (Roman design,
//       content and languages preserved); loading spinners stop
//       spinning but their adjacent role="status" text remains.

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

/** Extract the body of the @media (prefers-reduced-motion: reduce) block. */
function reducedMotionBlock(css: string): string {
  const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(start >= 0, 'globals.css has a prefers-reduced-motion block');
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  assert.fail('prefers-reduced-motion block is unbalanced');
}

test('next18: reduced-motion block neutralises all animation and transition', () => {
  const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf-8');
  const block = reducedMotionBlock(css);

  // Pre-existing honoured preferences stay.
  assert.match(block, /scroll-behavior:\s*auto/, 'smooth scrolling disabled');
  assert.match(block, /\.scales-beam-animated/, 'scales animation still paused');

  // Universal rule covering elements and pseudo-elements.
  const universal = block.match(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{([^}]*)\}/);
  assert.ok(universal, 'universal *, *::before, *::after rule inside reduced-motion block');
  const decls = universal[1];

  // Animation: near-zero duration, single iteration, no delay — and
  // !important so Tailwind animate-* utilities cannot out-specify it.
  assert.match(decls, /animation-duration:\s*0\.01ms\s*!important/);
  assert.match(decls, /animation-iteration-count:\s*1\s*!important/);
  assert.match(decls, /animation-delay:\s*0(?:ms|s)?\s*!important/);

  // Transition: near-zero duration, no delay, !important for the
  // same specificity reason (transition-* utilities).
  assert.match(decls, /transition-duration:\s*0\.01ms\s*!important/);
  assert.match(decls, /transition-delay:\s*0(?:ms|s)?\s*!important/);
});

test('next18: motion utilities exist, so the global rule is load-bearing', () => {
  let animate = 0;
  let transition = 0;
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf-8');
    animate += (src.match(/\banimate-(?:spin|pulse|bounce|ping)\b/g) ?? []).length;
    transition += (src.match(/\btransition-[a-z]+\b/g) ?? []).length;
  }
  // Census at de60b30: 13 animate-*, 190 transition-*. If these ever
  // reach zero the global rule can be revisited; until then it must
  // stay (guarded above).
  assert.ok(animate > 0, `expected animate-* utilities, found ${animate}`);
  assert.ok(transition > 0, `expected transition-* utilities, found ${transition}`);
});

test('next18: Settings reduced-motion promise matches the CSS behaviour', () => {
  const strings = readFileSync(join(process.cwd(), 'lib', 'i18n', 'ui-strings.ts'), 'utf-8');
  assert.ok(
    strings.includes('animation is automatically disabled'),
    'reducedMotionBody promise present; the globals.css rule above is what makes it true',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next32: residual audit at 8bda902 (189 tsx under app/+components/,
// excl. app/api), copy-free (no new user-visible or aria-label text).
// Audited clean, no change: heading order (0 file-local skips, panel
// headingLevel props); landmarks (1 main in AppShell, banner/contentinfo
// single, nested header/footer scoped, all 21 nav labelled, aria-current
// on SiteHeader/DesktopSidebar/MobileNavigation/breadcrumbs); skip link
// target #main-content tabIndex -1; focus-visible global outline (the
// only outline-none without replacement is that skip target); form
// autocomplete (no email/tel/password inputs exist; search/url carry
// autoComplete=off + inputMode, number inputs inputMode); list/table
// semantics (ul/ol/dl children valid, 15 tables all aria-labelled or
// captioned, 72 th all scoped); button-vs-link (no href-less anchors,
// no href="#", no div/span onClick outside dialog backdrops, all
// buttons typed); aria-expanded/controls + describedby/labelledby/
// htmlFor static targets resolve; duplicate static ids only alternate
// SVG strings / ternary panel branch; no title-only labels; touch
// targets (global 24px floor, min-h-11 nav) except the 2 pill links
// fixed below.
// Fixes:
// 1. Dark-mode contrast: --accent-burgundy (#9E3E52, 2.61:1 on Roman
//    Charcoal) and --accent-navy (#2D466E, 1.77:1) were used as text/
//    icon/focus-ring colours (412+23 text, 37+3 ring, 3 accent-primary
//    text, 1 decoration) while also serving as button backgrounds
//    (white-on-accent passes), so one token cannot pass both ways.
//    New --accent-burgundy-ink / --accent-navy-ink tokens equal the
//    base accents in light/reading (zero light change) and pass AA
//    on every dark surface; text/ring/decoration usages moved over.
//    Borders/backgrounds/accent-color keep base tokens (border
//    contrast in dark is a Sim design call, see residuals).
// 2. Placeholder text fell back to Tailwind preflight 50%-opacity
//    currentColor; placeholders carry example formats, so pin them
//    to --ink-muted (AA on all surfaces) at full opacity.
// 3. Sticky header / fixed mobile bottom nav could obscure anchor
//    targets without scroll-mt (course phase anchors,
//    #continue-learning) and sequentially focused elements
//    (WCAG 2.4.11): html scroll-padding-top 6rem, bottom 5rem <lg.
// 4. Radio/checkbox groups without group semantics: LessonDetail and
//    Phase13 MCQ questions were bare <p> over radio options (sibling
//    phase panels use fieldset/legend), and the JudgmentsPortal
//    alert Courts/Topics checkbox groups had unassociated <p> labels.
//    Converted to fieldset/legend reusing the existing text verbatim.
// 5. The only two forms containing type="search" (AiChamber semantic
//    search, FinalPhaseLabs record search) had no search landmark.
// 6. Two LegalDigests pill links (text-[11px] py-0.5, ~21px tall)
//    were under the 24px target floor that buttons already get.
// Residuals needing Sim copy/design (unchanged): dark-mode accent
// border/accent-color contrast (324 burgundy + 41 navy borders at
// 2.61/1.77:1 vs dark surfaces; brightening changes the Roman dark
// design); target=_blank new-window warning; worded PA/HI counters;
// hairline input borders below 3:1 non-text contrast (design token).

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
const SRC = new Map(FILES.map((f) => [f, read(f)]));
const ALL = [...SRC.values()].join('\n');
const CSS = read('app/globals.css');

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Token blocks: :root (light), .dark, .reading-mode, in file order.
// Later prefers-contrast overrides of --ink-muted only raise contrast.
function tokenBlocks(name: string): string[] {
  return [...CSS.matchAll(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`, 'g'))]
    .map((m) => m[1])
    .slice(0, 3);
}

const SURFACES = ['--bg-canvas', '--bg-surface', '--bg-subtle', '--bg-elevated', '--bg-paper'];

test('ink tokens defined in all three themes and pass AA on every surface', () => {
  for (const ink of ['--accent-burgundy-ink', '--accent-navy-ink']) {
    const values = tokenBlocks(ink);
    assert.equal(values.length, 3, `${ink} must be defined for light, dark and reading`);
    values.forEach((value, theme) => {
      for (const surface of SURFACES) {
        const bg = tokenBlocks(surface)[theme];
        assert.ok(
          contrast(value, bg) >= 4.5,
          `${ink} ${value} on ${surface} ${bg} (theme ${theme}) is ${contrast(value, bg).toFixed(2)}:1`,
        );
      }
    });
  }
});

test('light/reading ink equals base accent (zero light-mode change); dark base accent indeed fails as text', () => {
  assert.equal(tokenBlocks('--accent-burgundy-ink')[0], tokenBlocks('--accent-burgundy')[0]);
  assert.equal(tokenBlocks('--accent-navy-ink')[0], tokenBlocks('--accent-navy')[0]);
  assert.equal(tokenBlocks('--accent-burgundy-ink')[2], tokenBlocks('--accent-burgundy')[2]);
  assert.equal(tokenBlocks('--accent-navy-ink')[2], tokenBlocks('--accent-navy')[2]);
  const darkSurface = tokenBlocks('--bg-surface')[1];
  assert.ok(contrast(tokenBlocks('--accent-burgundy')[1], darkSurface) < 3);
  assert.ok(contrast(tokenBlocks('--accent-navy')[1], darkSurface) < 3);
  // White text on the base accents (their background role) still passes.
  assert.ok(contrast('#FFFFFF', tokenBlocks('--accent-burgundy')[1]) >= 4.5);
  assert.ok(contrast('#FFFFFF', tokenBlocks('--accent-navy')[1]) >= 4.5);
});

test('no text/ring/decoration usage of base accent tokens remains', () => {
  for (const banned of [
    'text-[var(--accent-burgundy)]',
    'text-[var(--accent-navy)]',
    'text-[var(--accent-primary)]',
    'ring-[var(--accent-burgundy)]',
    'ring-[var(--accent-navy)]',
    'decoration-[var(--accent-burgundy)]',
  ]) {
    assert.equal(ALL.split(banned).length - 1, 0, banned);
  }
  assert.ok((ALL.match(/text-\[var\(--accent-burgundy-ink\)\]/g) ?? []).length >= 412);
  assert.ok((ALL.match(/text-\[var\(--accent-navy-ink\)\]/g) ?? []).length >= 23);
  assert.ok((ALL.match(/ring-\[var\(--accent-burgundy-ink\)\]/g) ?? []).length >= 37);
  // Background/border roles keep the base tokens.
  assert.ok(ALL.includes('bg-[var(--accent-burgundy)]'));
  assert.ok(ALL.includes('border-[var(--accent-burgundy)]'));
});

test('placeholder pinned to AA muted ink; scroll padding clears sticky chrome', () => {
  assert.match(CSS, /::placeholder\s*\{\s*color:\s*var\(--ink-muted\);\s*opacity:\s*1;/);
  assert.match(CSS, /scroll-padding-top:\s*6rem;/);
  assert.match(CSS, /@media \(max-width: 1023px\)\s*\{\s*html\s*\{\s*scroll-padding-bottom:\s*5rem;/);
  // --ink-muted itself passes AA on every surface in every theme.
  tokenBlocks('--ink-muted').forEach((value, theme) => {
    for (const surface of SURFACES) {
      assert.ok(contrast(value, tokenBlocks(surface)[theme]) >= 4.5);
    }
  });
});

test('MCQ and checkbox groups use fieldset/legend with existing text', () => {
  const lesson = SRC.get('components/LessonDetailClient.tsx') ?? '';
  assert.match(lesson, /<fieldset[\s\S]*?<legend[^>]*>\s*\{qIdx \+ 1\}\. \{q\.question\}/);
  const phase13 = SRC.get('components/courses/Phase13MedicalForensicRecordsPanel.tsx') ?? '';
  assert.match(phase13, /<fieldset className="space-y-2 min-w-0">\s*<legend[^>]*>\s*\{qi \+ 1\}/);
  const portal = SRC.get('components/JudgmentsPortalClient.tsx') ?? '';
  assert.match(portal, /<legend[^>]*>Courts<\/legend>/);
  assert.match(portal, /<legend[^>]*>Topics<\/legend>/);
  // Every native radio group file now has fieldset or radiogroup semantics.
  for (const [file, src] of SRC) {
    if (src.includes('type="radio"')) {
      assert.ok(
        src.includes('<fieldset') || src.includes('radiogroup'),
        `${file} has radios without group semantics`,
      );
    }
  }
});

test('search forms expose the search landmark; pill links meet target floor', () => {
  assert.equal((ALL.match(/<form[^>]*role="search"/g) ?? []).length, 2);
  const digests = SRC.get('components/digests/LegalDigestsBilingualClient.tsx') ?? '';
  assert.equal((digests.match(/min-h-6[^"]*text-\[11px\][^"]*py-0\.5/g) ?? []).length, 2);
});

test('audited-clean invariants hold', () => {
  // All nav landmarks labelled; aria-current on the three chrome navs.
  for (const [file, src] of SRC) {
    for (const m of src.matchAll(/<nav\b[^>]*>/g)) {
      assert.ok(/aria-label/.test(m[0]), `${file}: unlabelled nav`);
    }
  }
  for (const file of [
    'components/SiteHeader.tsx',
    'components/DesktopSidebar.tsx',
    'components/MobileNavigation.tsx',
  ]) {
    assert.ok((SRC.get(file) ?? '').includes('aria-current'), file);
  }
  // Tables named (aria-label/labelledby or caption), th scoped.
  for (const [file, src] of SRC) {
    for (const m of src.matchAll(/<table\b[^>]*>/g)) {
      assert.ok(
        /aria-label/.test(m[0]) || src.includes('<caption'),
        `${file}: unnamed table`,
      );
    }
    for (const m of src.matchAll(/<th\b[^>]*>/g)) {
      assert.ok(m[0].includes('scope='), `${file}: th without scope`);
    }
  }
  // No href-less or bare-# anchors; single main landmark in AppShell.
  assert.equal((ALL.match(/href="#"/g) ?? []).length, 0);
  assert.equal((ALL.match(/<main\b/g) ?? []).length, 2); // AppShell + global-error
  assert.ok((SRC.get('components/AppShell.tsx') ?? '').includes('id="main-content"'));
});

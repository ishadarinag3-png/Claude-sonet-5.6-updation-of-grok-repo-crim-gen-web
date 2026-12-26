import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next20 audit at c55462c (app/ + components/, excl. app/api; 145 files):
//   img/Image: 5, all with alt; 4 descriptive (trilingual strings or
//     literal), 1 defect — course-card alt={course.title} duplicated
//     the adjacent <h3> link text verbatim (English even in pa/hi)
//     for cycling decorative artwork. Decorative => alt="".
//   aria-live: 8, all "polite", 0 assertive. 1 defect —
//     RevenuePreview put aria-live on the container wrapping the
//     reorder <button>s, so the whole interactive index is a live
//     region. Live region must be the status text only. LoadingState
//     likewise wrapped skeleton blocks; skeletons are decorative.
//   roles: 218 role= occurrences incl. CSS selectors/strings
//     (group 40, status 39, alert 34, tab* 58, region 14, note 12,
//     menu 1 with 4 menuitem elements, img 2, dialog 2,
//     radiogroup/progressbar 2, presentation/radio 1); 0 redundant
//     (button role=button etc). 1 defect — account role="menu"
//     owned static name/email <p>s; menu may only own
//     menuitem/group/separator, so that text is not exposed.
//     Identity text moves outside the menu element.
//   lang: 178 lang= attributes; document lang follows selection
//     (next19). Residual inline other-language labels remain a
//     Sim PA/HI parity item, no mechanical defect fixed here.
//   focus-visible: globals.css unlayered :focus-visible outline
//     beats Tailwind's layered focus:outline-none utilities, so
//     the 23 input focus:outline-none+focus:border strings still
//     get the 2px outline. No defect (guarded next19).
//   skip link: #main-content target exists (AppShell main);
//     all 24 literal href="#…" anchors resolve to a literal id.
//   aria-hidden: 538, 0 on a/button/input/select/textarea/Link.
//   tabindex: 39 tabIndex, 0 positive (0/-1/roving only).
//   title: 21 title=; 2 defects — collapsed DesktopSidebar links
//     rendered icon-only (aria-hidden icon, label not rendered)
//     with title as the sole name source. title is not a reliable
//     accessible name; aria-label required when collapsed.

const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf-8');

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
const allSrc = () =>
  [...tsxFiles('app'), ...tsxFiles('components')].map((f) => [f, read(f)] as const);

test('next20: collapsed sidebar links have an aria-label, not title alone', () => {
  const src = read('components', 'DesktopSidebar.tsx');
  assert.match(src, /aria-label=\{sidebarCollapsed \? item\.label : undefined\}/);
  assert.match(
    src,
    /aria-label=\{sidebarCollapsed \? strings\.chrome\.ownerAdminStudio : undefined\}/,
  );
});

test('next20: decorative course-card artwork does not duplicate the heading as alt', () => {
  const src = read('components', 'home', 'PracticeDirectoriesSection.tsx');
  assert.doesNotMatch(src, /alt=\{course\.title\}/);
  assert.match(src, /<Image\s+src=\{imgAsset\}\s+alt=""/);
});

test('next20: account menu owns only menuitems; identity text is outside role=menu', () => {
  const src = read('components', 'SiteHeader.tsx');
  const menuStart = src.indexOf('role="menu"');
  assert.ok(menuStart >= 0, 'account menu exists');
  const menuChunk = src.slice(menuStart, src.indexOf('</div>', src.indexOf('signOut', menuStart)));
  assert.doesNotMatch(menuChunk, /<p[\s>]/, 'no static <p> inside role=menu');
  assert.match(menuChunk, /role="menuitem"/);
  // Identity text still rendered in the popup, before the menu.
  assert.ok(src.indexOf('user.email') < menuStart, 'email shown outside/above menu');
});

test('next20: live regions wrap status text only, never interactive controls', () => {
  const rev = read('components', 'development', 'RevenuePreview.tsx');
  assert.doesNotMatch(rev, /<div className="space-y-2" aria-live="polite">/);
  assert.match(rev, /<p className="sr-only" aria-live="polite">/);
  const states = read('components', 'ui', 'States.tsx');
  assert.doesNotMatch(states, /<div aria-busy="true" aria-live="polite"/);
  assert.match(states, /<p aria-live="polite"[^>]*>\{text\}<\/p>/);
  assert.match(states, /aria-hidden="true"\s*\n?\s*className="h-24/, 'skeletons decorative');
});

test('next20 guard: no positive tabindex, no aria-hidden focusable, no assertive live', () => {
  for (const [file, src] of allSrc()) {
    assert.doesNotMatch(src, /tabIndex=\{\s*[1-9]\d*\s*\}/, `${file}: positive tabIndex`);
    assert.doesNotMatch(src, /aria-live="assertive"/, `${file}: assertive live region`);
    assert.doesNotMatch(
      src,
      /<(?:a|button|input|select|textarea|Link)\b[^>]*aria-hidden/,
      `${file}: aria-hidden on focusable`,
    );
    assert.doesNotMatch(
      src,
      /<(button|nav|main|ul|ol|li|table|form)\b[^>]*role="(button|navigation|main|list|listitem|table|form)"/,
      `${file}: redundant role`,
    );
  }
});

test('next20 guard: every Image has alt and every literal anchor target exists', () => {
  const files = allSrc();
  const ids = new Set<string>();
  for (const [, src] of files)
    for (const m of src.matchAll(/id="([^"]+)"/g)) ids.add(m[1]);
  for (const [file, src] of files) {
    for (const m of src.matchAll(/<Image\b[^>]*?(?:\/>|>)/g))
      assert.match(m[0], /\balt=/, `${file}: Image without alt`);
    for (const m of src.matchAll(/href="#([^"]+)"/g))
      assert.ok(ids.has(m[1]), `${file}: anchor #${m[1]} has no literal id target`);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('no root loading boundary (soft-404 guard); leaf boundary gives instant language-aware fallback', () => {
  // A root loading.tsx streams a 200 shell before descendant pages
  // resolve, turning dynamic notFound() routes into soft-404s
  // (audit P1, 2026-12-27). It must not return; leaf segments
  // without notFound() descendants carry the boundary instead.
  assert.ok(!existsSync(new URL('../../app/loading.tsx', import.meta.url)), 'app/loading.tsx must not exist (soft-404)');
  assert.ok(existsSync(new URL('../../app/practice-lab/loading.tsx', import.meta.url)), 'app/practice-lab/loading.tsx missing');
  const loading = read('app/practice-lab/loading.tsx');
  // Reuse the existing Roman LoadingState (aria-busy/live, EN/PA/HI strings
  // via AcademyProvider in the root layout) instead of new chrome/copy.
  assert.match(loading, /LoadingState/);
  assert.match(loading, /from '@\/components\/ui\/States'/);
  assert.ok(!/ssr:\s*false/.test(loading));
});

test('below-fold home EvidenceSpotlight section is code-split like its siblings', () => {
  const home = read('components/HomeWorkbenchClient.tsx');
  assert.ok(!/^import \{ EvidenceSpotlightSection \}/m.test(home), 'eager EvidenceSpotlight import');
  assert.match(home, /const EvidenceSpotlightSection = dynamic\(/);
  assert.match(home, /import\('@\/components\/home\/EvidenceSpotlightSection'\)/);
  // SSR stays on: content remains in HTML, only the JS chunk is deferred.
  const block = home.slice(home.indexOf('const EvidenceSpotlightSection'));
  assert.ok(!/ssr:\s*false/.test(block.slice(0, 300)));
});

test('lesson ReportErrorPanel (bottom-of-page) is code-split, SSR preserved', () => {
  const lesson = read('components/LessonDetailClient.tsx');
  assert.ok(!/^import \{ ReportErrorPanel \}/m.test(lesson), 'eager ReportErrorPanel import');
  assert.match(lesson, /const ReportErrorPanel = dynamic\(/);
  assert.match(lesson, /import\('@\/components\/phase07\/ReportErrorPanel'\)/);
  const block = lesson.slice(lesson.indexOf('const ReportErrorPanel'));
  assert.ok(!/ssr:\s*false/.test(block.slice(0, 300)));
});

test('Lady Justice priority preload only where above the fold', () => {
  const art = read('components/LadyJusticeArtwork.tsx');
  // Priority is prop-gated, defaulting to the hero behaviour.
  assert.match(art, /priority = true/);
  assert.match(art, /priority=\{priority\}/);
  // Design-system specimen sits in section 05, far below the fold: no preload.
  const ds = read('app/design-system/page.tsx');
  assert.match(ds, /<LadyJusticeArtworkLazy priority=\{false\} \/>/);
  // Hero and roadmap header keep the default priority preload.
  assert.match(read('components/home/HeroSection.tsx'), /<LadyJusticeArtwork \/>/);
  assert.match(read('app/development-roadmap/page.tsx'), /<LadyJusticeArtworkLazy \/>/);
});

test('every next/image declares sizes and no raw img tags bypass the optimizer', () => {
  const walk = (dir: string): string[] =>
    readdirSync(new URL('../../' + dir, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : [],
    );
  let images = 0;
  for (const file of [...walk('app'), ...walk('components')]) {
    const src = read(file);
    assert.ok(!/<img[\s>]/.test(src), `${file}: raw <img> bypasses next/image`);
    for (const m of src.matchAll(/<Image\b[\s\S]*?\/>/g)) {
      images += 1;
      assert.match(m[0], /sizes=/, `${file}: Image without sizes`);
      assert.match(m[0], /alt=/, `${file}: Image without alt`);
    }
  }
  assert.ok(images >= 5, `expected >=5 Image usages, saw ${images}`);
});

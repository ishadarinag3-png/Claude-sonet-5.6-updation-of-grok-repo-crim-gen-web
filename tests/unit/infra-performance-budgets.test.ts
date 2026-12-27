import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('root provider does not statically import Firebase into every guest route', () => {
  const provider = read('components/AcademyProvider.tsx');
  // Type-only imports are erased; value imports would pull Auth+Firestore
  // (~400 kB raw) into the First Load JS of every route via the root layout.
  assert.ok(!/^import \{[^}]*\} from 'firebase\//m.test(provider), 'static firebase value import');
  assert.ok(!/^import \{[^}]*\} from '@\/lib\/firebase'/m.test(provider), 'static lib/firebase import');
  assert.match(provider, /import\('@\/lib\/academy-firebase-client'\)/);
  const client = read('lib/academy-firebase-client.ts');
  assert.match(client, /from 'firebase\/auth'/);
  assert.match(client, /from 'firebase\/firestore'/);
  // Guest first paint must not wait on Firebase: subscription starts on idle
  // (bounded), while explicit sign-in loads it on demand.
  assert.match(provider, /requestIdleCallback/);
  assert.match(provider, /getFirebaseClient\(\)/);
});

test('image optimizer serves modern formats and lucide imports are optimized', () => {
  const config = read('next.config.ts');
  assert.match(config, /formats:\s*\['image\/avif',\s*'image\/webp'\]/);
  assert.match(config, /optimizePackageImports:\s*\['lucide-react'\]/);
});

test('below-fold grouped search prototype is code-split from judgment-search', () => {
  // perf8: the split moved from the Server Component page (dynamic
  // there preloads and still counts in First Load) into the tiny
  // client wrapper, alongside the main search client.
  const page = read('app/judgment-search/page.tsx');
  assert.ok(!/^import \{ GroupedSearchPrototype \}/m.test(page));
  assert.ok(!page.includes("import('@/components/research/GroupedSearchPrototype')"));
  const wrapper = read('components/research/JudgmentSearchLazy.tsx');
  assert.match(wrapper, /next\/dynamic/);
  assert.ok(wrapper.includes("import('@/components/research/GroupedSearchPrototype')"));
  assert.ok(!/^import \{ GroupedSearchPrototype \}/m.test(wrapper));
});

test('route bundle budgets exist, cover guest routes and gate CI after build', () => {
  assert.ok(existsSync(new URL('../../scripts/check-route-budgets.mjs', import.meta.url)));
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ['/page', '/pricing/page', '/judgments/page', '/courses/page', '/judgment-search/page', '/daily-judgments/page']) {
    assert.ok(script.includes(`'${route}'`), route);
  }
  // Ratchet: budgets must stay near measured values, not the old
  // static-Firestore ceilings (430/365/375). Ceilings recalibrated at
  // 55e0c7a (perf5): ui-strings grew 93,009 -> 235,817 bytes with the
  // trilingual chrome localisation after the lazy-Firestore baselines
  // (judgments 233, courses 168, daily-judgments 178 gzip kB), so the
  // measured values are now 275/202/212 and budgets measured + ~5%.
  for (const [route, ceiling] of [['/judgments/page', 289], ['/courses/page', 213], ['/daily-judgments/page', 223]] as const) {
    const m = script.match(new RegExp(`'${route}': (\\d+)`));
    assert.ok(m && Number(m[1]) <= ceiling, `${route} budget ${m?.[1]} > ${ceiling}`);
  }
  assert.match(script, /app-build-manifest\.json/);
  assert.match(script, /gzip/);
  const ci = read('.github/workflows/clpav4-quality.yml');
  const buildAt = ci.indexOf('bun run build');
  const budgetAt = ci.indexOf('check-route-budgets');
  assert.ok(buildAt >= 0 && budgetAt > buildAt, 'budget gate runs after production build');
});

test('judgments/courses/daily guest components lazy-load Firestore', () => {
  for (const file of [
    'components/JudgmentsPortalClient.tsx',
    'components/CoursesDirectoryClient.tsx',
    'components/PublicCourtStatusDesk.tsx',
  ]) {
    const src = read(file);
    assert.ok(!/^import \{[^}]*\} from 'firebase\//m.test(src), `${file} static firebase value import`);
    assert.ok(!/^import \{[^}]*\} from '@\/lib\/firebase'/m.test(src), `${file} static lib/firebase import`);
    assert.ok(!/^import \{[^}]*\} from '@\/lib\/read-pages'/m.test(src), `${file} static read-pages import`);
    assert.match(src, /import\('@\/lib\/public-firestore-client'\)/, `${file} lazy public firestore client`);
  }
  const client = read('lib/public-firestore-client.ts');
  assert.match(client, /from 'firebase\/firestore'/);
  assert.match(client, /readPages/);
});

test('lesson/precedents/practice-lab components lazy-load Firestore and routes are budgeted', () => {
  for (const file of [
    'components/LessonDetailClient.tsx',
    'components/CourseOverviewClient.tsx',
    'components/precedents/PrecedentLibraryClient.tsx',
    'components/practice-lab/usePracticeBranch.ts',
    'components/phase07/ReportErrorPanel.tsx',
  ]) {
    const src = read(file);
    assert.ok(!/^import \{[^}]*\} from 'firebase\//m.test(src), `${file} static firebase value import`);
    assert.ok(!/^import \{[^}]*\} from '@\/lib\/firebase'/m.test(src), `${file} static lib/firebase import`);
    assert.match(src, /import\('@\/lib\/public-firestore-client'\)/, `${file} lazy public firestore client`);
  }
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ['/courses/[courseSlug]/page', '/courses/[courseSlug]/[lessonSlug]/page', '/precedents/page', '/practice-lab/page']) {
    assert.ok(script.includes(`'${route}'`), route);
  }
});

test('judgment detail, notebook and home workbench sections lazy-load Firestore', () => {
  // Residual static Firestore after perf slices 1-2: /judgments/[slug] is a
  // guest route whose bundled archive renders first; /notebook reads only
  // after auth; the three home sections are next/dynamic chunks but SSR-on,
  // so their static Firestore import was preloaded with the home page even
  // though every use is a mount effect or a save-to-notebook click.
  for (const file of [
    'components/JudgmentDetailClient.tsx',
    'components/notebook/NotebookClient.tsx',
    'components/AiChamberSection.tsx',
    'components/CriminalRoadmapSection.tsx',
    'components/DraftingLabSection.tsx',
  ]) {
    const src = read(file);
    assert.ok(!/^import \{[^}]*\} from 'firebase\//m.test(src), `${file} static firebase value import`);
    assert.ok(!/^import \{[^}]*\} from '@\/lib\/firebase'/m.test(src), `${file} static lib/firebase import`);
    assert.match(src, /import\('@\/lib\/public-firestore-client'\)/, `${file} lazy public firestore client`);
  }
  // Notebook deletes notes/cards, so the shared lazy client must expose it.
  const client = read('lib/public-firestore-client.ts');
  assert.match(client, /\bdeleteDoc\b/);
});

test('criminal roadmap imports the slim roadmap-data module, not legal-data', () => {
  const src = read('components/CriminalRoadmapSection.tsx');
  assert.match(src, /from '@\/lib\/roadmap-data'/);
  assert.ok(!/from '@\/lib\/legal-data'/.test(src), 'legal-data graph in home roadmap chunk');
});

test('every next/image declares sizes and only LadyJustice may use priority', () => {
  const walk = (dir: string): string[] =>
    readdirSync(new URL('../../' + dir, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : [],
    );
  for (const file of [...walk('components'), ...walk('app')]) {
    const src = read(file);
    for (const tag of src.match(/<Image\b[\s\S]*?\/>/g) ?? []) {
      assert.match(tag, /\bsizes=/, `${file} Image without sizes: ${tag.slice(0, 80)}`);
      if (file !== 'components/LadyJusticeArtwork.tsx') {
        assert.ok(!/\bpriority\b/.test(tag), `${file} non-hero Image with priority`);
      }
    }
  }
});

test('home reference sections import slim home-reference-data, not legal-data', () => {
  // lib/legal-data deep-freezes every catalogue at module top level, which
  // defeats tree-shaking: a named import there drags ACADEMY_COURSES and the
  // curriculum-phase03 graph into the importing chunk. The statute table,
  // glossary and drafting templates therefore live in a slim module (the
  // roadmap-data pattern); legal-data re-exports them for existing importers.
  for (const file of [
    'components/home/TerminologyOfDaySection.tsx',
    'components/home/StatuteTransitionSection.tsx',
    'components/DraftingLabSection.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /from '@\/lib\/home-reference-data'/, file);
    assert.ok(!/from '@\/lib\/legal-data'/.test(src), `${file} legal-data graph in home chunk`);
  }
  const slim = read('lib/home-reference-data.ts');
  for (const name of ['STATUTE_TRANSITION_TABLE', 'PUNJAB_COURT_GLOSSARY', 'DRAFTING_TEMPLATES']) {
    assert.match(slim, new RegExp(`export const ${name}`), name);
    assert.match(slim, new RegExp(`deepFreezeCatalogue\\(${name}\\)`), `${name} stays deep-frozen`);
  }
  assert.ok(!/ACADEMY_COURSES|curriculum-phase03/.test(slim), 'slim module must not pull the course corpus');
  assert.match(read('lib/legal-data.ts'), /from '\.\/home-reference-data'/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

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
  const page = read('app/judgment-search/page.tsx');
  assert.match(page, /next\/dynamic/);
  assert.ok(!/^import \{ GroupedSearchPrototype \}/m.test(page));
});

test('route bundle budgets exist, cover guest routes and gate CI after build', () => {
  assert.ok(existsSync(new URL('../../scripts/check-route-budgets.mjs', import.meta.url)));
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ['/page', '/pricing/page', '/judgments/page', '/courses/page', '/judgment-search/page', '/daily-judgments/page']) {
    assert.ok(script.includes(`'${route}'`), route);
  }
  // Ratchet: budgets must stay near the lazy-Firestore measurements
  // (judgments 233, courses 168, daily-judgments 178 gzip kB), not the
  // old static-Firestore ceilings (430/365/375).
  for (const [route, ceiling] of [['/judgments/page', 250], ['/courses/page', 180], ['/daily-judgments/page', 190]] as const) {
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

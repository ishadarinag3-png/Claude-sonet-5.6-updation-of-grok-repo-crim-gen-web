import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf11: after perf5-10 every one of the 38 routes is budgeted, but
// the heaviest remaining guest routes still statically import their
// whole client: home and precedents (239 gzip kB budgets),
// daily-judgments (223), courses (213), special-statutes (210) and
// pricing (202). The clients now load via next/dynamic inside tiny
// client wrappers (perf7-10 pattern; dynamic in a Server Component
// preloads and still counts in First Load — measured in perf7). SSR
// stays on, so content, copy, languages, metadata and Roman design
// are verbatim; pricing plans/paymentsEnabled props forward
// unchanged and payments stay off (server still resolves the mode).

const ROUTES: ReadonlyArray<{
  page: string;
  wrapper: string;
  client: string;
  clientName: string;
  lazyName: string;
  title?: string;
  budgetKey: string;
}> = [
  { page: 'app/page.tsx', wrapper: 'components/HomeWorkbenchLazy.tsx', client: '@/components/HomeWorkbenchClient', clientName: 'HomeWorkbenchClient', lazyName: 'HomeWorkbenchLazy', budgetKey: '/page' },
  { page: 'app/precedents/page.tsx', wrapper: 'components/precedents/PrecedentLibraryLazy.tsx', client: '@/components/precedents/PrecedentLibraryClient', clientName: 'PrecedentLibraryClient', lazyName: 'PrecedentLibraryLazy', title: 'Precedent Library & Citation Inspector', budgetKey: '/precedents/page' },
  { page: 'app/daily-judgments/page.tsx', wrapper: 'components/daily-judgments/DailyJudgmentsLazy.tsx', client: '@/components/daily-judgments/DailyJudgmentsClient', clientName: 'DailyJudgmentsClient', lazyName: 'DailyJudgmentsLazy', title: 'Daily Judgments Entry Portal', budgetKey: '/daily-judgments/page' },
  { page: 'app/courses/page.tsx', wrapper: 'components/CoursesDirectoryLazy.tsx', client: '@/components/CoursesDirectoryClient', clientName: 'CoursesDirectoryClient', lazyName: 'CoursesDirectoryLazy', title: 'Directory-First Criminal Practice Curriculum (Modules 00–10)', budgetKey: '/courses/page' },
  { page: 'app/special-statutes/page.tsx', wrapper: 'components/practice-lab/SpecialStatutesLazy.tsx', client: '@/components/practice-lab/SpecialStatutesClient', clientName: 'SpecialStatutesClient', lazyName: 'SpecialStatutesLazy', title: 'Special Criminal Statutes Workspaces (18 Subjects)', budgetKey: '/special-statutes/page' },
  { page: 'app/pricing/page.tsx', wrapper: 'components/pricing/PricingPreviewLazy.tsx', client: '@/components/pricing/PricingPreviewClient', clientName: 'PricingPreviewClient', lazyName: 'PricingPreviewLazy', title: 'Pricing Preview — Coming Soon', budgetKey: '/pricing/page' },
];

test('heaviest residual guest routes lazy-load clients via tiny client wrappers, metadata verbatim', () => {
  for (const route of ROUTES) {
    const page = read(route.page);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from`, 'm').test(page),
      `${route.page} static ${route.clientName} import pulls the client into First Load`,
    );
    assert.ok(!page.includes("import('"), `${route.page} dynamic in a Server Component preloads and still counts`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    assert.ok(page.includes(route.lazyName), `${route.page} must render the tiny lazy wrapper ${route.lazyName}`);
    if (route.title) assert.ok(page.includes(route.title), `${route.page} title changed`);
  }
  // Home had no page metadata before and gains none; the rest keep
  // their noindex flags where they had them.
  assert.ok(!read('app/page.tsx').includes('export const metadata'), 'home gained metadata it did not have');
  for (const p of ['app/daily-judgments/page.tsx', 'app/courses/page.tsx', 'app/special-statutes/page.tsx', 'app/pricing/page.tsx']) {
    assert.match(read(p), /index:\s*false/, p);
    assert.match(read(p), /follow:\s*false/, p);
  }
});

test('every perf11 wrapper dynamic-imports its client with SSR on', () => {
  for (const route of ROUTES) {
    const src = read(route.wrapper);
    assert.match(src, /^'use client';/, route.wrapper);
    assert.match(src, /import dynamic from 'next\/dynamic'/, route.wrapper);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from '${route.client}'`, 'm').test(src),
      `${route.wrapper} static client import defeats the split`,
    );
    assert.ok(src.includes(`import('${route.client}')`), `${route.wrapper} must dynamic-import ${route.client}`);
    assert.ok(!src.includes('ssr: false'), `${route.wrapper} must keep SSR on`);
  }
});

test('pricing props and payments-off resolution forward unchanged', () => {
  const page = read('app/pricing/page.tsx');
  assert.match(page, /resolveCommercialMode\(\)/);
  assert.match(page, /SEED_PLANS\.filter/);
  assert.match(page, /<PricingPreviewLazy plans=\{plans\} paymentsEnabled=\{paymentsEnabled\} \/>/);
  const wrapper = read('components/pricing/PricingPreviewLazy.tsx');
  assert.match(wrapper, /plans: PlanConfig\[\]/);
  assert.match(wrapper, /paymentsEnabled: boolean/);
  assert.match(wrapper, /<PricingPreviewClient plans=\{plans\} paymentsEnabled=\{paymentsEnabled\} \/>/);
  // Type-only plan import is erased; no value import of the plans lib.
  assert.ok(!/^import \{[^}]*\} from '@\/lib\/commercial\/plans'/m.test(wrapper), 'wrapper value-imports plans lib');
});

test('perf11 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ROUTES) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline budgets were 202-239 gzip kB with the static clients;
    // ratcheted budgets must stay well below that.
    assert.ok(Number(m[1]) <= 130, `${route.budgetKey} budget ${m[1]} > 130 gzip kB`);
  }
});

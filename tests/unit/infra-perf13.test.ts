import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf13: at c8b1e0b every budgeted route measured 104-108 gzip kB
// page-entry except /admin (406, budget 424) and /notebook (203,
// budget 212) — the last two whole-page client bodies, deferred by
// perf12 because the split churns source-reading tests. Both bodies
// now live verbatim in client components behind tiny lazy wrappers
// (perf7-12 pattern; dynamic in a Server Component preloads and
// still counts in First Load — measured in perf7). SSR stays on, so
// content, copy, languages, metadata (none added) and Roman design
// are verbatim; the admin owner gate and its ssr:false tab panels
// are unchanged inside AdminClient.

const ROUTES: ReadonlyArray<{
  page: string;
  pageName: string;
  wrapper: string;
  client: string;
  clientName: string;
  lazyName: string;
  budgetKey: string;
}> = [
  {
    page: 'app/admin/page.tsx',
    pageName: 'OwnerAdminPage',
    wrapper: 'components/admin/AdminLazy.tsx',
    client: '@/components/admin/AdminClient',
    clientName: 'AdminClient',
    lazyName: 'AdminLazy',
    budgetKey: '/admin/page',
  },
  {
    page: 'app/notebook/page.tsx',
    pageName: 'NotebookPage',
    wrapper: 'components/notebook/NotebookLazy.tsx',
    client: '@/components/notebook/NotebookClient',
    clientName: 'NotebookClient',
    lazyName: 'NotebookLazy',
    budgetKey: '/notebook/page',
  },
];

test('admin/notebook pages are tiny server shells rendering lazy wrappers', () => {
  for (const route of ROUTES) {
    const page = read(route.page);
    assert.ok(!page.includes("'use client'"), `${route.page} must stay a Server Component`);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from`, 'm').test(page),
      `${route.page} static ${route.clientName} import pulls the body into First Load`,
    );
    assert.ok(!page.includes("import('"), `${route.page} dynamic in a Server Component preloads and still counts`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    assert.ok(!/export (const metadata|async function generateMetadata|function generateMetadata)/.test(page), `${route.page} gained metadata it did not have`);
    assert.match(page, new RegExp(`export default function ${route.pageName}\\(\\)`));
    assert.ok(page.includes(`<${route.lazyName} />`), `${route.page} must render ${route.lazyName}`);
  }
});

test('perf13 wrappers dynamic-import their client with SSR on', () => {
  for (const route of ROUTES) {
    const src = read(route.wrapper);
    assert.match(src, /^'use client';/, route.wrapper);
    assert.match(src, /import dynamic from 'next\/dynamic'/, route.wrapper);
    assert.ok(src.includes(`import('${route.client}')`), `${route.wrapper} must dynamic-import ${route.client}`);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\} from '${route.client.replace(/\//g, '\\/')}'`, 'm').test(src),
      `${route.wrapper} static value import defeats the split`,
    );
    assert.ok(!src.includes('ssr: false'), `${route.wrapper} must keep SSR on`);
    assert.match(src, new RegExp(`export function ${route.lazyName}\\(\\)`));
    assert.ok(src.includes(`<${route.clientName} />`), `${route.wrapper} must render ${route.clientName}`);
  }
});

test('moved bodies keep their gates and lazy internals verbatim', () => {
  const admin = read('components/admin/AdminClient.tsx');
  assert.match(admin, /^'use client';/);
  assert.match(admin, /export function AdminClient\(\)/);
  assert.match(admin, /SOLE_OWNER_EMAIL/);
  assert.match(admin, /commitAtomicAdminWrite/);
  // Tab panels stay code-split inside the body exactly as before.
  assert.match(admin, /dynamic\(\s*\(\) => import\('@\/components\/admin\/LessonAuthoringPanel'\)/);
  const notebook = read('components/notebook/NotebookClient.tsx');
  assert.match(notebook, /^'use client';/);
  assert.match(notebook, /export function NotebookClient\(\)/);
  assert.match(notebook, /useAcademy\(\)/);
  // perf5 on-demand precedent-data / Firestore loads are preserved.
  assert.match(notebook, /import\('@\/lib\/phase07\/precedent-data'\)/);
  assert.match(notebook, /import\('@\/lib\/public-firestore-client'\)/);
});

test('perf13 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ROUTES) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline budgets were 424/212 gzip kB with the static bodies;
    // ratcheted budgets must sit with the other lazy routes.
    assert.ok(Number(m[1]) <= 130, `${route.budgetKey} budget ${m[1]} > 130 gzip kB`);
  }
});

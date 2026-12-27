import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf10: /development-roadmap (210 kB), /design-system (207 kB),
// /settings (198 kB), /legal/notices (197 kB), /advanced-practice
// (196 kB) and /admin/plans (192 kB) First Load at 61a4194 were the
// heaviest routes neither budgeted nor lazy. Notices/settings/plans
// statically imported (or were) their whole client; roadmap,
// design-system and advanced-practice are server pages whose client
// islands (toolbar, artwork, labs, breadcrumbs, status, states,
// directory, progress, study-time) each statically pull the shared
// AcademyProvider/ui-strings shell into the page entry. The clients
// now load via next/dynamic inside tiny client wrappers (perf7-9
// pattern; dynamic in a Server Component preloads and still counts
// in First Load — measured in perf7). SSR stays on, so content,
// copy, languages, metadata and Roman design are verbatim; props
// (showJurisdiction, artwork priority, lab cases/records, directory
// cards/entries, breadcrumb/status/state props) forward unchanged.
// Settings and admin/plans page bodies move verbatim into client
// components behind lazy wrappers; their server pages keep no
// metadata of their own, exactly as before.

const WRAPPERS: ReadonlyArray<{ wrapper: string; client: string; clientName: string }> = [
  { wrapper: 'components/legal/LegalNoticesLazy.tsx', client: '@/components/legal/LegalNoticesClient', clientName: 'LegalNoticesClient' },
  { wrapper: 'components/settings/SettingsLazy.tsx', client: '@/components/settings/SettingsClient', clientName: 'SettingsClient' },
  { wrapper: 'components/admin/AdminPlansLazy.tsx', client: '@/components/admin/AdminPlansClient', clientName: 'AdminPlansClient' },
  { wrapper: 'components/advanced-practice/DirectoryLazy.tsx', client: '@/components/advanced-practice/Directory', clientName: 'Directory' },
  { wrapper: 'components/advanced-practice/PracticeProgressLazy.tsx', client: '@/components/advanced-practice/Progress', clientName: 'PracticeProgress' },
  { wrapper: 'components/advanced-practice/StudyTimeLazy.tsx', client: '@/components/advanced-practice/StudyTime', clientName: 'StudyTime' },
  { wrapper: 'components/ui/ReadingToolbarLazy.tsx', client: '@/components/ui/ReadingToolbar', clientName: 'ReadingToolbar' },
  { wrapper: 'components/LadyJusticeArtworkLazy.tsx', client: '@/components/LadyJusticeArtwork', clientName: 'LadyJusticeArtwork' },
  { wrapper: 'components/development/FinalPhaseLabsLazy.tsx', client: '@/components/development/FinalPhaseLabs', clientName: 'FinalPhaseLabs' },
  { wrapper: 'components/ui/BreadcrumbsLazy.tsx', client: '@/components/ui/Breadcrumbs', clientName: 'Breadcrumbs' },
  { wrapper: 'components/ui/StatusIndicatorLazy.tsx', client: '@/components/ui/StatusIndicator', clientName: 'StatusIndicator' },
  { wrapper: 'components/ui/StatesLazy.tsx', client: '@/components/ui/States', clientName: 'EmptyState' },
];

const PAGES: ReadonlyArray<{
  page: string;
  statics: string[];
  lazyNames: string[];
  title?: string;
}> = [
  {
    page: 'app/legal/notices/page.tsx',
    statics: ['LegalNoticesClient'],
    lazyNames: ['LegalNoticesLazy'],
    title: 'Educational Notice, Privacy, Terms & Accessibility',
  },
  {
    page: 'app/settings/page.tsx',
    statics: ['SettingsClient', 'getUiStrings', 'ThemeSelector'],
    lazyNames: ['SettingsLazy'],
  },
  {
    page: 'app/admin/plans/page.tsx',
    statics: ['AdminPlansClient', 'SEED_PLANS', 'useAcademy'],
    lazyNames: ['AdminPlansLazy'],
  },
  {
    page: 'app/advanced-practice/page.tsx',
    statics: ['Directory', 'PracticeProgress', 'StudyTime'],
    lazyNames: ['DirectoryLazy', 'PracticeProgressLazy', 'StudyTimeLazy'],
    title: 'Advanced Punjab Criminal Practice | Phases 20–30',
  },
  {
    page: 'app/development-roadmap/page.tsx',
    statics: ['ReadingToolbar', 'LadyJusticeArtwork', 'FinalPhaseLabs'],
    lazyNames: ['ReadingToolbarLazy', 'LadyJusticeArtworkLazy', 'FinalPhaseLabsLazy'],
    title: '65-phase academy roadmap',
  },
  {
    page: 'app/design-system/page.tsx',
    statics: ['Breadcrumbs', 'ReadingToolbar', 'StatusIndicator', 'EmptyState', 'LoadingState', 'ErrorState', 'LadyJusticeArtwork'],
    lazyNames: ['BreadcrumbsLazy', 'ReadingToolbarLazy', 'StatusIndicatorLazy', 'EmptyStateLazy', 'LoadingStateLazy', 'ErrorStateLazy', 'LadyJusticeArtworkLazy'],
    title: 'Roman Design System & Media Asset Registry',
  },
];

test('residual heavy routes lazy-load clients/islands via tiny client wrappers, metadata verbatim', () => {
  for (const route of PAGES) {
    const page = read(route.page);
    for (const name of route.statics) {
      assert.ok(
        !new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from`, 'm').test(page),
        `${route.page} static ${name} import pulls the shared shell into First Load`,
      );
    }
    assert.ok(!page.includes("import('"), `${route.page} dynamic in a Server Component preloads and still counts`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    for (const name of route.lazyNames) {
      assert.ok(page.includes(name), `${route.page} must render the tiny lazy wrapper ${name}`);
    }
    if (route.title) assert.ok(page.includes(route.title), `${route.page} title changed`);
  }
  // Notices/advanced/roadmap/design stay noindex; settings/plans had
  // no page metadata before and gain none.
  for (const p of ['app/legal/notices/page.tsx', 'app/advanced-practice/page.tsx', 'app/development-roadmap/page.tsx', 'app/design-system/page.tsx']) {
    assert.match(read(p), /index:\s*false/, p);
    assert.match(read(p), /follow:\s*false/, p);
  }
  for (const p of ['app/settings/page.tsx', 'app/admin/plans/page.tsx']) {
    assert.ok(!read(p).startsWith("'use client'"), `${p} must be a server page behind the wrapper`);
    assert.ok(!read(p).includes('export const metadata'), `${p} gained metadata it did not have`);
  }
});

test('every perf10 wrapper dynamic-imports its client with SSR on', () => {
  for (const { wrapper, client, clientName } of WRAPPERS) {
    const src = read(wrapper);
    assert.match(src, /^'use client';/, wrapper);
    assert.match(src, /import dynamic from 'next\/dynamic'/, wrapper);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${clientName}\\b[^}]*\\} from '${client}'`, 'm').test(src),
      `${wrapper} static client import defeats the split`,
    );
    assert.ok(src.includes(`import('${client}')`), `${wrapper} must dynamic-import ${client}`);
    assert.ok(!src.includes('ssr: false'), `${wrapper} must keep SSR on`);
  }
  // States wrapper splits all three states, not just EmptyState.
  const states = read('components/ui/StatesLazy.tsx');
  for (const name of ['EmptyState', 'LoadingState', 'ErrorState']) {
    assert.ok(states.includes(`m.${name}`), `StatesLazy must dynamic-import ${name}`);
  }
});

test('props forward unchanged through the wrappers', () => {
  const roadmap = read('app/development-roadmap/page.tsx');
  assert.match(roadmap, /<ReadingToolbarLazy showJurisdiction \/>/);
  assert.match(roadmap, /<LadyJusticeArtworkLazy \/>/);
  assert.match(roadmap, /<FinalPhaseLabsLazy cases=\{DATA\.cases\} records=\{DATA\.records\} \/>/);
  const design = read('app/design-system/page.tsx');
  assert.match(design, /<ReadingToolbarLazy showJurisdiction=\{false\} \/>/);
  assert.match(design, /<LadyJusticeArtworkLazy priority=\{false\} \/>/);
  assert.match(design, /<StatusIndicatorLazy kind="info" label="Private Design Reference \(E02\.08 · P02\.01–P02\.15\)" \/>/);
  const advanced = read('app/advanced-practice/page.tsx');
  assert.match(advanced, /<PracticeProgressLazy\/>/);
  assert.match(advanced, /<StudyTimeLazy\/>/);
  assert.match(advanced, /<DirectoryLazy cards=\{PHASES\.map/);
  assert.match(advanced, /entries=\{CHAPTERS\.map/);
  // Wrapper-side forwarding, incl. the artwork priority default.
  assert.match(read('components/LadyJusticeArtworkLazy.tsx'), /priority = true/);
  assert.match(read('components/LadyJusticeArtworkLazy.tsx'), /<LadyJusticeArtwork priority=\{priority\} \/>/);
  assert.match(read('components/ui/ReadingToolbarLazy.tsx'), /<ReadingToolbar showJurisdiction=\{showJurisdiction\} \/>/);
  assert.match(read('components/development/FinalPhaseLabsLazy.tsx'), /<FinalPhaseLabs cases=\{cases\} records=\{records\} \/>/);
  assert.match(read('components/advanced-practice/DirectoryLazy.tsx'), /<Directory cards=\{cards\} entries=\{entries\} \/>/);
});

test('settings and admin/plans bodies moved verbatim behind the wrappers', () => {
  const settings = read('components/settings/SettingsClient.tsx');
  assert.match(settings, /^'use client';/);
  assert.ok(settings.includes('strings.settings'), 'settings strings wiring moved');
  assert.ok(settings.includes("from '@/lib/i18n/ui-strings'"), 'settings ui-strings import moved');
  const plans = read('components/admin/AdminPlansClient.tsx');
  assert.match(plans, /^'use client';/);
  assert.ok(plans.includes('SEED_PLANS'), 'seed plans moved');
  assert.ok(plans.includes('Owner access only'), 'owner gate copy moved');
  assert.ok(plans.includes('payments remain disabled'), 'payments-off copy moved');
});

test('perf10 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const key of [
    '/development-roadmap/page',
    '/design-system/page',
    '/settings/page',
    '/legal/notices/page',
    '/advanced-practice/page',
    '/admin/plans/page',
  ]) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${key} missing from route budgets`);
    // Baseline gzip page-entry was 188-205 kB with the static
    // clients/islands; budgets must stay well below that.
    assert.ok(Number(m[1]) <= 200, `${key} budget ${m[1]} > 200 gzip kB`);
  }
});

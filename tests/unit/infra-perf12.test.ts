import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf12: after perf11 the heaviest remaining routes are /admin
// (405 gzip kB, owner-only body split deferred — it would churn a
// dozen source-reading test files), lesson detail (237), notebook
// (203, same body-split deferral), course overview (200), judgment
// detail (197), advanced chapter (193), explore (193) and advanced
// phase (190). The six guest routes below statically imported their
// whole client (detail pages) or shell-pulling client islands
// (chapter/phase/explore: Breadcrumbs/StatusIndicator/EmptyState/
// ChapterReader/PracticeProgress/StudyTime all reach AcademyProvider
// + ui-strings). They now load via next/dynamic inside tiny client
// wrappers (perf7-11 pattern; dynamic in a Server Component preloads
// and still counts in First Load — measured in perf7). SSR stays on,
// so content, copy, languages, metadata and Roman design are
// verbatim; server-resolved typed props forward unchanged.

const DETAIL_ROUTES: ReadonlyArray<{
  page: string;
  wrapper: string;
  client: string;
  clientName: string;
  lazyName: string;
  budgetKey: string;
}> = [
  { page: 'app/courses/[courseSlug]/[lessonSlug]/page.tsx', wrapper: 'components/LessonDetailLazy.tsx', client: '@/components/LessonDetailClient', clientName: 'LessonDetailClient', lazyName: 'LessonDetailLazy', budgetKey: '/courses/[courseSlug]/[lessonSlug]/page' },
  { page: 'app/courses/[courseSlug]/page.tsx', wrapper: 'components/CourseOverviewLazy.tsx', client: '@/components/CourseOverviewClient', clientName: 'CourseOverviewClient', lazyName: 'CourseOverviewLazy', budgetKey: '/courses/[courseSlug]/page' },
  { page: 'app/judgments/[slug]/page.tsx', wrapper: 'components/JudgmentDetailLazy.tsx', client: '@/components/JudgmentDetailClient', clientName: 'JudgmentDetailClient', lazyName: 'JudgmentDetailLazy', budgetKey: '/judgments/[slug]/page' },
];

const ISLAND_ROUTES: ReadonlyArray<{
  page: string;
  budgetKey: string;
  staticNames: string[];
  lazyNames: string[];
}> = [
  {
    page: 'app/advanced-practice/[phase]/[chapter]/page.tsx',
    budgetKey: '/advanced-practice/[phase]/[chapter]/page',
    staticNames: ['ChapterReader', 'PracticeProgress', 'StudyTime'],
    lazyNames: ['ChapterReaderLazy', 'PracticeProgressLazy', 'StudyTimeLazy'],
  },
  {
    page: 'app/advanced-practice/[phase]/page.tsx',
    budgetKey: '/advanced-practice/[phase]/page',
    staticNames: ['StudyTime'],
    lazyNames: ['StudyTimeLazy', 'StudioLazy'],
  },
  {
    page: 'app/explore/[slug]/page.tsx',
    budgetKey: '/explore/[slug]/page',
    staticNames: ['Breadcrumbs', 'StatusIndicator', 'EmptyState'],
    lazyNames: ['BreadcrumbsLazy', 'StatusIndicatorLazy', 'EmptyStateLazy', 'PunjabCriminalLawsLazy'],
  },
];

const WRAPPERS: ReadonlyArray<{ wrapper: string; clients: string[] }> = [
  { wrapper: 'components/LessonDetailLazy.tsx', clients: ['@/components/LessonDetailClient'] },
  { wrapper: 'components/CourseOverviewLazy.tsx', clients: ['@/components/CourseOverviewClient'] },
  { wrapper: 'components/JudgmentDetailLazy.tsx', clients: ['@/components/JudgmentDetailClient'] },
  {
    wrapper: 'components/advanced-practice/ChapterIslandsLazy.tsx',
    clients: [
      '@/components/advanced-practice/ChapterReader',
      '@/components/advanced-practice/Progress',
      '@/components/advanced-practice/StudyTime',
    ],
  },
  {
    wrapper: 'components/ExploreIslandsLazy.tsx',
    clients: ['@/components/ui/Breadcrumbs', '@/components/ui/StatusIndicator', '@/components/ui/States'],
  },
];

test('detail pages lazy-load clients via tiny client wrappers, server logic verbatim', () => {
  for (const route of DETAIL_ROUTES) {
    const page = read(route.page);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from`, 'm').test(page),
      `${route.page} static ${route.clientName} import pulls the client into First Load`,
    );
    assert.ok(!page.includes("import('"), `${route.page} dynamic in a Server Component preloads and still counts`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    assert.ok(page.includes(route.lazyName), `${route.page} must render the tiny lazy wrapper ${route.lazyName}`);
    assert.ok(page.includes('generateMetadata'), `${route.page} metadata generation changed`);
  }
  // Server resolution and payload shaping are unchanged.
  const lesson = read('app/courses/[courseSlug]/[lessonSlug]/page.tsx');
  assert.match(lesson, /ACADEMY_COURSES\.find/);
  assert.match(lesson, /notFound\(\)/);
  assert.match(lesson, /<LessonDetailLazy course=\{\{ \.\.\.course, lessons: \[\] \}\} lesson=\{lesson\} \/>/);
  const overview = read('app/courses/[courseSlug]/page.tsx');
  assert.match(overview, /<CourseOverviewLazy course=\{course\} \/>/);
  for (const p of ['app/courses/[courseSlug]/[lessonSlug]/page.tsx', 'app/courses/[courseSlug]/page.tsx']) {
    assert.match(read(p), /index:\s*false/, p);
    assert.match(read(p), /follow:\s*false/, p);
  }
  const judgment = read('app/judgments/[slug]/page.tsx');
  // Judgment detail had no robots flag before and gains none.
  assert.ok(!judgment.includes('robots'), 'judgment detail gained a robots flag');
  assert.match(judgment, /findArchiveJudgmentBySlug\(slug\)/);
  assert.match(judgment, /<JudgmentDetailLazy slug=\{slug\} initialJudgment=\{findArchiveJudgmentBySlug\(slug\)\} \/>/);
});

test('chapter/phase/explore pages lazy-load shell-pulling islands, server content verbatim', () => {
  for (const route of ISLAND_ROUTES) {
    const page = read(route.page);
    for (const name of route.staticNames) {
      assert.ok(
        !new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from`, 'm').test(page),
        `${route.page} static ${name} import pulls the AcademyProvider/ui-strings shell into First Load`,
      );
      assert.ok(!page.includes(`<${name} `) && !page.includes(`<${name}/`), `${route.page} still renders static ${name}`);
    }
    for (const name of route.lazyNames) {
      assert.ok(page.includes(name), `${route.page} must render ${name}`);
    }
    assert.ok(!page.includes("import('"), `${route.page} dynamic in a Server Component preloads and still counts`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
  }
  // Server-rendered headings/copy and validation stay on the pages.
  const chapter = read('app/advanced-practice/[phase]/[chapter]/page.tsx');
  assert.match(chapter, /getPhase\(Number\(phase\)\)/);
  assert.match(chapter, /<ChapterReaderLazy chapter=\{c\}\/>/);
  assert.match(chapter, /<PracticeProgressLazy id=\{c\.id\}\/>/);
  assert.match(chapter, /<StudyTimeLazy track\/>/);
  const phase = read('app/advanced-practice/[phase]/page.tsx');
  assert.match(phase, /<StudyTimeLazy track\/>/);
  assert.match(phase, /<StudioLazy phase=\{p\.number\}\/>/);
  const explore = read('app/explore/[slug]/page.tsx');
  assert.match(explore, /getExploreTopicBySlug\(slug\)/);
  assert.match(explore, /isPunjabLawsDirectory \? \(\s*<PunjabCriminalLawsLazy \/>/);
  assert.match(explore, /showRoadmapReturn/);
});

test('every perf12 wrapper dynamic-imports its client(s) with SSR on, typed props forwarded', () => {
  for (const { wrapper, clients } of WRAPPERS) {
    const src = read(wrapper);
    assert.match(src, /^'use client';/, wrapper);
    assert.match(src, /import dynamic from 'next\/dynamic'/, wrapper);
    for (const client of clients) {
      assert.ok(src.includes(`import('${client}')`), `${wrapper} must dynamic-import ${client}`);
      assert.ok(
        !new RegExp(`^import \\{[^}]*\\} from '${client.replace(/\//g, '\\/')}'`, 'm').test(src),
        `${wrapper} static value import of ${client} defeats the split (type-only is fine)`,
      );
    }
    assert.ok(!src.includes('ssr: false'), `${wrapper} must keep SSR on`);
  }
  // Typed prop forwarding, type-only imports erased.
  const lesson = read('components/LessonDetailLazy.tsx');
  assert.match(lesson, /course: AcademyCourse/);
  assert.match(lesson, /lesson: PracticalLesson/);
  assert.match(lesson, /<LessonDetailClient course=\{course\} lesson=\{lesson\} \/>/);
  const overview = read('components/CourseOverviewLazy.tsx');
  assert.match(overview, /course: AcademyCourse/);
  assert.match(overview, /<CourseOverviewClient course=\{course\} \/>/);
  const judgment = read('components/JudgmentDetailLazy.tsx');
  assert.match(judgment, /slug: string/);
  assert.match(judgment, /initialJudgment: JudgmentRecord \| null/);
  assert.match(judgment, /<JudgmentDetailClient slug=\{slug\} initialJudgment=\{initialJudgment\} \/>/);
  const chapterIslands = read('components/advanced-practice/ChapterIslandsLazy.tsx');
  assert.match(chapterIslands, /chapter: Chapter/);
  assert.match(chapterIslands, /<ChapterReader chapter=\{chapter\} \/>/);
  assert.match(chapterIslands, /<PracticeProgress id=\{id\} total=\{total\} \/>/);
  assert.match(chapterIslands, /<StudyTime track=\{track\} \/>/);
  const exploreIslands = read('components/ExploreIslandsLazy.tsx');
  assert.match(exploreIslands, /items: BreadcrumbItem\[\]/);
  assert.match(exploreIslands, /kind: StatusKind/);
  assert.match(exploreIslands, /<StatusIndicator kind=\{kind\} label=\{label\} className=\{className\} \/>/);
  assert.match(exploreIslands, /<EmptyState/);
});

test('perf12 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of [...DETAIL_ROUTES, ...ISLAND_ROUTES]) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline budgets were 200-248 gzip kB with the static
    // clients/islands; ratcheted budgets must stay well below that.
    assert.ok(Number(m[1]) <= 130, `${route.budgetKey} budget ${m[1]} > 130 gzip kB`);
  }
});

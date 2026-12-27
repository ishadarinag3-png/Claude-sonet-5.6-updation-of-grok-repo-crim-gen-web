import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf8: /court-workflows (287 kB), /judgments (282 kB), /legal-digests
// (269 kB), /legal-updates (269 kB), /practice-lab (264 kB),
// /precedent-intelligence (255 kB) and /judgment-search (253 kB) First
// Load at c58c228 were the next heaviest routes. Each page statically
// imported its whole client component (judgment-search also dynamic-
// imported GroupedSearchPrototype from the Server Component, which
// preloads and still counts). The clients now load via next/dynamic
// inside tiny client wrappers (perf7 pattern; dynamic in a Server
// Component preloads and still counts in First Load — measured in
// perf7). SSR stays on, so content, copy, languages, metadata and
// Roman design are verbatim; server-parsed props (judgments
// initialFilter, practice-lab initialTab) are forwarded unchanged.

const ROUTES: ReadonlyArray<{
  page: string;
  clients: string[];
  title: string;
  budgetKey: string;
  wrapper: string;
  wrapperName: string;
  noindex: boolean;
}> = [
  {
    page: 'app/court-workflows/page.tsx',
    clients: ['@/components/workflows/CourtWorkflowsClient'],
    wrapper: 'components/workflows/CourtWorkflowsLazy.tsx',
    wrapperName: 'CourtWorkflowsLazy',
    title: 'Citation Alerts & Court Workflows (Phase 44 & 62) | Criminal Law Practice Academy',
    budgetKey: '/court-workflows/page',
    noindex: true,
  },
  {
    page: 'app/judgments/page.tsx',
    clients: ['@/components/JudgmentsPortalClient'],
    wrapper: 'components/JudgmentsPortalLazy.tsx',
    wrapperName: 'JudgmentsPortalLazy',
    title: 'Daily Judgments Portal',
    budgetKey: '/judgments/page',
    noindex: false,
  },
  {
    page: 'app/legal-digests/page.tsx',
    clients: ['@/components/digests/LegalDigestsBilingualClient'],
    wrapper: 'components/digests/LegalDigestsLazy.tsx',
    wrapperName: 'LegalDigestsLazy',
    title: 'Personalised Legal Digests & Bilingual Punjabi-English Hub (Demo) | Criminal Law Practice Academy',
    budgetKey: '/legal-digests/page',
    noindex: true,
  },
  {
    page: 'app/legal-updates/page.tsx',
    clients: ['@/components/updates/PunjabLegalUpdatesClient'],
    wrapper: 'components/updates/PunjabLegalUpdatesLazy.tsx',
    wrapperName: 'PunjabLegalUpdatesLazy',
    title: 'Punjab Legal News & Judgment Intelligence Centre · Criminal Law Practice Academy',
    budgetKey: '/legal-updates/page',
    noindex: true,
  },
  {
    page: 'app/practice-lab/page.tsx',
    clients: ['@/components/practice-lab/PunjabPracticeLabClient'],
    wrapper: 'components/practice-lab/PunjabPracticeLabLazy.tsx',
    wrapperName: 'PunjabPracticeLabLazy',
    title: 'Punjab Practice Lab — Judicial File Movement Tracker, Drafting & Virtual Courtroom',
    budgetKey: '/practice-lab/page',
    noindex: true,
  },
  {
    page: 'app/precedent-intelligence/page.tsx',
    clients: ['@/components/research/PrecedentIntelligenceClient'],
    wrapper: 'components/research/PrecedentIntelligenceLazy.tsx',
    wrapperName: 'PrecedentIntelligenceLazy',
    title: 'Evidence-Backed Precedent Intelligence · Criminal Law Practice Academy',
    budgetKey: '/precedent-intelligence/page',
    noindex: true,
  },
  {
    page: 'app/judgment-search/page.tsx',
    clients: [
      '@/components/research/JudgmentSearchClient',
      '@/components/research/GroupedSearchPrototype',
    ],
    wrapper: 'components/research/JudgmentSearchLazy.tsx',
    wrapperName: 'JudgmentSearchLazy',
    title: 'Advanced Judgment & Citation Search · Criminal Law Practice Academy',
    budgetKey: '/judgment-search/page',
    noindex: true,
  },
];

test('heavy routes lazy-load their client via tiny client wrapper, metadata verbatim', () => {
  for (const route of ROUTES) {
    const page = read(route.page);
    for (const client of route.clients) {
      assert.ok(
        !new RegExp(`^import \\{[^}]*\\} from '${client}'`, 'm').test(page),
        `${route.page} static client import pulls the heavy library into First Load`,
      );
      assert.ok(
        !page.includes(`import('${client}')`),
        `${route.page} dynamic in a Server Component preloads and still counts`,
      );
    }
    assert.ok(
      page.includes(`import { ${route.wrapperName} }`),
      `${route.page} must render the tiny lazy wrapper ${route.wrapperName}`,
    );
    const wrapper = read(route.wrapper);
    assert.match(wrapper, /^'use client';/, route.wrapper);
    assert.match(wrapper, /import dynamic from 'next\/dynamic'/, route.wrapper);
    for (const client of route.clients) {
      assert.ok(
        !new RegExp(`^import \\{[^}]*\\} from '${client}'`, 'm').test(wrapper),
        `${route.wrapper} static client import defeats the split`,
      );
      assert.ok(
        wrapper.includes(`import('${client}')`),
        `${route.wrapper} must dynamic-import ${client}`,
      );
    }
    // SSR stays on: no ssr:false anywhere in the split.
    assert.ok(!wrapper.includes('ssr: false'), `${route.wrapper} must keep SSR on`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    // Metadata (title + robots where present) is preserved exactly.
    assert.ok(page.includes(`title: '${route.title}'`), `${route.page} title changed`);
    if (route.noindex) {
      assert.match(page, /robots: \{\s*index: false,\s*follow: false,?\s*\}/, route.page);
    }
  }
});

test('server-parsed props are forwarded unchanged through the wrappers', () => {
  const judgmentsPage = read('app/judgments/page.tsx');
  assert.match(judgmentsPage, /<JudgmentsPortalLazy initialFilter=\{initialFilter\} \/>/);
  const judgmentsWrapper = read('components/JudgmentsPortalLazy.tsx');
  assert.match(judgmentsWrapper, /initialFilter\?: Partial<JudgmentSearchFilter>/);
  assert.match(judgmentsWrapper, /<JudgmentsPortalClient initialFilter=\{initialFilter\} \/>/);

  const labPage = read('app/practice-lab/page.tsx');
  assert.match(labPage, /<PunjabPracticeLabLazy initialTab=\{initialTab\} \/>/);
  const labWrapper = read('components/practice-lab/PunjabPracticeLabLazy.tsx');
  assert.match(labWrapper, /initialTab\?: PracticeTab/);
  assert.match(labWrapper, /<PunjabPracticeLabClient initialTab=\{initialTab\} \/>/);
});

test('perf8 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ROUTES) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline gzip page-entry was 248-280 kB with the static clients;
    // budgets must stay well below that ceiling.
    assert.ok(Number(m[1]) <= 200, `${route.budgetKey} budget ${m[1]} > 200 gzip kB`);
  }
});

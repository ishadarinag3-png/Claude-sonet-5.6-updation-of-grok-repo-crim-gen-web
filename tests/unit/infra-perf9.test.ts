import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf9: /chamber-workspace (262 kB), /fir-evidence-analysis (237 kB),
// /advanced-practice/[phase] (235 kB), /courtroom-simulator (228 kB),
// /advocate-diary (222 kB), /explore/[slug] (218 kB), /law-comparison
// (218 kB), /drafting-studio (214 kB) and /evidence-workbench (208 kB)
// First Load at 098c983 were the heaviest routes neither budgeted nor
// lazy. Each page statically imported its whole client (the advanced
// phase page its Studio panel, explore its Punjab-laws directory
// client). The clients now load via next/dynamic inside tiny client
// wrappers (perf7/8 pattern; dynamic in a Server Component preloads
// and still counts in First Load — measured in perf7). SSR stays on,
// so content, copy, languages, metadata and Roman design are verbatim;
// the Studio phase prop is forwarded unchanged.

const ROUTES: ReadonlyArray<{
  page: string;
  client: string;
  clientName: string;
  wrapper: string;
  wrapperName: string;
  title: string;
  budgetKey: string;
  // Page-entry gzip ceiling for the budget: full-client pages drop to
  // the ~104 kB shell-only entry; server-rendered pages that keep
  // other client islands (advanced phase, explore) retain shared
  // layout chunks in their entry, so their ceiling is higher but
  // still below the pre-perf9 entry (230/213 gzip kB).
  budgetCeiling: number;
}> = [
  {
    page: 'app/chamber-workspace/page.tsx',
    client: '@/components/chamber/ChamberWorkspaceClient',
    clientName: 'ChamberWorkspaceClient',
    wrapper: 'components/chamber/ChamberWorkspaceLazy.tsx',
    wrapperName: 'ChamberWorkspaceLazy',
    title: 'Research Folders, Chamber & Commercial Tiers (Demo) | Criminal Law Practice Academy',
    budgetKey: '/chamber-workspace/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/fir-evidence-analysis/page.tsx',
    client: '@/components/analysis/FirEvidenceAnalysisClient',
    clientName: 'FirEvidenceAnalysisClient',
    wrapper: 'components/analysis/FirEvidenceAnalysisLazy.tsx',
    wrapperName: 'FirEvidenceAnalysisLazy',
    title: 'FIR, Charge-Sheet & Evidence Contradiction Analysis | Criminal Law Practice Academy',
    budgetKey: '/fir-evidence-analysis/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/advanced-practice/[phase]/page.tsx',
    client: '@/components/advanced-practice/Studio',
    clientName: 'Studio',
    wrapper: 'components/advanced-practice/StudioLazy.tsx',
    wrapperName: 'StudioLazy',
    title: 'Phase not found',
    budgetKey: '/advanced-practice/[phase]/page',
    budgetCeiling: 205,
  },
  {
    page: 'app/courtroom-simulator/page.tsx',
    client: '@/components/courtroom/CourtroomSimulatorClient',
    clientName: 'CourtroomSimulatorClient',
    wrapper: 'components/courtroom/CourtroomSimulatorLazy.tsx',
    wrapperName: 'CourtroomSimulatorLazy',
    title: 'Virtual Courtroom Simulator · Criminal Law Practice Academy',
    budgetKey: '/courtroom-simulator/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/advocate-diary/page.tsx',
    client: '@/components/diary/AdvocateDiaryClient',
    clientName: 'AdvocateDiaryClient',
    wrapper: 'components/diary/AdvocateDiaryLazy.tsx',
    wrapperName: 'AdvocateDiaryLazy',
    title: 'Digital Advocate Diary · Criminal Law Practice Academy',
    budgetKey: '/advocate-diary/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/explore/[slug]/page.tsx',
    client: '@/components/PunjabCriminalLawsClient',
    clientName: 'PunjabCriminalLawsClient',
    wrapper: 'components/PunjabCriminalLawsLazy.tsx',
    wrapperName: 'PunjabCriminalLawsLazy',
    title: 'Directory Section Not Found',
    budgetKey: '/explore/[slug]/page',
    budgetCeiling: 210,
  },
  {
    page: 'app/law-comparison/page.tsx',
    client: '@/components/practice-lab/LawComparisonClient',
    clientName: 'LawComparisonClient',
    wrapper: 'components/practice-lab/LawComparisonLazy.tsx',
    wrapperName: 'LawComparisonLazy',
    title: 'IPC/BNS, CrPC/BNSS & IEA/BSA Comparison Workbench',
    budgetKey: '/law-comparison/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/drafting-studio/page.tsx',
    client: '@/components/drafting/DraftingStudioClient',
    clientName: 'DraftingStudioClient',
    wrapper: 'components/drafting/DraftingStudioLazy.tsx',
    wrapperName: 'DraftingStudioLazy',
    title: 'Intelligent Legal Drafting Studio · Criminal Law Practice Academy',
    budgetKey: '/drafting-studio/page',
    budgetCeiling: 200,
  },
  {
    page: 'app/evidence-workbench/page.tsx',
    client: '@/components/practice-lab/EvidenceWorkbenchClient',
    clientName: 'EvidenceWorkbenchClient',
    wrapper: 'components/practice-lab/EvidenceWorkbenchLazy.tsx',
    wrapperName: 'EvidenceWorkbenchLazy',
    title: 'Criminal Evidence Workbench (BSA 2023 & IEA 1872)',
    budgetKey: '/evidence-workbench/page',
    budgetCeiling: 200,
  },
];

test('heavy routes lazy-load their client via tiny client wrapper, metadata verbatim', () => {
  for (const route of ROUTES) {
    const page = read(route.page);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from '${route.client}'`, 'm').test(page),
      `${route.page} static client import pulls the heavy library into First Load`,
    );
    assert.ok(
      !page.includes(`import('${route.client}')`),
      `${route.page} dynamic in a Server Component preloads and still counts`,
    );
    assert.ok(
      page.includes(`import { ${route.wrapperName} }`) ||
        page.includes(`import {${route.wrapperName}}`),
      `${route.page} must render the tiny lazy wrapper ${route.wrapperName}`,
    );
    const wrapper = read(route.wrapper);
    assert.match(wrapper, /^'use client';/, route.wrapper);
    assert.match(wrapper, /import dynamic from 'next\/dynamic'/, route.wrapper);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\b${route.clientName}\\b[^}]*\\} from '${route.client}'`, 'm').test(wrapper),
      `${route.wrapper} static client import defeats the split`,
    );
    assert.ok(
      wrapper.includes(`import('${route.client}')`),
      `${route.wrapper} must dynamic-import ${route.client}`,
    );
    // SSR stays on: no ssr:false anywhere in the split.
    assert.ok(!wrapper.includes('ssr: false'), `${route.wrapper} must keep SSR on`);
    assert.ok(!page.includes('ssr: false'), `${route.page} must keep SSR on`);
    // Metadata title is preserved exactly; all nine routes are noindex.
    assert.ok(page.includes(route.title), `${route.page} title changed`);
    assert.match(page, /index:\s*false/, route.page);
    assert.match(page, /follow:\s*false/, route.page);
  }
});

test('Studio phase prop is forwarded unchanged through the wrapper', () => {
  const page = read('app/advanced-practice/[phase]/page.tsx');
  assert.match(page, /<StudioLazy phase=\{p\.number\}\/>/);
  const wrapper = read('components/advanced-practice/StudioLazy.tsx');
  assert.match(wrapper, /phase \}: \{ phase: number \}/);
  assert.match(wrapper, /<Studio phase=\{phase\} \/>/);
  // Explore keeps the Punjab-laws directory conditional verbatim.
  const explore = read('app/explore/[slug]/page.tsx');
  assert.match(explore, /isPunjabLawsDirectory \? \(\s*<PunjabCriminalLawsLazy \/>/);
});

test('perf9 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ROUTES) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline gzip page-entry was 204-257 kB with the static clients;
    // budgets must stay below the per-route ceiling above.
    assert.ok(
      Number(m[1]) <= route.budgetCeiling,
      `${route.budgetKey} budget ${m[1]} > ${route.budgetCeiling} gzip kB`,
    );
  }
});

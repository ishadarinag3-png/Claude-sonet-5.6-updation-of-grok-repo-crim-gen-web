import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf7: /release-readiness (364 kB), /verification-audit (356 kB),
// /practice-tutor (351 kB) and /practice-hub (340 kB) First Load at
// e081974 were the heaviest unbudgeted routes. Each page statically
// imported its whole client component, which in turn statically imports
// its full data/logic library (release-readiness-gate,
// verification-audit-queue, practice-tutor-analytics,
// practice-hub-search — each pulling further corpora such as
// statutory-comparison, judgment-search, fir-evidence-analysis and
// courtroom-simulator). These are noindex owner/demo tools whose heavy
// panels are not needed to paint the shared shell, so the clients now
// load via next/dynamic inside a tiny client wrapper (dynamic in a
// Server Component preloads and still counts in First Load — measured:
// only the in-client AdvancedLegalTutorPanel split moved the number).
// SSR stays on, content, copy, languages and Roman design verbatim,
// mirroring the home workbench code-split sections. Inside
// practice-tutor, the below-the-fold AdvancedLegalTutorPanel (with the
// 142 kB advanced-legal-tutor library) is likewise dynamic.

const ROUTES: ReadonlyArray<{
  page: string;
  client: string;
  title: string;
  budgetKey: string;
  wrapper: string;
  wrapperName: string;
}> = [
  {
    page: 'app/release-readiness/page.tsx',
    client: '@/components/release/ReleaseReadinessClient',
    wrapper: 'components/release/ReleaseReadinessLazy.tsx',
    wrapperName: 'ReleaseReadinessLazy',
    title: 'Release Readiness Gate (Phase 55 & 65) | Criminal Law Practice Academy',
    budgetKey: '/release-readiness/page',
  },
  {
    page: 'app/verification-audit/page.tsx',
    client: '@/components/audit/VerificationAuditClient',
    wrapper: 'components/audit/VerificationAuditLazy.tsx',
    wrapperName: 'VerificationAuditLazy',
    title: 'Verification Audit & Editorial Queue (Phase 53 & 54) | Criminal Law Practice Academy',
    budgetKey: '/verification-audit/page',
  },
  {
    page: 'app/practice-tutor/page.tsx',
    client: '@/components/tutor/PracticeTutorClient',
    wrapper: 'components/tutor/PracticeTutorLazy.tsx',
    wrapperName: 'PracticeTutorLazy',
    title: 'Practice Tutor & Study Analytics (Phase 63 & 52) | Criminal Law Practice Academy',
    budgetKey: '/practice-tutor/page',
  },
  {
    page: 'app/practice-hub/page.tsx',
    client: '@/components/hub/PracticeHubClient',
    wrapper: 'components/hub/PracticeHubLazy.tsx',
    wrapperName: 'PracticeHubLazy',
    title:
      'Unified Cross-Academy Search & Criminal-Practice Topic Hubs (Demo) | Criminal Law Practice Academy',
    budgetKey: '/practice-hub/page',
  },
];

test('heavy owner/demo pages lazy-load their client, metadata verbatim', () => {
  for (const route of ROUTES) {
    const page = read(route.page);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\} from '${route.client}'`, 'm').test(page),
      `${route.page} static client import pulls the heavy library into First Load`,
    );
    assert.ok(
      page.includes(`import { ${route.wrapperName} }`),
      `${route.page} must render the tiny lazy wrapper ${route.wrapperName}`,
    );
    const wrapper = read(route.wrapper);
    assert.match(wrapper, /^'use client';/, route.wrapper);
    assert.ok(
      !new RegExp(`^import \\{[^}]*\\} from '${route.client}'`, 'm').test(wrapper),
      `${route.wrapper} static client import defeats the split`,
    );
    assert.match(wrapper, /import dynamic from 'next\/dynamic'/, route.wrapper);
    assert.ok(
      wrapper.includes(`dynamic(\n  () => import('${route.client}')`),
      `${route.wrapper} must dynamic-import ${route.client}`,
    );
    // Metadata (title + noindex) is preserved exactly.
    assert.ok(page.includes(`title: '${route.title}'`), `${route.page} title changed`);
    assert.match(page, /robots: \{\s*index: false,\s*follow: false,?\s*\}/, route.page);
  }
});

test('practice tutor lazy-loads the below-the-fold advanced panel', () => {
  const tutor = read('components/tutor/PracticeTutorClient.tsx');
  assert.ok(
    !/^import \{ AdvancedLegalTutorPanel \} from '@\/components\/tutor\/AdvancedLegalTutorPanel'/m.test(
      tutor,
    ),
    'static AdvancedLegalTutorPanel import pulls advanced-legal-tutor into the tutor chunk',
  );
  assert.match(tutor, /import dynamic from 'next\/dynamic'/);
  assert.match(
    tutor,
    /dynamic\(\s*\(\) =>\s*import\('@\/components\/tutor\/AdvancedLegalTutorPanel'\)/,
  );
  // Rendered with the same props as before.
  assert.match(
    tutor,
    /<AdvancedLegalTutorPanel language=\{language\} onLanguageChange=\{setLanguage\} \/>/,
  );
});

test('perf7 routes have ratcheted bundle budgets', () => {
  const script = read('scripts/check-route-budgets.mjs');
  for (const route of ROUTES) {
    const escaped = route.budgetKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = script.match(new RegExp(`'${escaped}': (\\d+)`));
    assert.ok(m, `${route.budgetKey} missing from route budgets`);
    // Baseline gzip was 333-356 kB with the static clients; budgets must
    // stay well below that ceiling.
    assert.ok(Number(m[1]) <= 275, `${route.budgetKey} budget ${m[1]} > 275 gzip kB`);
  }
});

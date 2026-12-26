import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('home keeps every section; below-fold sections collapse only on mobile', () => {
  const home = read('components/HomeWorkbenchClient.tsx');
  // No content deletion: all 13+ original sections still render.
  for (const name of [
    'HeroSection',
    'PracticalQuestionLauncher',
    'ContinueLearningSection',
    'CriminalRoadmapSection',
    'PracticeDirectoriesSection',
    'EvidenceSpotlightSection',
    'JudgmentsHomeSection',
    'TerminologyOfDaySection',
    'DashboardAndToolsSection',
    'StatuteTransitionSection',
    'AiChamberSection',
    'EditableDiagramStudio',
    'DraftingLabSection',
  ]) {
    assert.ok(home.includes('<' + name), name);
  }
  // Ten below-fold sections get a mobile title bar; hero/launcher/continue stay open.
  assert.equal(home.match(/<CollapsibleHomeSection /g)?.length, 10);
  // Heavy workbenches are code-split but still server-rendered (no ssr:false).
  assert.equal(home.match(/dynamic\(/g)?.length, 10); // 4 workbenches + 6 data sections (perf2 code-split EvidenceSpotlight)
  assert.ok(!home.includes('ssr: false'));
});

test('collapsible bar is mobile-only, accessible and deep-link aware', () => {
  const bar = read('components/home/CollapsibleHomeSection.tsx');
  assert.match(bar, /aria-expanded=\{open\}/);
  assert.match(bar, /aria-controls=\{panelId\}/);
  assert.match(bar, /lg:hidden/); // toggle bar hidden on desktop
  assert.match(bar, /hidden lg:block/); // panel always visible on desktop
  assert.match(bar, /max-width: 1023px/); // collapse only below lg, after hydration
  assert.match(bar, /hashchange/); // deep links auto-open their section
  assert.match(bar, /min-h-14/); // comfortable touch target
});

test('show/hide labels exist in English, Punjabi and Hindi', () => {
  const strings = read('lib/i18n/ui-strings.ts');
  for (const label of ['Show section', 'Hide section', 'ਭਾਗ ਵੇਖੋ', 'ਭਾਗ ਲੁਕਾਓ', 'भाग देखें', 'भाग छिपाएँ']) {
    assert.ok(strings.includes(label), label);
  }
});

test('mobile section padding is reduced while desktop padding is preserved', () => {
  for (const p of [
    'components/home/DashboardAndToolsSection.tsx',
    'components/home/EvidenceSpotlightSection.tsx',
    'components/home/JudgmentsHomeSection.tsx',
    'components/home/PracticeDirectoriesSection.tsx',
    'components/home/StatuteTransitionSection.tsx',
    'components/home/TerminologyOfDaySection.tsx',
    'components/CriminalRoadmapSection.tsx',
    'components/AiChamberSection.tsx',
    'components/EditableDiagramStudio.tsx',
    'components/DraftingLabSection.tsx',
  ]) {
    const src = read(p);
    assert.ok(src.includes('py-8 lg:py-16'), p);
    assert.ok(!src.includes('className="py-16 '), p);
  }
});

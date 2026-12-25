import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

test('account menu supports arrow keys, focus return and outside close', () => {
  const src = read('components/SiteHeader.tsx');
  assert.match(src, /ArrowDown/);
  assert.match(src, /ArrowUp/);
  assert.match(src, /accountButtonRef\.current\?\.focus\(\)/);
  assert.match(src, /pointerdown/);
  assert.match(src, /tabIndex=\{-1\}/);
});

test('shared tablist keyboard helper exists and is wired into key tablists', () => {
  const helper = read('components/ui/tablist-keyboard.ts');
  assert.match(helper, /ArrowRight/);
  assert.match(helper, /ArrowLeft/);
  assert.match(helper, /Home/);
  assert.match(helper, /End/);
  for (const file of [
    'components/AiChamberSection.tsx',
    'components/CriminalRoadmapSection.tsx',
    'components/chamber/ChamberWorkspaceClient.tsx',
    'components/practice-lab/LawComparisonClient.tsx',
    'components/workflows/CourtWorkflowsClient.tsx',
    'components/tutor/AdvancedLegalTutorPanel.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /handleTabListKeyDown/, file);
    assert.match(src, /tabIndex=\{[^}]*\? 0 : -1\}/, file);
  }
});

test('dialog links description and uses unique ids; search announces results', () => {
  const src = read('components/ui/AccessibleDialog.tsx');
  assert.match(src, /useId/);
  assert.match(src, /aria-describedby/);
  assert.match(src, /role="status"/);
  assert.doesNotMatch(src, /aria-labelledby="clpa-dialog-title"/);
});

test('mobile explore toggle controls the drawer', () => {
  const src = read('components/MobileNavigation.tsx');
  assert.match(src, /aria-controls="clpa-explore-drawer"/);
  assert.match(src, /id="clpa-explore-drawer"/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Residuals from the next9 audit: the last two aria-expanded disclosure
// buttons in components/ without aria-controls, plus placeholder-only
// form controls (placeholder is not an accessible name) found while
// auditing label association. Wrapping <label> association (e.g.
// admin/AdvancedReview selects) is valid HTML and needs no change.

test('DesktopSidebar collapse toggle controls the sidebar navigation', () => {
  const src = read('components/DesktopSidebar.tsx');
  assert.match(
    src,
    /aria-expanded=\{!sidebarCollapsed\}\s+aria-controls="clpa-desktop-sidebar-nav"/,
    'toggle points at the nav it collapses/expands',
  );
  assert.match(
    src,
    /<nav id="clpa-desktop-sidebar-nav" aria-label=\{strings\.chrome\.sidebarNavAria\}/,
    'nav carries the referenced id',
  );
});

test('Studio LanguageLab reveal button controls the model answer region', () => {
  const src = read('components/advanced-practice/Studio.tsx');
  assert.match(
    src,
    /aria-expanded=\{reveal\} aria-controls="studio-language-model"/,
    'reveal button points at the model answer',
  );
  assert.match(
    src,
    /\{reveal&&<div id="studio-language-model" role="status"/,
    'model answer carries the referenced id',
  );
});

test('AiChamber semantic search input has an accessible name beyond its placeholder', () => {
  const src = read('components/AiChamberSection.tsx');
  const input = src.slice(src.indexOf('value={semanticQuery}'));
  assert.match(
    input.slice(0, 600),
    /aria-label="Semantic search query"/,
    'semantic query input is labelled (English-only copy, PA/HI parity for Sim)',
  );
});

for (const [phase, file] of [
  ['18', 'components/courses/Phase18MotorAccidentsMactPanel.tsx'],
  ['19', 'components/courses/Phase19PunjabSpecialCyberFinancialPanel.tsx'],
] as const) {
  test(`Phase ${phase} study-note textarea has an accessible name beyond its placeholder`, () => {
    const src = read(file);
    const textarea = src.slice(src.indexOf('value={studyNote}'));
    assert.match(
      textarea.slice(0, 600),
      /aria-label="Optional educational study note"/,
      'study-note textarea is labelled from its existing placeholder copy (PA/HI parity for Sim)',
    );
  });
}

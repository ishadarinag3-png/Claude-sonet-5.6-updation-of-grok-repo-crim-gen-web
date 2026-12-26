import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Disclosure toggles in the academic companion panels must expose both
// aria-expanded (state) and aria-controls (the region they reveal), with a
// matching id on that region. Screen-reader users otherwise get no state
// change announcement and no programmatic link to the revealed content.
test('Phase 01 companion disclosure toggles expose expanded state and controls', () => {
  const src = read('components/AcademicPhase01CompanionPanel.tsx');
  // Main panel
  assert.match(src, /aria-expanded=\{panelOpen\}\s*\n\s*aria-controls="academic-phase-01-companion-body"/);
  assert.match(src, /id="academic-phase-01-companion-body"/);
  // Tracker + metadata sub-panels
  assert.match(src, /aria-expanded=\{showTracker\}/);
  assert.match(src, /aria-controls="academic-phase-01-companion-tracker"/);
  assert.match(src, /id="academic-phase-01-companion-tracker"/);
  assert.match(src, /aria-expanded=\{showMetadata\}/);
  assert.match(src, /aria-controls="academic-phase-01-companion-metadata"/);
  assert.match(src, /id="academic-phase-01-companion-metadata"/);
  // Per-section toggles
  assert.match(src, /aria-expanded=\{isOpen\}\s*\n\s*aria-controls=\{anchorId \+ '-body'\}/);
  assert.match(src, /id=\{anchorId \+ '-body'\}/);
});

test('Academic phases companion disclosure toggles expose expanded state and controls', () => {
  const src = read('components/AcademicPhasesCompanionPanel.tsx');
  // Metadata sub-panel (main panel already had expanded+controls)
  assert.match(src, /aria-expanded=\{showMetadata\}/);
  assert.match(src, /aria-controls=\{anchorId \+ '-metadata'\}/);
  assert.match(src, /id=\{anchorId \+ '-metadata'\}/);
  // Per-section toggles: controls id derived from the phase anchor + section
  // code so ids stay unique when several phase blocks render on one page.
  assert.match(src, /aria-expanded=\{isOpen\}\s*\n\s*aria-controls=\{anchorId \+ '-' \+ sec\.code \+ '-body'\}/);
  assert.match(src, /id=\{anchorId \+ '-' \+ sec\.code \+ '-body'\}/);
});

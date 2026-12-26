import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/CriminalRoadmapSection.tsx';

test('Criminal roadmap phase-filter tabs are wired to a labelled tabpanel', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tablist"/g), 1, 'tablist count');
  assert.equal(count(src, /role="tab"/g), 1, 'tab rendered from map');
  assert.equal(count(src, /role="tabpanel"/g), 1, 'shared panel count');

  // Each mapped phase tab carries a stable id and points at the shared panel
  // whose contents swap with the selected phase filter.
  assert.match(
    src,
    /PHASE_FILTERS\.map\(\(phase, phaseIndex\) => \([\s\S]{0,400}?id=\{`roadmap-phase-tab-\$\{phaseIndex\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls="roadmap-phase-panel"/,
    'tab has id and aria-controls for the shared panel',
  );

  // The stage selector/detail grid is the tabpanel, labelled by the
  // currently selected phase tab.
  assert.match(
    src,
    /<div\s+role="tabpanel"\s+id="roadmap-phase-panel"\s+aria-labelledby=\{`roadmap-phase-tab-\$\{PHASE_FILTERS\.indexOf\(selectedPhase\)\}`\}/,
    'panel has role=tabpanel, matching id, and aria-labelledby selected tab',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/practice-lab/LawComparisonClient.tsx';

test('Law comparison workbench tabs are wired to a labelled tabpanel', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tablist"/g), 1, 'tablist count');
  assert.equal(count(src, /role="tab"/g), 1, 'tab rendered from map');
  // Empty-state and populated branches are mutually exclusive renders of the
  // same shared panel, so both carry the panel wiring (one in DOM at a time).
  assert.equal(count(src, /role="tabpanel"/g), 2, 'shared panel branches');

  // Each mapped workbench tab carries a stable id and points at the shared
  // panel whose contents swap with the selected workbench.
  assert.match(
    src,
    /id=\{`law-comparison-tab-\$\{tab\.id\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls="law-comparison-panel"/,
    'tab has id and aria-controls for the shared panel',
  );

  // Both panel branches are labelled by the currently selected tab.
  assert.equal(
    count(
      src,
      /role="tabpanel"\s+id="law-comparison-panel"\s+aria-labelledby=\{`law-comparison-tab-\$\{activeWorkbench\}`\}/g,
    ),
    2,
    'both panel branches have role=tabpanel, matching id, and aria-labelledby selected tab',
  );
});

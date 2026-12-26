import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/workflows/CourtWorkflowsClient.tsx';

test('Court workflow tabs are wired to a labelled tabpanel', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tablist"/g), 1, 'tablist count');
  assert.equal(count(src, /role="tab"/g), 1, 'tab rendered from map');
  assert.equal(count(src, /role="tabpanel"/g), 1, 'shared panel');

  // Each mapped workflow tab carries a stable id and points at the shared
  // panel whose contents swap with the selected workflow.
  assert.match(
    src,
    /id=\{`court-workflow-tab-\$\{wf\.id\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls="court-workflow-panel"/,
    'tab has id and aria-controls for the shared panel',
  );

  // The panel is labelled by the currently selected tab.
  assert.match(
    src,
    /role="tabpanel"\s+id="court-workflow-panel"\s+aria-labelledby=\{`court-workflow-tab-\$\{activeWorkflow\.id\}`\}/,
    'panel has role=tabpanel, matching id, and aria-labelledby selected tab',
  );
});

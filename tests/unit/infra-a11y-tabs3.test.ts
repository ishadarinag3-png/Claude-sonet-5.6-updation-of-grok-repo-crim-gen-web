import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/chamber/ChamberWorkspaceClient.tsx';
const TABS = ['folders', 'chamber', 'tiers'] as const;

test('Chamber workspace tabs are wired to labelled tabpanels', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tab"/g), TABS.length, 'tab count');
  assert.equal(count(src, /role="tabpanel"/g), TABS.length, 'tabpanel count');

  for (const tab of TABS) {
    // Each tab carries a stable id and points at its panel.
    assert.match(
      src,
      new RegExp(
        `id="chamber-tab-${tab}"[\\s\\S]{0,200}?role="tab"[\\s\\S]{0,200}?aria-controls="chamber-panel-${tab}"`,
      ),
      `${tab} tab has id and aria-controls for its panel`,
    );
    // Each conditionally rendered panel is a tabpanel labelled by its tab.
    assert.match(
      src,
      new RegExp(
        `\\{activeTab === '${tab}' && \\(\\s*<div[^>]*role="tabpanel"[^>]*id="chamber-panel-${tab}"[^>]*aria-labelledby="chamber-tab-${tab}"`,
      ),
      `${tab} panel has role=tabpanel, matching id, and aria-labelledby`,
    );
  }
});

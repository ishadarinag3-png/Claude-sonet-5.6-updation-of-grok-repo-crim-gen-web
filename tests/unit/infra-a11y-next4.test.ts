import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/AiChamberSection.tsx';
const TABS = ['tutor', 'research', 'documents', 'semantic'] as const;

test('AI chamber tabs are wired to labelled tabpanels', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tab"/g), 1, 'tab rendered from map');
  assert.equal(count(src, /role="tabpanel"/g), TABS.length, 'tabpanel count');

  // Each mapped tab carries a stable id and points at its panel.
  assert.match(
    src,
    /id=\{`ai-chamber-tab-\$\{tab\.id\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls=\{`ai-chamber-panel-\$\{tab\.id\}`\}/,
    'tab has id and aria-controls for its panel',
  );

  for (const tab of TABS) {
    // Each conditionally rendered panel is a tabpanel labelled by its tab.
    assert.match(
      src,
      new RegExp(
        `\\{activeTab === '${tab}' && \\(\\s*<div[^>]*role="tabpanel"[^>]*id="ai-chamber-panel-${tab}"[^>]*aria-labelledby="ai-chamber-tab-${tab}"`,
      ),
      `${tab} panel has role=tabpanel, matching id, and aria-labelledby`,
    );
  }
});

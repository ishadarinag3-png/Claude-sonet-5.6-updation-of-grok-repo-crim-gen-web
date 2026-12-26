import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (src: string, pattern: RegExp) => [...src.matchAll(pattern)].length;

const FILE = 'components/tutor/AdvancedLegalTutorPanel.tsx';
const TABS = ['verifier', 'socratic', 'terminology', 'safety'] as const;

test('Advanced legal tutor tabs are wired to labelled tabpanels', () => {
  const src = read(FILE);

  assert.equal(count(src, /role="tablist"/g), 1, 'tablist count');
  assert.equal(count(src, /role="tab"/g), 1, 'tab rendered from map');
  assert.equal(count(src, /role="tabpanel"/g), TABS.length, 'one panel per tab');

  // Each mapped tab carries a stable id and points at its own panel.
  assert.match(
    src,
    /id=\{`phase63-tab-\$\{tab\.id\}`\}[\s\S]{0,300}?role="tab"[\s\S]{0,300}?aria-controls=\{`phase63-panel-\$\{tab\.id\}`\}/,
    'tab has id and aria-controls for its panel',
  );

  // Each conditionally rendered panel is labelled by its tab.
  for (const tab of TABS) {
    assert.match(
      src,
      new RegExp(
        `role="tabpanel"\\s+id="phase63-panel-${tab}"\\s+aria-labelledby="phase63-tab-${tab}"`,
      ),
      `${tab} panel has role=tabpanel, matching id, and aria-labelledby its tab`,
    );
  }
});

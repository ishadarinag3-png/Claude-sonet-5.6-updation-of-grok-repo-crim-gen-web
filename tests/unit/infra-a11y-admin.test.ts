import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Admin panels rendered visible <label> text as a sibling of its control
// with no htmlFor/id association (78 controls), so screen readers got no
// accessible name from the label and clicking the label did not focus the
// control. Wrapping <label> association (checkboxes) is valid HTML and is
// exempt. Every sibling label must carry htmlFor matching a unique id on
// its control; ids are panel-prefixed and stable.

const PANELS = [
  ['PrecedentGovernancePanel', 26],
  ['DailyIntakePanel', 19],
  ['LessonAuthoringPanel', 16],
  ['RevisionGovernancePanel', 8],
  ['SourceRegistryPanel', 9],
] as const;

for (const [panel, expectedSiblingLabels] of PANELS) {
  test(`${panel}: every sibling label is associated via htmlFor/id`, () => {
    const src = read(`components/admin/${panel}.tsx`);
    const labels = [...src.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)];
    const sibling = labels.filter(
      (l) => !/<(input|select|textarea)\b/.test(l[2]),
    );
    assert.equal(
      sibling.length,
      expectedSiblingLabels,
      `${panel} sibling label count`,
    );

    const unassociated: string[] = [];
    const htmlFors: string[] = [];
    for (const [, attrs, inner] of sibling) {
      const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const m =
        attrs.match(/htmlFor="([^"]+)"/) ??
        attrs.match(/htmlFor=\{`([^`]+)`\}/);
      if (!m) {
        unassociated.push(text);
        continue;
      }
      htmlFors.push(m[1]);
      const idPattern = m[1].includes('${')
        ? `id={\`${m[1]}\`}`
        : `id="${m[1]}"`;
      assert.ok(
        src.includes(idPattern),
        `${panel}: label "${text}" htmlFor ${m[1]} has matching control id`,
      );
    }
    assert.deepEqual(
      unassociated,
      [],
      `${panel} labels without htmlFor: ${unassociated.join(' | ')}`,
    );
    assert.equal(
      new Set(htmlFors).size,
      htmlFors.length,
      `${panel} htmlFor values are unique within the panel`,
    );
  });
}

test('DailyIntakePanel per-adapter selects use adapter-scoped ids', () => {
  const src = read('components/admin/DailyIntakePanel.tsx');
  for (const field of ['execution-mode', 'health-circuit']) {
    const tpl = `daily-intake-${field}-\${adapter.adapterId}`;
    assert.ok(src.includes(`htmlFor={\`${tpl}\`}`), `${field} label htmlFor`);
    assert.ok(src.includes(`id={\`${tpl}\`}`), `${field} select id`);
  }
});

test('label-less admin controls keep an aria-label accessible name', () => {
  const precedent = read('components/admin/PrecedentGovernancePanel.tsx');
  assert.match(
    precedent,
    /aria-label="Revision label"[\s\S]{0,200}value=\{revisionLabel\}/,
    'revision label input beside the review-state select is named',
  );
  const revision = read('components/admin/RevisionGovernancePanel.tsx');
  assert.match(
    revision,
    /aria-label=\{`Decision \/ verification note for \$\{rev\.title\}`\}/,
    'per-revision decision note input is named (placeholder is not a name)',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Residual from the next11 scan, verified by a fresh scan of components/ +
// app/ at b9d4b77: 62 <th> elements without a scope attribute across 12
// files (admin/plans, design-system, PunjabCriminalLaws, Phase 11/12/14/
// 15/16/17 panels, StatuteTransition, PunjabPracticeLab, PrecedentLibrary).
// Every one sat inside a <thead> as a column header — none headed its row
// and none was a <th> misused as a data cell — so each gained
// scope="col". Without scope, screen readers must guess the header/data
// association, which breaks down on the wider comparison tables.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const VALID_SCOPES = new Set(['col', 'row', 'colgroup', 'rowgroup']);

test('every <th> in components/ and app/ carries a valid scope', () => {
  const offenders: string[] = [];
  let scoped = 0;
  for (const file of [...tsxFiles('components'), ...tsxFiles('app')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf8');
    for (const match of src.matchAll(/<th\b[^>]*>/g)) {
      const tag = match[0];
      const scope = /\bscope="([^"]+)"/.exec(tag)?.[1];
      const line = src.slice(0, match.index).split('\n').length;
      if (!scope || !VALID_SCOPES.has(scope)) {
        offenders.push(`${file}:${line} ${tag.replace(/\s+/g, ' ')}`);
      } else {
        scoped += 1;
      }
    }
  }
  assert.deepEqual(offenders, [], `th without valid scope:\n${offenders.join('\n')}`);
  // 10 pre-existing scoped headers + the 62 fixed in this slice.
  assert.ok(scoped >= 72, `expected at least 72 scoped <th>, found ${scoped}`);
});

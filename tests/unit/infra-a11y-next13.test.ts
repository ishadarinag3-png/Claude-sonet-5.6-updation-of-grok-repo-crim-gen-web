import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Scan of components/ + app/ at 06e58e5 (after next12 th scope): 15 <table>
// elements, only 1 named (BilingualAudioParityPanel sr-only <caption>).
// The other 14 had no accessible name: no <caption>, aria-label or
// aria-labelledby, so screen-reader table navigation announced them as
// bare "table" with only row/column counts.
//
// Fix reuses existing visible copy only — no new strings:
// - 12 tables now use aria-labelledby pointing at the heading that already
//   labels them (an id was added to that heading where it had none;
//   StatuteTransitionSection and design-system already had heading ids).
//   Phase 13's heading is localised via pick(en, pa, hi), so its table
//   name follows the selected language for free.
// - The 2 PrecedentLibraryClient tables have no heading; each reuses the
//   exact aria-label already on its enclosing <section>
//   ("Side-by-side precedent comparison", "Official Legal Source
//   Registry"). These are pre-existing English-only strings, not new
//   copy — flagged for Sim's PA/HI pass in the commit message.
// No table is layout-only (none uses role="presentation"), so the
// residual list is empty: every table must be named.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

test('every <table> in components/ and app/ has an accessible name', () => {
  const offenders: string[] = [];
  let named = 0;
  for (const file of [...tsxFiles('components'), ...tsxFiles('app')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf8');
    for (const match of src.matchAll(/<table\b[^>]*>/g)) {
      const tag = match[0];
      const line = src.slice(0, match.index).split('\n').length;
      // A <caption> as first child (before <thead>/<tbody>) names the table.
      const after = src.slice(match.index + tag.length, match.index + tag.length + 800);
      const beforeBody = after.split(/<thead|<tbody/)[0];
      const hasCaption = /<caption\b/.test(beforeBody);
      const labelledby = /\baria-labelledby="([^"]+)"/.exec(tag)?.[1];
      const hasLabel = /\baria-label=/.test(tag);
      if (hasCaption || hasLabel) {
        named += 1;
      } else if (labelledby) {
        // The referenced id must exist in the same file, otherwise the
        // accessible name silently resolves to nothing.
        if (src.includes(`id="${labelledby}"`)) {
          named += 1;
        } else {
          offenders.push(`${file}:${line} aria-labelledby="${labelledby}" has no matching id`);
        }
      } else {
        offenders.push(`${file}:${line} ${tag.replace(/\s+/g, ' ')}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `tables without accessible name:\n${offenders.join('\n')}`);
  // 1 pre-existing captioned table + the 14 fixed in this slice.
  assert.ok(named >= 15, `expected at least 15 named <table>, found ${named}`);
});

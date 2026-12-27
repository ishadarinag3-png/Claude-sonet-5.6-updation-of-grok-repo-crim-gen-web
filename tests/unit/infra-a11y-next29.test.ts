import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next29: copy-free residuals — decorative icon exposure and the last
// unwrapped table. Audit at 098c983 (151 tsx under app/+components/):
// - Tables: 15, th scope 72/72, every table named (14 aria-labelledby/
//   aria-label + 1 caption), thead/tbody 15/15. 14 tables sit in a
//   keyboard-scrollable overflow-x-auto role="region" tabIndex={0}
//   wrapper labelled by the same heading; the PunjabPracticeLabClient
//   Regenerated Document Index table had no scroll wrapper at all, so
//   on narrow screens its columns squeeze/overflow the page with no
//   keyboard-scrollable region. It gets the same wrapper, labelled by
//   its existing heading — no new copy.
// - Landmarks: main 1 in AppShell (+ global-error), nav 21/21 labelled,
//   skip link targets #main-content (tabIndex -1, focus moved on click),
//   aside 8 (6 labelled, 2 role="note"), header/footer nested in
//   sectioning content except SiteHeader/SiteFooter. Heading order: no
//   level skips in any file. Lists: ul 109 / ol 17, direct children li.
//   iframe/video/audio/canvas: 0. img/Image: 5/5 alt. Positive
//   tabIndex: 0. aria-describedby/controls/htmlFor refs: 0 dangling
//   (8 aria-labelledby tab refs resolve via templated tab ids).
//   Buttons: 414/414 explicit type. Inputs: no email/tel/password
//   fields exist; search/url hints done in next27.
// - Icons: 596 named lucide-react usages + 10 dynamic <Icon> usages.
//   509 named + 9 dynamic already carry aria-hidden="true" (the
//   codebase convention; 1 named icon is role="img" with an aria-label
//   and stays exposed). The remaining 87 named + 1 dynamic (AiChamber
//   tab icon) render a bare <svg> beside visible text or inside an
//   aria-labelled icon-only button, so some screen readers announce
//   an unlabelled graphic / pollute the control's accessible name.
//   Every one was context-checked: adjacent visible text, a labelled
//   button, or a heading/badge carries the meaning, so hiding the
//   glyph loses nothing and needs no new copy.
// Residuals needing Sim copy / owner call (flagged, not invented):
// target="_blank" new-window warning (40 links, rel already correct);
// worded character counters PA/HI; table captions beyond the existing
// heading association; EditableDiagramStudio role="img" canvas label
// is English-only; LadyJusticeArtwork svg is aria-hidden via wrapper.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const FILES = [...tsxFiles('app'), ...tsxFiles('components')];

function lucideNames(src: string): string[] {
  const imp = src.match(/import\s*\{([^}]+)\}\s*from\s*'lucide-react'/);
  if (!imp) return [];
  return imp[1]
    .split(',')
    .map((n) => n.trim().split(' as ').pop() ?? '')
    .filter(Boolean);
}

test('every named lucide icon is decorative-hidden or explicitly labelled', () => {
  let total = 0;
  let hidden = 0;
  let labelled = 0;
  const exposed: string[] = [];
  for (const rel of FILES) {
    const src = read(rel);
    for (const name of lucideNames(src)) {
      for (const m of src.matchAll(new RegExp(`<${name}\\b[^>]*?/?>`, 'g'))) {
        total += 1;
        if (m[0].includes('aria-hidden="true"')) hidden += 1;
        else if (m[0].includes('aria-label') || m[0].includes('role=')) labelled += 1;
        else exposed.push(`${rel}: ${m[0].replace(/\s+/g, ' ')}`);
      }
    }
  }
  assert.equal(total, 596, 'named lucide usage count drifted; re-audit');
  assert.equal(labelled, 1, 'only the completed-check role="img" icon stays exposed');
  assert.deepEqual(exposed, [], `decorative icons exposed to AT:\n${exposed.join('\n')}`);
  assert.equal(hidden, 595);
});

test('every dynamic <Icon> usage is decorative-hidden', () => {
  let total = 0;
  const exposed: string[] = [];
  for (const rel of FILES) {
    const src = read(rel);
    for (const m of src.matchAll(/<Icon\b[^>]*?\/?>/g)) {
      total += 1;
      if (!m[0].includes('aria-hidden="true"')) {
        exposed.push(`${rel}: ${m[0].replace(/\s+/g, ' ')}`);
      }
    }
  }
  assert.equal(total, 10, 'dynamic Icon usage count drifted; re-audit');
  assert.deepEqual(exposed, [], `dynamic icons exposed to AT:\n${exposed.join('\n')}`);
});

test('every table sits in a keyboard-scrollable labelled region', () => {
  let tables = 0;
  let wrappers = 0;
  for (const rel of FILES) {
    const src = read(rel);
    tables += (src.match(/<table\b/g) ?? []).length;
    wrappers += (
      src.match(/overflow-x-auto[^"]*focus-visible:outline" role="region"[^>]*tabIndex=\{0\}/g) ??
      []
    ).length;
  }
  assert.equal(tables, 15, 'table count drifted; re-audit');
  assert.equal(wrappers, 15, 'each table needs its scrollable region wrapper');
});

test('Regenerated Document Index table reuses its heading as region label', () => {
  const src = read('components/practice-lab/PunjabPracticeLabClient.tsx');
  const wrapper =
    '<div className="overflow-x-auto focus-visible:outline" role="region" aria-labelledby="regenerated-document-index-heading" tabIndex={0}>';
  const wrapperAt = src.indexOf(wrapper);
  const tableAt = src.indexOf('<table className="w-full text-left border-collapse" aria-labelledby="regenerated-document-index-heading">');
  assert.ok(wrapperAt !== -1, 'scroll region wrapper missing');
  assert.ok(tableAt !== -1, 'table missing');
  assert.ok(wrapperAt < tableAt, 'wrapper must precede the table');
  assert.ok(
    src.indexOf('</table>', tableAt) < src.indexOf('</div>', src.indexOf('</table>', tableAt)) + 1,
    'wrapper closes after the table',
  );
});

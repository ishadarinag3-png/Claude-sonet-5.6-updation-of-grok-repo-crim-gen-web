import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// next21 audit at 98df642 (app/ + components/, excl. app/api; 138 files).
// Already-guarded classes re-checked and clean: aria-hidden on focusable
// (0), positive tabIndex (0), generic link text (0), iframe/video/audio/
// canvas (0), autoFocus/accessKey (0), dialogs (2, both aria-modal +
// labelledby), progressbars (2, both valuenow/min/max + label),
// details/summary (5/5), fieldset/legend (16/16), nav landmarks (21,
// all aria-labelled), viewport zoom (not disabled).
// Genuine residual: breadcrumb trails. All 5 breadcrumb <nav>s
// (shared Breadcrumbs, JudgmentsPortalClient, 3 advanced-practice
// pages) rendered their trail as bare links/spans with no list
// structure, so assistive tech got no item count or position
// (WAI APG breadcrumb pattern: nav > ol > li). The 3 hand-rolled
// advanced-practice trails additionally had no aria-current="page"
// on the current item and exposed the "/" separators to AT.
// Fix is markup-only: ol/li wrappers carrying the same flex/gap
// classes, aria-hidden separators, aria-current on the current
// item. No copy, design or language change; the advanced-practice
// "Breadcrumb" aria-labels remain English-only for Sim's PA/HI pass.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === join('app', 'api')) continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

const breadcrumbNavs = () => {
  const found: Array<{ file: string; body: string }> = [];
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf-8');
    for (const m of src.matchAll(/<nav\b[^>]*aria-label=(?:"Breadcrumb"|\{[^}]*breadcrumbAria\})[^>]*>([\s\S]*?)<\/nav>/g)) {
      found.push({ file, body: m[1] });
    }
  }
  return found;
};

test('next21: every breadcrumb trail is an ordered list with a current page', () => {
  const navs = breadcrumbNavs();
  assert.equal(navs.length, 5, `expected 5 breadcrumb navs, found ${navs.length}`);
  for (const { file, body } of navs) {
    assert.match(body, /<ol\b/, `${file}: breadcrumb trail must be an <ol>`);
    assert.match(body, /<li\b/, `${file}: breadcrumb items must be <li>`);
    assert.match(body, /aria-current=/, `${file}: current breadcrumb needs aria-current`);
    const visible = body.replace(/<span aria-hidden="true">\/<\/span>/g, '');
    assert.doesNotMatch(visible, />\s*\/\s*</, `${file}: "/" separator must be aria-hidden, not bare text`);
  }
});

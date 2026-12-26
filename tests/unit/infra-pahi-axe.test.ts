import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

// Axe label-content-name-mismatch (PA/HI desktop, 10 guest routes):
// SiteHeader brand link shows visible text "CLPA" (mobile) and
// "Criminal Law Practice Academy" (desktop). WCAG 2.5.3 / axe require the
// visible text to be contained in the accessible name (aria-label) in
// every language, otherwise voice-control users cannot target it.
describe('brand home aria-label contains visible brand text', () => {
  test('header still renders both visible brand forms', () => {
    const header = readFileSync(join(process.cwd(), 'components/SiteHeader.tsx'), 'utf8');
    assert.match(header, />CLPA</);
    assert.match(header, />Criminal Law Practice Academy</);
    assert.match(header, /aria-label=\{strings\.chrome\.brandHomeAria\}/);
  });

  for (const lang of ['en', 'pa', 'hi'] as const) {
    test(`${lang} brandHomeAria contains visible desktop and mobile text`, () => {
      const aria = getUiStrings(lang).chrome.brandHomeAria;
      assert.ok(aria.includes('Criminal Law Practice Academy'), `${lang}: ${aria}`);
      assert.ok(aria.includes('CLPA'), `${lang}: ${aria}`);
    });
  }

  test('PA/HI keep localised home suffix', () => {
    assert.match(getUiStrings('pa').chrome.brandHomeAria, /[\u0A00-\u0A7F]/);
    assert.match(getUiStrings('hi').chrome.brandHomeAria, /[\u0900-\u097F]/);
  });
});

// Same WCAG 2.5.3 rule for the other shared-chrome controls whose
// aria-label overrides visible text: header search (visible nav.search +
// "Ctrl K" on desktop) and mobile explore/search. The composed accessible
// name must start with / contain the visible label in every language.
describe('shared chrome aria-labels contain visible text', () => {
  test('header and mobile compose labels from visible nav text', () => {
    const header = readFileSync(join(process.cwd(), 'components/SiteHeader.tsx'), 'utf8');
    const mobile = readFileSync(join(process.cwd(), 'components/MobileNavigation.tsx'), 'utf8');
    assert.match(header, /aria-label=\{`\$\{strings\.nav\.search\} Ctrl K — \$\{strings\.chrome\.openGlobalSearch\}`\}/);
    assert.match(mobile, /aria-label=\{`\$\{strings\.nav\.explore\} — \$\{strings\.chrome\.toggleExploreDrawer\}`\}/);
    assert.match(mobile, /aria-label=\{`\$\{strings\.nav\.search\} — \$\{strings\.chrome\.openGlobalSearch\}`\}/);
  });

  for (const lang of ['en', 'pa', 'hi'] as const) {
    test(`${lang} composed chrome labels contain visible text`, () => {
      const s = getUiStrings(lang);
      const headerSearch = `${s.nav.search} Ctrl K — ${s.chrome.openGlobalSearch}`;
      assert.ok(headerSearch.startsWith(s.nav.search));
      assert.ok(headerSearch.includes('Ctrl K'));
      assert.ok(`${s.nav.explore} — ${s.chrome.toggleExploreDrawer}`.startsWith(s.nav.explore));
      assert.ok(`${s.nav.search} — ${s.chrome.openGlobalSearch}`.startsWith(s.nav.search));
      // Localised suffixes, not English leftovers, in PA/HI.
      if (lang === 'pa') assert.match(s.chrome.openGlobalSearch, /[\u0A00-\u0A7F]/);
      if (lang === 'hi') assert.match(s.chrome.openGlobalSearch, /[\u0900-\u097F]/);
    });
  }
});

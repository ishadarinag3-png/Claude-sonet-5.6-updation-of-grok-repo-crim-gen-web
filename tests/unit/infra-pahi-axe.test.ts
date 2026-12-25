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

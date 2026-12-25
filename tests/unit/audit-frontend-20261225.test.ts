import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Frontend/i18n/a11y audit 2026-12-25 (monkey/audit-frontend-20261225).
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('audit frontend 2026-12-25', () => {
  test('chamber plan tagline makes no verified-precedent claim while Level A is 0', () => {
    const src = read('lib/chamber-workspace.ts');
    assert.doesNotMatch(src, /verified precedent research/i);
    assert.doesNotMatch(src, /ਪ੍ਰਮਾਣਿਤ ਨਜ਼ੀਰ ਖੋਜ/);
    assert.doesNotMatch(src, /सत्यापित नज़ीर शोध/);
    assert.match(src, /precedent research with verification status/i);
  });

  test('404 page is trilingual EN/PA/HI with 44px link targets', () => {
    const src = read('app/not-found.tsx');
    assert.match(src, /lang="pa"/);
    assert.match(src, /lang="hi"/);
    assert.match(src, /[\u0A00-\u0A7F]/, 'Gurmukhi copy present');
    assert.match(src, /[\u0900-\u097F]/, 'Devanagari copy present');
    const links = src.match(/<Link[\s\S]*?className="([^"]+)"/g) ?? [];
    assert.ok(links.length >= 3);
    for (const link of links) assert.match(link, /min-h-11/, link);
  });

  test('header account menu exposes popup semantics and closes on Escape', () => {
    const src = read('components/SiteHeader.tsx');
    assert.match(src, /aria-haspopup="menu"/);
    assert.match(src, /aria-controls="clpa-account-menu"/);
    assert.match(src, /id="clpa-account-menu"/);
    assert.match(src, /role="menu"/);
    assert.match(src, /Escape/);
  });

  test('footer navigation and official-source links meet minimum target size', () => {
    const src = read('components/SiteFooter.tsx');
    // Every footer Link/anchor class must carry a padded inline-flex target,
    // not bare text-height links (~20px) on mobile.
    const classes = [...src.matchAll(/className="([^"]*hover:text-\[var\(--link-color\)\][^"]*)"/g)].map((m) => m[1]);
    assert.ok(classes.length >= 8, `footer links found: ${classes.length}`);
    for (const cls of classes) assert.match(cls, /inline-flex[^"]*py-1\.5|min-h-11/, cls);
  });
});

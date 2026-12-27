import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf14: at 8bda902 all 38 page routes were already budgeted and
// measured 104-108 gzip kB page-entry (shared First Load 105 kB), so
// no route remained to lazy-split; the next lever named by perf13 was
// the shared shell. Asset audit: images already use next/image with
// AVIF/WebP + sizes and priority only above the fold; CSS is ~17 gzip
// kB. Font preloads were the waste: five faces (~185 kB woff2) were
// forced ahead of LCP content on every route, including Source Serif
// italic (~50 kB, never LCP text) and Noto Sans Gurmukhi (~32 kB,
// default language is English; Devanagari/mono already preload:false).
// Both now load on demand via @font-face (unicode-range, display:
// swap). Families, weights, styles, subsets and CSS variables are
// verbatim — loading strategy only, no design/content/language change.

function fontBlock(layout: string, constName: string): string {
  const match = layout.match(new RegExp(`const ${constName} = [\\s\\S]*?\\n\\}\\);`));
  assert.ok(match, `app/layout.tsx must define ${constName}`);
  return match[0];
}

test('only LCP faces preload: display, serif normal and sans', () => {
  const layout = read('app/layout.tsx');
  for (const name of ['cinzel', 'sourceSerif', 'jakarta']) {
    assert.ok(!fontBlock(layout, name).includes('preload: false'), `${name} is above-the-fold text and keeps its preload`);
  }
  for (const name of ['sourceSerifItalic', 'ibmMono', 'notoGurmukhi', 'notoDevanagari']) {
    assert.ok(fontBlock(layout, name).includes('preload: false'), `${name} must not force a preload on every route`);
  }
});

test('font families, weights, styles and variables are verbatim', () => {
  const layout = read('app/layout.tsx');
  const serifNormal = fontBlock(layout, 'sourceSerif');
  const serifItalic = fontBlock(layout, 'sourceSerifItalic');
  for (const block of [serifNormal, serifItalic]) {
    assert.match(block, /Source_Serif_4\(\{/);
    assert.ok(block.includes("subsets: ['latin']"));
    assert.ok(block.includes("weight: ['400', '500', '600', '700']"));
    assert.ok(block.includes("variable: '--font-serif'"));
    assert.ok(block.includes("display: 'swap'"));
  }
  assert.ok(!serifNormal.includes('style:'), 'normal face is the next/font default style');
  assert.ok(serifItalic.includes("style: ['italic']"), 'italic face must still be declared, only unpreloaded');

  const gurmukhi = fontBlock(layout, 'notoGurmukhi');
  assert.match(gurmukhi, /Noto_Sans_Gurmukhi\(\{/);
  assert.ok(gurmukhi.includes("subsets: ['gurmukhi']"));
  assert.ok(gurmukhi.includes("weight: ['400', '500', '600', '700']"));
  assert.ok(gurmukhi.includes("variable: '--font-gurmukhi'"));
  assert.ok(gurmukhi.includes("display: 'swap'"));

  for (const variable of [
    'cinzel.variable',
    'sourceSerif.variable',
    'sourceSerifItalic.variable',
    'jakarta.variable',
    'ibmMono.variable',
    'notoGurmukhi.variable',
    'notoDevanagari.variable',
  ]) {
    assert.ok(layout.includes(variable), `html className must keep ${variable}`);
  }
});

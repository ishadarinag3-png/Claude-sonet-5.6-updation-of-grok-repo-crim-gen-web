import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Regression: http-smoke homepage assertion (line 33) requires the Punjabi
// Gurmukhi scales term on the default (English) homepage. P02.09 bilingual
// terminology is "ਤੱਕੜੀ — Scales of Justice" in English mode; localising
// label.scales per-language (f4ca536) dropped the Punjabi term from the
// English render, so SSR HTML no longer contained it.
describe('Lady Justice bilingual scales terminology', () => {
  const src = readFileSync(
    join(process.cwd(), 'components/LadyJusticeArtwork.tsx'),
    'utf8'
  );

  test('English render shows ਤੱਕੜੀ with lang="pa" alongside Scales of Justice', () => {
    assert.match(src, /lang="pa"[^>]*>\s*ਤੱਕੜੀ/);
    assert.match(src, /Scales of Justice/);
  });

  test('PA/HI localised scales labels are preserved', () => {
    assert.ok(src.includes('ਤੱਕੜੀ — ਨਿਆਂ ਦੀ ਤੱਕੜੀ'));
    assert.ok(src.includes('तराज़ू — न्याय का तराज़ू'));
  });
});

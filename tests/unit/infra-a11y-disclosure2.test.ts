import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Disclosure toggles must expose aria-expanded (state) and aria-controls
// (the region they reveal), with a matching id on that region, so
// screen-reader users get the state change and a programmatic link to
// the revealed content.
test('judgment detail report-correction toggle exposes expanded state and controls', () => {
  const src = read('components/JudgmentDetailClient.tsx');
  assert.match(src, /aria-expanded=\{showReport\}/);
  assert.match(src, /aria-controls="judgment-report-correction"/);
  assert.match(src, /id="judgment-report-correction"/);
});

test('FIR evidence glossary toggle exposes expanded state and controls', () => {
  const src = read('components/analysis/FirEvidenceAnalysisClient.tsx');
  assert.match(src, /aria-expanded=\{showGlossary\}/);
  assert.match(src, /aria-controls="fir-evidence-glossary"/);
  assert.match(src, /id="fir-evidence-glossary"/);
});

test('advocate diary add-matter toggle exposes expanded state and controls', () => {
  const src = read('components/diary/AdvocateDiaryClient.tsx');
  assert.match(src, /aria-expanded=\{showAddMatter\}/);
  assert.match(src, /aria-controls="diary-add-matter-form"/);
  assert.match(src, /id="diary-add-matter-form"/);
});

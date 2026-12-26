import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../components/PrecedentInspectorPanel.tsx', import.meta.url), 'utf8');
const uiStrings = readFileSync(new URL('../../lib/i18n/ui-strings.ts', import.meta.url), 'utf8');

describe('P07.10 — Citation Inspector review-state safeguards', () => {
  it('clears previous citation results and manual checks when input changes', () => {
    assert.match(source, /const handleCitationChange[\s\S]*?setResult\(null\)[\s\S]*?setCheckedSteps\(\{\}\)/);
    assert.match(source, /onChange=\{handleCitationChange\}/);
  });

  it('does not present manual checks as verified legal authority', () => {
    // Chrome localised 2026-12-26 (infra-i18n-residual7): the counter and
    // disclaimer now live in lib/i18n/ui-strings precedentInspector (EN
    // byte-identical) and the panel renders them from there.
    assert.match(source, /strings\.checklistCount/);
    assert.match(source, /strings\.introAfter/);
    assert.match(uiStrings, /checklistCount: 'Checklist: \{completed\}\/\{total\} checked'/);
    assert.match(uiStrings, /Format recognition is not legal verification/);
  });

  it('disables checklist toggles until a citation format is recognized', () => {
    assert.match(source, /const canCheck = result !== null && result.detectedFormat !== 'UNRECOGNIZED'/);
    assert.match(source, /disabled=\{!canCheck\}/);
    assert.match(source, /if \(!canCheck\) return;/);
  });
});

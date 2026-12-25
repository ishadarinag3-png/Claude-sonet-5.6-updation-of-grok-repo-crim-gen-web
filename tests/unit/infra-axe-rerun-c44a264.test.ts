import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const report = readFileSync(
  join(process.cwd(), 'reports/AXE-RERUN-2026-12-25-c44a264.md'),
  'utf8',
);

describe('axe rerun evidence at c44a264', () => {
  it('records exact 60-combination zero-violation result with scope limits', () => {
    assert.ok(report.includes('c44a264'));
    assert.ok(report.includes('EN 0/20, PA 0/20, HI 0/20'));
    assert.ok(report.includes('total 0\nacross 60 combinations'));
    assert.ok(report.includes('incomplete EN 3, PA 2, HI 2'));
    assert.ok(report.includes('initial DOM after ~2.5s settle only'));
    assert.ok(report.includes('no screenshots this run'));
    assert.ok(report.includes('per-device QA and Sim sign-off remain open'));
    assert.ok(report.includes('Phases 0/65 verified'));
  });
});

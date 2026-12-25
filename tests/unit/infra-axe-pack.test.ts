import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const report = readFileSync(
  join(process.cwd(), 'reports/AXE-PACK-2026-12-25-811b6d0.md'),
  'utf8',
);

describe('axe/screenshot pack evidence at 811b6d0', () => {
  it('records exact 60-combination zero-violation result with scope limits', () => {
    assert.ok(report.includes('811b6d0'));
    assert.ok(report.includes('EN 0/20, PA 0/20, HI 0/20'));
    assert.ok(report.includes('total 0 across 60'));
    assert.ok(report.includes('120/120 ok, all HTTP 200'));
    assert.ok(report.includes('initial DOM after ~2.5s settle only'));
    assert.ok(report.includes('per-device QA and'));
    assert.ok(report.includes('Sim sign-off remain open'));
    assert.ok(report.includes('Phases 0/65 verified'));
  });
});

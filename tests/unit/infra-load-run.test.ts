import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const report = readFileSync(
  join(process.cwd(), 'reports/LOAD-RUN-2026-12-25-78f3ce5.md'),
  'utf8',
);

describe('recorded localhost load run at 78f3ce5', () => {
  it('records exact per-route p50/p95/p99 with zero errors', () => {
    assert.ok(report.includes('canonical `78f3ce5`'));
    assert.ok(report.includes('| `/` | 213.51 | 391.81 | 446.87 |'));
    assert.ok(report.includes('| `/judgments` | 211.19 | 398.91 | 489.49 |'));
    assert.ok(report.includes('| `/api/health` | 18.23 | 72.94 | 102.67 |'));
    assert.ok(report.includes('total 200/200, errors 0, error rate 0'));
    assert.ok(report.includes('p50 205.29, p95 810.19, p99 1,309.78'));
  });

  it('keeps localhost-only scope and honest gates', () => {
    assert.ok(report.includes('no external, staging or'));
    assert.ok(report.includes('production load was generated'));
    assert.ok(report.includes('payments and external AI stayed'));
    assert.ok(report.includes('Phases 0/65 verified'));
    assert.ok(report.includes('Gate 0 open'));
    assert.ok(report.includes('Level A 0'));
    assert.ok(report.includes('rules'));
    assert.ok(report.includes('undeployed'));
  });
});

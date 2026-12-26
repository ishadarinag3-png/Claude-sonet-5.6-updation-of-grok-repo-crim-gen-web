import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const scorecard = readFileSync(
  join(process.cwd(), 'reports/INFRASTRUCTURE-SCORECARD.md'),
  'utf8',
);

describe('infrastructure scorecard exact denominators', () => {
  it('headline verified phases and frozen commercial gates stay exact', () => {
    assert.ok(scorecard.includes('Verified phases: 0/65 = 0%'));
    assert.ok(scorecard.includes('Commercial launch gates closed: 0/12 = 0%'));
    assert.ok(scorecard.includes('CLPA-LAUNCH-GATES-2026-12-25 v1'));
    assert.ok(scorecard.includes('Denominator: 12 gates'));
    assert.ok(scorecard.includes('No partial credit'));
  });

  it('subsystem weights sum to the 100-point denominator', () => {
    const subsystemSection = scorecard.split('## Phase denominator')[0];
    const rows = [...subsystemSection.matchAll(/^\| [^|]+ \| (\d+) \| \d+% \| \d+% \|/gm)];
    assert.equal(rows.length, 12);
    assert.equal(rows.reduce((sum, row) => sum + Number(row[1]), 0), 100);
    assert.ok(scorecard.includes('75.6/100'));
    assert.ok(scorecard.includes('48.4/100'));
    assert.ok(scorecard.includes('internal estimate'));
    assert.ok(scorecard.includes('Scorecard method v1'));
    assert.ok(scorecard.includes('not frozen before first scoring'));
    assert.ok(scorecard.includes('Never shorten subsystem-verified'));
    assert.ok(scorecard.includes('Mapping to the 65 phases'));
    assert.ok(scorecard.includes('1355/1355'));
    assert.ok(scorecard.includes('116/116 at `158f663`'));
  });

  it('reviewability register names assigner, rubric, evidence, sensitivity and baseline', () => {
    for (const required of [
      'Reviewability register',
      'Weight table — assigner and freeze status',
      'Muse scorecard lane',
      'not Babbu, not Knight King, not Sim',
      'Scoring rubric (method v1)',
      'Evidence links per subsystem item',
      'Sensitivity — worked arithmetic',
      'Method v1 baseline note',
      '74.3/100',
      '47.4/100',
      'estimates labelled only',
      'Test-jump category record',
      '79.9',
      '89.9',
      '50.8',
      '60.8',
    ]) {
      assert.ok(scorecard.includes(required), `missing: ${required}`);
    }
    // One evidence row per subsystem, each carrying a relative evidence link.
    const evidenceSection = scorecard.split('Evidence links per subsystem item')[1].split('Sensitivity — worked arithmetic')[0];
    const evidenceRows = evidenceSection.split('\n').filter((line) => line.startsWith('| ') && line.includes(']('));
    assert.equal(evidenceRows.length, 12);
  });

  it('phase distribution denominator is 65 and content stays separate', () => {
    for (const fraction of ['0/65', '2/65', '53/65', '6/65', '3/65', '1/65']) {
      assert.ok(scorecard.includes(fraction === '0/65' ? '0/65 = 0%' : fraction.replace('/', ' | ')));
    }
    assert.ok(scorecard.includes('never blended into infrastructure percentages'));
    assert.ok(scorecard.includes('Level A official-verified | 0'));
    assert.ok(scorecard.includes('Live pilot Level B | 10,731'));
    assert.ok(scorecard.includes('V2-full Level B (separate corpus) | 10,508'));
    assert.ok(scorecard.includes('In-app sample/draft records | 25'));
  });
});

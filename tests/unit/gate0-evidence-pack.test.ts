import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const pack = readFileSync(
  join(process.cwd(), 'reports/GATE0-PER-SOURCE-EVIDENCE-PACK-2026-12-25.md'),
  'utf8',
);

describe('Gate 0 per-source evidence pack checklist', () => {
  it('covers capture protocol, tracker, counsel questions and Sim tasks', () => {
    for (const heading of [
      'Evidence capture protocol',
      'Master evidence tracker',
      'Per-source evidence checklists',
      'Consolidated counsel question bank',
      'Sim task list (priority order)',
      'Evidence index placeholders',
      'Pack completion definition',
    ]) {
      assert.ok(pack.includes(heading), `missing section: ${heading}`);
    }
  });

  it('has a checklist for every register source, statuses unchanged', () => {
    for (const id of [
      'G0-SRC-001', 'G0-SRC-002', 'G0-SRC-003', 'G0-SRC-004',
      'G0-SRC-005', 'G0-SRC-006', 'G0-SRC-007', 'G0-SRC-008',
      'G0-SRC-009', 'G0-SRC-010', 'G0-SRC-011', 'G0-SRC-012',
    ]) {
      assert.ok(pack.includes(id), `missing source: ${id}`);
    }
    for (const status of [
      'Blocked pending terms/reuse review',
      'Blocked — official/licensed/manual channel only',
      'Blocked pending reuse review',
      'Blocked pending terms review',
      'Deferred',
      'CC-BY-4.0 stated; underlying-rights position for counsel',
      'Prohibited for this product',
      'Rights/provenance unverified; not a primary source',
      'Proprietary editorial material; never copy',
      'Not started',
    ]) {
      assert.ok(pack.includes(status), `missing unchanged status: ${status}`);
    }
  });

  it('keeps terms-capture placeholders blank for Sim to fill', () => {
    for (const field of [
      'Terms capture location: TBD',
      'Captured date/time (IST): TBD',
      'SHA-256: TBD',
      'Captured by: TBD',
      'Sim review / date: TBD',
      'Counsel answer / date: TBD',
    ]) {
      assert.ok(pack.includes(field), `missing placeholder: ${field}`);
    }
    assert.ok((pack.match(/TBD/g) ?? []).length >= 60);
  });

  it('invents no legal advice, clearance or gate closure', () => {
    assert.ok(pack.includes('not legal advice'));
    assert.ok(pack.includes('Gate 0 remains open'));
    assert.ok(pack.includes('No source is cleared'));
    assert.ok(pack.includes('Level A remains 0'));
    assert.ok(pack.includes('CAPTCHA must never be bypassed'));
    assert.ok(pack.includes('Vaquill must not be used'));
    assert.ok(!/counsel (has|have) signed off/i.test(pack));
    assert.ok(!/Gate 0 (is|was) closed/i.test(pack));
    assert.ok(!/approved for (bulk|commercial|paid)/i.test(pack));
    assert.ok(!/(?<!No )source (is|was) cleared/i.test(pack));
  });
});

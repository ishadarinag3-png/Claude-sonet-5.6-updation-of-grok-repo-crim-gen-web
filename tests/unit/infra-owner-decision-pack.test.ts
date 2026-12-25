import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const pack = readFileSync(
  join(process.cwd(), 'reports/OWNER-DECISION-PACK-2026-12-25.md'),
  'utf8',
);

describe('owner decision pack', () => {
  it('covers every owner-retained decision area', () => {
    for (const heading of [
      'Gate 0 counsel',
      'Level A official-copy access',
      'Privacy review ownership',
      'Pricing, professional conduct, tax and consumer policy',
      'Owner UID pin and custom claim',
      'Firestore rules deployment',
      'Staging environment',
      'Backup storage',
      'IBM Bob route',
      'Knight King repository access',
    ]) {
      assert.ok(pack.includes(heading), `missing section: ${heading}`);
    }
  });

  it('invents no decision and keeps honest gates', () => {
    assert.ok(pack.includes('No decision in this pack is made'));
    assert.ok(pack.includes('Verified phases: 0/65 = 0%'));
    assert.ok(pack.includes('Commercial launch gates closed: 0/12 = 0%'));
    assert.ok(pack.includes('Level A remains 0'));
    assert.ok(pack.includes('Payments and external AI remain OFF'));
    assert.ok(pack.includes('Firestore rules remain undeployed'));
    assert.ok(pack.includes('Bob remains at 0 commits'));
    assert.ok(!/owner (has )?approved (live|production|deployment|payments)/i.test(pack));
  });

  it('states costs as ranges or quote-required, never invented prices', () => {
    assert.ok(pack.includes('quote required'));
    assert.ok(pack.includes('$20-80/mo'));
    assert.ok(pack.includes('example ₹149/₹299/₹999'));
    assert.ok(pack.includes('not owner-approved pricing'));
  });
});

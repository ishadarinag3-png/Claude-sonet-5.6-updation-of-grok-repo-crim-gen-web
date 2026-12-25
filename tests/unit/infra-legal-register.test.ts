import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const register = readFileSync(
  join(process.cwd(), 'reports/GATE0-LEGAL-REGISTER-TEMPLATE-2026-12-25.md'),
  'utf8',
);

describe('Gate 0 legal register template', () => {
  it('covers source legality, privacy and counsel evidence sections', () => {
    for (const heading of [
      'Source inventory summary',
      'Per-source evidence entry',
      'Copyright, compilation and editorial-rights questions for counsel',
      'Privacy and anonymisation evidence checklist',
      'Acquisition conduct checklist',
      'Commercial use and public-claims checklist',
      'Counsel engagement pack and sign-off record',
      'Owner and Sim sign-off matrix',
      'Gate 0 closure criteria',
      'Evidence index',
    ]) {
      assert.ok(register.includes(heading), `missing section: ${heading}`);
    }
  });

  it('names the known sources and hard prohibitions', () => {
    for (const term of [
      'Supreme Court of India / DigiSCR',
      'Punjab & Haryana High Court',
      'eCourts',
      'India Code',
      'NJDG',
      'vanga/Dattam',
      'Vaquill',
      'NyayaShastra',
      'SCC Online',
      'Manupatra',
      'Law Finder',
      'CAPTCHA must never be bypassed',
      'must not be used for the competing commercial search/RAG product',
    ]) {
      assert.ok(register.includes(term), `missing term: ${term}`);
    }
  });

  it('has fillable owner, Sim and counsel fields left blank', () => {
    for (const field of [
      'Owner (Babbu) name / signature / date: TBD',
      'Sim register preparer / reviewer / date: TBD',
      'Counsel name / firm: TBD',
      'Counsel sign-off date: TBD',
      'Opinion / sign-off document hash (SHA-256): TBD',
      'Privacy disposition owner: TBD',
    ]) {
      assert.ok(register.includes(field), `missing blank field: ${field}`);
    }
    assert.ok((register.match(/TBD/g) ?? []).length >= 40);
  });

  it('invents no legal advice, sign-off or gate closure', () => {
    assert.ok(register.includes('This template is not legal advice'));
    assert.ok(register.includes('Gate 0 remains open'));
    assert.ok(register.includes('Verified phases: 0/65 = 0%'));
    assert.ok(register.includes('Commercial launch gates closed: 0/12 = 0%'));
    assert.ok(register.includes('Level A remains 0'));
    assert.ok(register.includes('Payments and external AI remain OFF'));
    assert.ok(register.includes('Firestore rules remain undeployed'));
    assert.ok(!/counsel (has|have) signed off/i.test(register));
    assert.ok(!/Gate 0 (is|was) closed/i.test(register));
    assert.ok(!/approved for (bulk|commercial|paid)/i.test(register));
  });

  it('records privacy hold-outs and quarantine honestly', () => {
    assert.ok(register.includes('50/50 privacy hold-out IDs'));
    assert.ok(register.includes('quarantine leak 0'));
    assert.ok(register.includes('none cleared'));
    assert.ok(register.includes('false-negative sampling'));
    assert.ok(register.includes('POCSO'));
    assert.ok(register.includes('anonymisation-ordered'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INDEXED_JUDGMENT_RECORDS } from '@/lib/judgment-search';
import { DRAFT_UNVERIFIED_PRECEDENT_RECORDS } from '@/lib/phase07/precedent-data';

// Regression tests for the verification-lane mistake corrections
// (reports/verification-lane1/2/3, 2026-12-27). Verified education
// remains 0: these tests pin honest draft wording, not verification.
const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('verification lane fixes — dates and citations', () => {
  it('Satender Kumar Antil 2025 INSC 909 is dated 16 July 2025 in AC17', () => {
    const ac17 = read('lib/academic-phases/ac17-phase27.ts');
    assert.ok(ac17.includes('2025 INSC 909 (decided 16 July 2025)'));
    assert.ok(!ac17.includes('2025 INSC 909 (decided 31 July 2025)'));
  });

  it('Kartika 2026 INSC 1015 is flagged citation-to-verify, not an authority', () => {
    const ac14 = read('lib/academic-phases/ac14-phase24.ts');
    assert.ok(ac14.includes('Citation to verify — do not cite as authority'));
    assert.ok(!ac14.includes('& Kartika @ Kirtan Charan Jena'));
    assert.ok(!ac14.includes('Authorities (Verified):'));
    assert.ok(ac14.includes('Authorities (draft — legal verification pending):'));
  });

  it('Anil Daima 2026 INSC 72 is dated 19 January 2026', () => {
    const ac06 = read('lib/academic-phases/ac06-phase16.ts');
    assert.ok(ac06.includes('2026 INSC 72, decided 19 January 2026'));
    assert.ok(!ac06.includes('16 October 2026'));
    assert.ok(!ac06.includes('16 Oct 2026'));
  });

  it('Manimaran is 24 August 2026 and Bishwajit Dey aligns to 06.01.2025 with flag', () => {
    const ac02 = read('lib/academic-phases/ac02-phase12.ts');
    assert.ok(ac02.includes('2026 INSC 946 (24 August 2026)'));
    assert.ok(!ac02.includes('Sept 2026'));
    assert.ok(ac02.includes('06.01.2025'));
    assert.ok(!ac02.includes('07.01.2025'));
  });

  it('NDPS small-quantity exact-threshold boundary is flagged arguable', () => {
    const ac06 = read('lib/academic-phases/ac06-phase16.ts');
    assert.ok(!ac06.includes('Small Quantity: Strictly less than or equal to'));
    assert.ok(ac06.includes('exactly at the notified small-quantity threshold is'));
    assert.ok(ac06.includes('must not be stated as settled without cited authority'));
  });
});

describe('verification lane fixes — honest verified wording', () => {
  it('no Gazette verified claim remains in panels 18/19 or curriculum/legal-data', () => {
    for (const rel of [
      'lib/phase18-motor-accidents-mact.ts',
      'lib/phase19-punjab-special-cyber-financial.ts',
      'lib/phase18-practice-supplement.ts',
      'lib/legal-data.ts',
      'lib/curriculum-phase03.ts',
    ]) {
      const text = read(rel);
      assert.ok(!/gazette verified/i.test(text), `${rel} still claims Gazette verified`);
      assert.ok(!/verified directly/i.test(text), `${rel} still claims verified directly`);
      assert.ok(!/directly verified/i.test(text), `${rel} still claims directly verified`);
      // The one surviving instructional form ("must be verified against
      // Official Gazette before relying on it") is a direction, not a claim.
      const claims = text.match(/(?<!must be )verified against/gi) ?? [];
      assert.equal(claims.length, 0, `${rel} still claims verified against`);
      assert.ok(text.includes('legal verification pending'), `${rel} lacks pending wording`);
    }
  });

  it('judgment-search dataset naming is draft/unverified, never verified', () => {
    const js = read('lib/judgment-search.ts');
    assert.ok(!js.includes('VERIFIED_SCI'));
    assert.ok(!js.includes('verified_sci'));
    assert.ok(!js.includes('DRAFT_VERIFIED'));
    assert.ok(js.includes('draft_sci_brief_unverified'));
    for (const record of INDEXED_JUDGMENT_RECORDS) {
      assert.ok(!record.sourceDataset.includes('verified_sci'));
      assert.notEqual(record.editorialStage, 'verified');
    }
    assert.ok(DRAFT_UNVERIFIED_PRECEDENT_RECORDS.length > 0);
    for (const record of DRAFT_UNVERIFIED_PRECEDENT_RECORDS) {
      assert.equal(record.reviewState, 'draft');
    }
  });
});

describe('verification lane fixes — AC08 Hasina Yasmin specimen', () => {
  const ac08 = read('lib/academic-phases/ac08-phase18.ts');
  it('consortium is spousal only with love-and-affection for children', () => {
    assert.ok(ac08.includes('Spousal Consortium (Claimant No. 1, widow, only): Rs. 53,240'));
    assert.ok(ac08.includes('Rs. 15,000–40,000 each, no 10% escalation'));
    assert.ok(!ac08.includes('4 claimants × escalated unit rate'));
    assert.ok(!ac08.includes('Loss of Spousal, Parental & Filial Consortium'));
  });
  it('estate/funeral are single compounded sums in the disposal band', () => {
    assert.ok(ac08.includes('Loss of Estate (single family sum, not per claimant): Rs. 19,965'));
    assert.ok(ac08.includes('31 Oct 2026 – 30 Oct 2029 disposal band'));
    assert.ok(ac08.includes('Rs. 93,170'));
    assert.ok(!ac08.includes('Loss of Estate: Rs. 19,500 (or Rs. 19,965 compounded)'));
  });
});

describe('verification lane fixes — Parvinder Singh and Pune Bar', () => {
  it('AC04 states the s.223(1) hearing / void ab initio rule', () => {
    const ac04 = read('lib/academic-phases/ac04-phase14.ts');
    assert.ok(ac04.includes('cognizance taken without that hearing is void ab initio'));
    assert.ok(!ac04.includes('a proceeding initiated under the CrPC must reach its conclusion under the CrPC'));
  });
  it('Pune Bar carries not-admitted/no-notice and Part B open caveats', () => {
    for (const rel of [
      'lib/academic-phases/ac04-phase14.ts',
      'lib/academic-phases/ac07-phase17.ts',
    ]) {
      const text = read(rel);
      assert.ok(text.includes('not admitted'), rel);
      assert.ok(text.includes('no notice'), rel);
      assert.ok(text.includes('expressly kept open'), rel);
      assert.ok(!text.includes('as upheld in Pune Bar'), rel);
      assert.ok(!text.includes('upheld by the Supreme Court in Pune Bar'), rel);
    }
  });
});

describe('verification lane fixes — correspondences', () => {
  it('BSA 159=IEA 156 and BSA 160=IEA 157 in AC25', () => {
    const ac25 = read('lib/academic-phases/ac25-phase06.ts');
    assert.ok(ac25.includes('Section 160 BSA (formerly Section 157 IEA)'));
    assert.ok(ac25.includes('s.159 BSA, formerly s.156 IEA'));
    assert.ok(!ac25.includes('Section 159 BSA (formerly Section 157 IEA)'));
    assert.ok(!ac25.includes('corroborate** (under Section 159 BSA)'));
  });
  it('BSA 142=IEA 137 and BSA 143=IEA 138 in AC22', () => {
    const ac22 = read('lib/academic-phases/ac22-phase03.ts');
    assert.ok(ac22.includes('Section 142 BSA, 2023** (formerly Section 137 IEA'));
    assert.ok(ac22.includes('Section 143 BSA, formerly Section 138 IEA'));
    assert.ok(!ac22.includes('Section 142 BSA, 2023** (formerly Section 138 IEA)'));
  });
  it('BNSS 126/CrPC 107 is separated from BNSS 170/CrPC 151', () => {
    const ac25 = read('lib/academic-phases/ac25-phase06.ts');
    assert.ok(!ac25.includes('Section 126 BNSS / old Section 107/151 CrPC'));
    assert.ok(ac25.includes('Section 170 BNSS (old Section 151 CrPC)'));
  });
  it('AC16 passport impounding maps CrPC 104 to BNSS 109, not 107', () => {
    const ac16 = read('lib/academic-phases/ac16-phase26.ts');
    assert.ok(ac16.includes('Section 104 CrPC, now Section 109 BNSS'));
    assert.ok(!ac16.includes('Section 104 CrPC / now Section 107 BNSS'));
  });
});

describe('verification lane fixes — venue, default bail, cross-refs', () => {
  it('Phase 17 prompt separates Rupali Devi/BNSS 199 from BNSS 201(4)', () => {
    const ac07 = read('lib/academic-phases/ac07-phase17.ts');
    assert.ok(ac07.includes('Rupali Devi read with Section 199 BNSS'));
    assert.ok(!ac07.includes('jurisdiction under Rupali Devi and Section 201(4) BNSS'));
  });
  it('default bail uses not less than ten years wording', () => {
    for (const rel of [
      'lib/academic-phases/ac02-phase12.ts',
      'lib/academic-phases/ac40-phase40.ts',
      'lib/advanced-practice/lesson-bodies/wave3-drafting-processes.ts',
    ]) {
      const text = read(rel);
      assert.ok(text.includes('not less than ten years'), rel);
    }
    const ac40 = read('lib/academic-phases/ac40-phase40.ts');
    assert.ok(!ac40.includes('death, life or ten years or more'));
    assert.ok(!ac40.includes('burden of the exception on the accused. See AC32.'));
  });
  it('AC38 victim remedy routes through BNSS 413 proviso, not 415', () => {
    const ac38 = read('lib/academic-phases/ac38-phase38.ts');
    assert.ok(ac38.includes('proviso to section 413 BNSS'));
    assert.ok(ac38.includes('inadequate compensation'));
  });
});

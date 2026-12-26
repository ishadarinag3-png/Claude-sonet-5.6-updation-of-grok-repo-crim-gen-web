import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { PHASE_03_ACADEMY_COURSES } from '@/lib/curriculum-phase03';

// VERIFICATION-BATCH-01 material corrections (batch remains FROZEN,
// draft/unverified, filingReady:false — corrections do not verify).
const lessons = PHASE_03_ACADEMY_COURSES.flatMap((c) => c.lessons);
const hi = (id: string) => lessons.find((x) => x.id === id)?.contentHi ?? '';

describe('education batch-01 corrections', () => {
  it('course bodies carry corrected propositions, not the frozen errors', () => {
    assert.match(hi('m05-l02'), />27 bulk litres/);
    assert.match(hi('m05-l02'), /पंजाब अधिनियम 21 of 2017/);
    assert.match(hi('m07-l02'), /BSA धारा 124 के अंतर्गत सक्षम गवाह/);
    assert.doesNotMatch(hi('m07-l02'), /142–147 के अंतर्गत सक्षम गवाह/);
    assert.match(hi('m08-l01'), /192\(3\)=न्यायालय की डायरी शक्ति/);
    assert.match(hi('m08-l02'), /185\(2\) परंतुक/);
    assert.match(hi('m08-l02'), /BNSS 336/);
    assert.doesNotMatch(hi('m08-l02'), /185\(5\) नोट/);
    assert.match(hi('m09-l01'), /7 वर्ष से अधिक/);
    assert.doesNotMatch(hi('m09-l01'), /415\(2\) सत्र 7 वर्ष\+/);
    assert.match(hi('m10-l01'), /Sanjabij Tari v Kishore S\. Borcar, 2025 INSC 1158/);
    assert.doesNotMatch(hi('m10-l01'), /प्र\.1 \(क\) BNS 356\//);
  });

  it('bracketed source labels stripped from integrated Hindi bodies', () => {
    const label = /\[(LegalRepublic|Indian Kanoon|GetNyay|NyayGuru|CaseMine|Rhett Legal|Gotham AI|43\.245|Press Release|cdnbbsr)[^\]]*\]/;
    for (const id of ['m05-l02','m06-l01','m06-l02','m07-l01','m07-l02','m08-l01','m08-l02','m09-l01','m10-l01']) {
      assert.doesNotMatch(hi(id), label, id);
      const l = lessons.find((x) => x.id === id);
      assert.equal(l?.hindiDraft?.verified, false, id);
      assert.equal(l?.hindiDraft?.filingReady, false, id);
    }
    for (const f of ['lib/phase18-motor-accidents-mact.ts','lib/phase19-punjab-special-cyber-financial.ts']) {
      assert.doesNotMatch(readFileSync(f, 'utf8'), label, f);
    }
  });
});

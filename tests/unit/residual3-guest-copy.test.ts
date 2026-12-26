import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import {
  INDEXED_JUDGMENT_RECORDS,
  getLocalizedJudgmentSearchStrings,
  searchJudgments,
} from '@/lib/judgment-search';
import { SEED_PLANS } from '@/lib/commercial/plans';

// Residual guest-copy fixes (Monkey junior 2, monkey/residual3):
// pricing seat grammar + plain guest wording on /judgment-search.
const JARGON = /localStorage|good_law|Phase 42|ਫੇਜ਼ 42|चरण 42|4-Part Verification Gate|4-part/i;

describe('residual3 guest copy', () => {
  test('pricing uses singular seat for 1 and plural otherwise in EN/PA/HI', () => {
    const src = readFileSync(join(process.cwd(), 'lib/commercial/pricing-copy.ts'), 'utf8')
      + readFileSync(join(process.cwd(), 'components/pricing/PricingPreviewClient.tsx'), 'utf8');
    assert.ok(src.includes("seat: { en: 'seat', pa: 'ਸੀਟ', hi: 'सीट' }"));
    assert.ok(src.includes("seats: { en: 'seats', pa: 'ਸੀਟਾਂ', hi: 'सीटें' }"));
    assert.ok(
      src.includes('plan.seatsIncluded === 1 ? PRICING_COPY.seat : PRICING_COPY.seats'),
      'pricing must branch singular/plural in selected language (never "1 seats")',
    );
    // Both branches are actually exercised by the seed plans shown to guests.
    const shown = SEED_PLANS.filter((p) => p.status === 'published' && p.visibility === 'public');
    assert.ok(shown.some((p) => p.seatsIncluded === 1), 'a 1-seat plan is shown');
    assert.ok(shown.some((p) => p.seatsIncluded > 1), 'a multi-seat plan is shown');
  });

  test('judgment-search guest strings carry no internal jargon in EN/PA/HI/bilingual', () => {
    for (const mode of ['en', 'pa', 'hi', 'bilingual'] as const) {
      const copy = getLocalizedJudgmentSearchStrings(mode);
      for (const [key, value] of Object.entries(copy)) {
        assert.doesNotMatch(value, JARGON, `${mode}.${key}: ${value}`);
      }
      // No verified/coverage claim while Level A is 0.
      assert.doesNotMatch(copy.verificationGate, /verified/i, `${mode}.verificationGate`);
    }
    assert.equal(getLocalizedJudgmentSearchStrings('en').phaseBadge, 'Legal Research');
    assert.equal(
      getLocalizedJudgmentSearchStrings('en').verificationGate,
      'Not Yet Checked Against Official Records',
    );
  });

  test('mobile nav judgment-search label has no Phase 42 in EN/PA/HI', () => {
    assert.equal(getUiStrings('en').navMobile.judgmentSearch, 'Judgment & Citation Search');
    assert.equal(getUiStrings('pa').navMobile.judgmentSearch, 'ਫ਼ੈਸਲਾ ਅਤੇ ਹਵਾਲਾ ਖੋਜ');
    assert.equal(getUiStrings('hi').navMobile.judgmentSearch, 'निर्णय एवं उद्धरण खोज');
  });

  test('rejected treatment filter error is plain guest wording, still rejected', () => {
    const res = searchJudgments({ treatment: 'good_law' });
    assert.equal(res.ok, false);
    assert.equal(
      res.error,
      'That treatment filter is not available. Please choose one of the treatment options shown.',
    );
    assert.doesNotMatch(res.error ?? '', JARGON);
  });

  test('indexed record guest text carries no named jargon', () => {
    for (const record of INDEXED_JUDGMENT_RECORDS) {
      assert.doesNotMatch(record.summary, JARGON, record.id);
      assert.doesNotMatch(record.treatmentScopeNote, JARGON, record.id);
      for (const lang of ['en', 'pa', 'hi'] as const) {
        assert.doesNotMatch(record.headnote[lang], JARGON, `${record.id}.${lang}`);
      }
    }
  });
});

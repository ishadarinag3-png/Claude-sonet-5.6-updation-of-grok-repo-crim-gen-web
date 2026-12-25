import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  JUDGMENT_SEARCH_DISCLAIMER,
  TREATMENT_BADGE_LABELS,
  getLocalizedJudgmentSearchStrings,
} from '@/lib/judgment-search';
import {
  PRECEDENT_INTELLIGENCE_UI_COPY,
  RELATIONSHIP_TYPE_LABELS,
} from '@/lib/precedent-intelligence';
import { PRECEDENT_TREATMENT_STATUSES } from '@/lib/legal-verification';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;
// Jargon / mistranslations Sim's review flagged; must not return as guest labels.
const BANNED = [
  'No Negative Treatment',
  'Positively Verified',
  'Treatment Statuses',
  'Subsequent Treatment Checked',
  'Treatment Chains',
  'ਟ੍ਰੀਟਮੈਂਟ',
  'उपचार',
  'विभेदित',
  'संदिग्ध',
];

describe('plain treatment labels EN/PA/HI (Sim review)', () => {
  test('every treatment status has a plain label in all three languages', () => {
    assert.deepEqual(
      Object.keys(TREATMENT_BADGE_LABELS).sort(),
      [...PRECEDENT_TREATMENT_STATUSES].sort()
    );
    for (const status of PRECEDENT_TREATMENT_STATUSES) {
      const label = TREATMENT_BADGE_LABELS[status];
      assert.ok(label.en.length > 0, status);
      assert.match(label.pa, GURMUKHI, `PA ${status}`);
      assert.match(label.hi, DEVANAGARI, `HI ${status}`);
      assert.notEqual(label.pa, label.en, status);
      assert.notEqual(label.hi, label.en, status);
      for (const banned of BANNED) {
        assert.ok(!label.en.includes(banned), `${status} en: ${banned}`);
        assert.ok(!label.pa.includes(banned), `${status} pa: ${banned}`);
        assert.ok(!label.hi.includes(banned), `${status} hi: ${banned}`);
      }
      // No good-law claim from absence, and no official-verified claim (Level A = 0).
      for (const text of [label.en, label.pa, label.hi]) {
        assert.ok(!/good law|official-verified|ਅਧਿਕਾਰਤ-ਤਸਦੀਕ|आधिकारिक-सत्यापित/i.test(text), text);
      }
    }
  });

  test('plain wording explains the outcome, keeping the legal term secondary', () => {
    assert.match(TREATMENT_BADGE_LABELS.distinguished.en, /facts differ \(distinguished\)/);
    assert.match(TREATMENT_BADGE_LABELS.doubted.en, /questioned it \(doubted\)/);
    assert.match(TREATMENT_BADGE_LABELS.overruled.en, /Set aside by a later court \(overruled\)/);
    assert.match(
      TREATMENT_BADGE_LABELS.no_negative_treatment_found.en,
      /No criticism by a later court found in the checked records/
    );
    assert.match(TREATMENT_BADGE_LABELS.unverified.en, /Not checked yet/);
  });

  test('relationship labels reuse the same plain badges (parity)', () => {
    for (const [type, label] of Object.entries(RELATIONSHIP_TYPE_LABELS)) {
      assert.deepEqual(
        label,
        TREATMENT_BADGE_LABELS[type as keyof typeof TREATMENT_BADGE_LABELS],
        type
      );
    }
  });

  test('judgment-search treatment chrome is plain in EN/PA/HI', () => {
    const en = getLocalizedJudgmentSearchStrings('en');
    const pa = getLocalizedJudgmentSearchStrings('pa');
    const hi = getLocalizedJudgmentSearchStrings('hi');
    for (const key of ['treatmentLabel', 'allTreatmentStatuses', 'pillarTreatment'] as const) {
      assert.match(pa[key], GURMUKHI, `PA ${key}`);
      assert.match(hi[key], DEVANAGARI, `HI ${key}`);
      for (const banned of BANNED) {
        assert.ok(!en[key].includes(banned), `en ${key}`);
        assert.ok(!pa[key].includes(banned), `pa ${key}`);
        assert.ok(!hi[key].includes(banned), `hi ${key}`);
      }
    }
    assert.equal(pa.treatmentLabel, 'ਬਾਅਦ ਦੀਆਂ ਅਦਾਲਤਾਂ ਨੇ ਕਿਵੇਂ ਲਿਆ');
    assert.equal(hi.treatmentLabel, 'बाद के न्यायालयों ने कैसे लिया');
  });

  test('precedent heading is plain in EN/HI and PA already plain', () => {
    for (const lang of ['en', 'pa', 'hi'] as const) {
      for (const banned of BANNED) {
        assert.ok(!PRECEDENT_INTELLIGENCE_UI_COPY[lang].heading.includes(banned), lang);
      }
    }
    assert.match(PRECEDENT_INTELLIGENCE_UI_COPY.hi.heading, DEVANAGARI);
  });

  test('PA "official" is consistently ਅਧਿਕਾਰਤ in the disclaimer', () => {
    assert.ok(JUDGMENT_SEARCH_DISCLAIMER.pa.includes('ਅਧਿਕਾਰਤ ਅਦਾਲਤੀ ਵੈੱਬਸਾਈਟ'));
    assert.ok(!JUDGMENT_SEARCH_DISCLAIMER.pa.includes('ਸਰਕਾਰੀ ਅਦਾਲਤੀ'));
    assert.ok(JUDGMENT_SEARCH_DISCLAIMER.pa.includes('ਅਧਿਕਾਰਤ ਰਿਕਾਰਡ'));
  });

  test('legal-updates badge is localised, not English-only', () => {
    const src = readFileSync(
      join(process.cwd(), 'components/updates/PunjabLegalUpdatesClient.tsx'),
      'utf8'
    );
    assert.ok(!src.includes('TREATMENT_BADGE_LABELS[item.precedentTreatment]?.en'));
    assert.ok(
      src.includes('formatLegalUpdateText(TREATMENT_BADGE_LABELS[item.precedentTreatment], language)')
    );
  });
});

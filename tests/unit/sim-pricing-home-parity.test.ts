import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { PRICING_COPY, pickPricingCopy } from '@/lib/commercial/pricing-copy';

const GURMUKHI = /[਀-੿]/;
const DEVANAGARI = /[ऀ-ॿ]/;
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('Sim order: pricing selected-language, then home parity', () => {
  test('pricing copy resolves to the selected language only', () => {
    assert.equal(pickPricingCopy(PRICING_COPY.heading, 'en'), 'Pricing Preview');
    assert.match(pickPricingCopy(PRICING_COPY.heading, 'pa'), GURMUKHI);
    assert.ok(!pickPricingCopy(PRICING_COPY.heading, 'pa').includes('Pricing Preview'));
    assert.match(pickPricingCopy(PRICING_COPY.heading, 'hi'), DEVANAGARI);
    assert.ok(!pickPricingCopy(PRICING_COPY.heading, 'hi').includes('Pricing Preview'));
    // Bilingual mode is EN+PA academy convention, never all three stacked.
    const bilingual = pickPricingCopy(PRICING_COPY.heading, 'bilingual');
    assert.ok(bilingual.includes('Pricing Preview'));
    assert.match(bilingual, GURMUKHI);
    assert.ok(!bilingual.includes(PRICING_COPY.heading.hi));
  });

  test('pricing page delegates to a client component reading global language', () => {
    const page = read('app/pricing/page.tsx');
    assert.ok(page.includes('PricingPreviewLazy'), 'page renders lazy client wrapper (perf11)');
    assert.ok(!page.includes('· <span lang='), 'no trilingual stacking in page');
    const client = read('components/pricing/PricingPreviewClient.tsx');
    assert.ok(client.includes('useAcademy'), 'client reads global language');
    assert.ok(client.includes('pickPricingCopy'), 'client resolves selected language');
    assert.ok(!client.includes('COPY.heading.en} ·'), 'no stacked heading');
  });

  test('home launcher/evidence chrome strings carry PA/HI parity', () => {
    const en = getUiStrings('en');
    const pa = getUiStrings('pa');
    const hi = getUiStrings('hi');
    for (const [key, value] of Object.entries(pa.homeSections)) {
      assert.match(value as string, GURMUKHI, `pa.homeSections.${key}`);
      assert.notEqual(value, (en.homeSections as Record<string, string>)[key]);
    }
    for (const [key, value] of Object.entries(hi.homeSections)) {
      assert.match(value as string, DEVANAGARI, `hi.homeSections.${key}`);
      assert.notEqual(value, (en.homeSections as Record<string, string>)[key]);
    }
    assert.deepEqual(Object.keys(pa.homeSections).sort(), Object.keys(en.homeSections).sort());
    assert.deepEqual(Object.keys(hi.homeSections).sort(), Object.keys(en.homeSections).sort());
  });

  test('home sections consume localised chrome, no hard-coded English headings', () => {
    const launcher = read('components/home/PracticalQuestionLauncher.tsx');
    assert.ok(launcher.includes('strings.homeSections'));
    for (const residual of ['Where Does This File Go Next?', 'Open Judicial File Movement Tracker', 'Draft module — under review']) {
      assert.ok(!launcher.includes(residual), `launcher residual: ${residual}`);
    }
    const evidence = read('components/home/EvidenceSpotlightSection.tsx');
    assert.ok(evidence.includes('strings.homeSections'));
    for (const residual of ['Criminal Evidence Academy', 'Open draft chapter', 'Draft chapter — under review']) {
      assert.ok(!evidence.includes(residual), `evidence residual: ${residual}`);
    }
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('PA/HI home hero/body/pricing residual parity (infra-i18n-residual)', () => {
  test('homeHero and homeCards strings carry PA/HI script and differ from EN', () => {
    const en = getUiStrings('en');
    const pa = getUiStrings('pa');
    const hi = getUiStrings('hi');
    for (const section of ['homeHero', 'homeCards'] as const) {
      for (const [key, value] of Object.entries(pa[section])) {
        assert.match(value as string, GURMUKHI, `pa.${section}.${key}`);
        assert.notEqual(value, (en[section] as Record<string, string>)[key], `pa.${section}.${key} != en`);
      }
      for (const [key, value] of Object.entries(hi[section])) {
        assert.match(value as string, DEVANAGARI, `hi.${section}.${key}`);
        assert.notEqual(value, (en[section] as Record<string, string>)[key], `hi.${section}.${key} != en`);
      }
      assert.deepEqual(Object.keys(pa[section]).sort(), Object.keys(en[section]).sort());
      assert.deepEqual(Object.keys(hi[section]).sort(), Object.keys(en[section]).sort());
    }
  });

  test('hero body keeps statutory/court anchors in every language', () => {
    for (const mode of ['en', 'pa', 'hi'] as const) {
      const body = getUiStrings(mode).homeHero.body;
      for (const anchor of ['BNS', 'BNSS', 'BSA', 'IPC', 'CrPC', 'IEA']) {
        assert.ok(body.includes(anchor), `${mode} hero body missing ${anchor}`);
      }
    }
  });

  test('hero and home cards consume localised strings, no hard-coded English residuals', () => {
    const hero = read('components/home/HeroSection.tsx');
    assert.ok(hero.includes('strings.homeHero'), 'HeroSection uses homeHero strings');
    for (const residual of [
      'An independent Indian criminal litigation academy',
      'Criminal Case Lifecycle Stages from DDR',
      'Draft Practice Lessons Completed',
    ]) {
      assert.ok(!hero.includes(residual), `HeroSection residual: ${residual}`);
    }
    const home = read('components/HomeWorkbenchClient.tsx');
    assert.ok(home.includes('strings.homeCards'), 'HomeWorkbenchClient uses homeCards strings');
    for (const residual of [
      'Advanced Punjab Criminal Practice',
      '65-phase development roadmap',
      'AI-generated fictional court-study illustration',
      'title="Criminal Case Lifecycle',
      'title="Frequently Used Practice Directories"',
    ]) {
      assert.ok(!home.includes(residual), `HomeWorkbenchClient residual: ${residual}`);
    }
  });

  test('pricing copy stays tri-lingual with honesty banner in PA/HI', () => {
    const pricing = read('lib/commercial/pricing-copy.ts');
    assert.match(pricing, /pa: '[^']*[\u0A00-\u0A7F]/);
    assert.match(pricing, /hi: '[^']*[\u0900-\u097F]/);
    assert.ok(pricing.includes('payments are not enabled'), 'EN honesty banner');
  });

  test('new PA/HI drafts are marked for Sim review', () => {
    const strings = read('lib/i18n/ui-strings.ts');
    assert.match(strings, /TODO\(Sim review\): PA home hero\/cards draft/);
    assert.match(strings, /TODO\(Sim review\): HI home hero\/cards draft/);
  });
});

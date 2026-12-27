import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Settings (/settings) chrome only: breadcrumbs, headings, preference
// descriptions, option labels and toggle buttons. No legal body text is
// involved. PA/HI are drafts for Sim review, not approved.
describe('Settings page chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').settings, {
      breadcrumbHome: 'Home',
      breadcrumbCurrent: 'Display, Language & Accessibility Settings',
      parentLabel: 'Academy Home',
      heading: 'Display, Language & Reading Preferences',
      intro:
        'All preferences persist automatically across browser reloads without resetting your study progress, reading location, or filters.',
      displayModeHeading: 'Display Mode',
      activeLabel: 'Active: {value}',
      displayModeBody:
        'Choose Classical Light (Marble Ivory & Biscuit), Imperial Dark (Imperial Navy & Roman Charcoal), or Focused Reading (minimal distractions).',
      languageHeading: 'Interface & Reading Language',
      languageBody:
        'Supports UTF-8 English, Punjabi (ਗੁਰਮੁਖੀ), Hindi (देवनागरी), and Parallel Bilingual reading.',
      ergonomicsHeading: 'Focused Reading Ergonomics',
      readingMeasureLabel: 'Reading Measure (Column Width)',
      widthNarrow: 'narrow',
      widthStandard: 'standard',
      widthWide: 'wide',
      fontSizeLabel: 'Legal Prose Font Size',
      fontNormal: 'Normal (16px)',
      fontLarge: 'Large (18px)',
      fontExtraLarge: 'Extra Large (20px)',
      motionHeading: 'Motion & Navigation Accessibility',
      scalesMotionHeading: 'Scales of Justice (ਤੱਕੜੀ) Motion',
      reducedMotionBody:
        'System reduced-motion setting is active; animation is automatically disabled.',
      scalesMotionBody:
        'Controls the gentle bronze scales balancing motion on the Lady Justice emblem.',
      pauseScalesMotion: 'Pause Scales Motion',
      resumeScalesMotion: 'Resume Scales Motion',
      sidebarHeading: 'Desktop Sidebar Layout',
      sidebarBody: 'Persists collapsed or expanded sidebar state on desktop screens.',
      expandSidebar: 'Expand Desktop Sidebar',
      collapseSidebar: 'Collapse Desktop Sidebar',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(flatten(getUiStrings('en').settings, 'settings'));
    assert.equal(en.size, 29);
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = new Map(flatten(getUiStrings(locale).settings, 'settings'));
      assert.deepEqual([...localised.keys()].sort(), [...en.keys()].sort(), `${locale} key set`);
      for (const [key, value] of localised) {
        assert.ok(value.trim().length > 0, `${locale}.${key} empty`);
        assert.match(value, script, `${locale}.${key} lacks target script: ${value}`);
        assert.notEqual(value, en.get(key), `${locale}.${key} is English fallback`);
        const placeholders = (text: string) =>
          [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
        assert.deepEqual(
          placeholders(value),
          placeholders(en.get(key) ?? ''),
          `${locale}.${key} placeholder parity`,
        );
      }
    }
    assert.equal(
      getUiStrings('en').settings.activeLabel.replace('{value}', 'classical'),
      'Active: classical',
    );
  });

  test('settings page is wired through ui-strings with no residual chrome literals', () => {
    const page = source('components/settings/SettingsClient.tsx');
    assert.ok(page.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(page.includes('strings.settings'), 'resolves settings strings');
    const residuals = [
      "'Home'",
      'Display, Language & Accessibility Settings',
      'Academy Home',
      'Display, Language & Reading Preferences',
      'All preferences persist automatically',
      '>Display Mode<',
      'Active: ${',
      'Choose Classical Light',
      'Interface & Reading Language',
      'Supports UTF-8 English',
      'Focused Reading Ergonomics',
      'Reading Measure (Column Width)',
      'Legal Prose Font Size',
      'Normal (16px)',
      'Large (18px)',
      'Extra Large (20px)',
      'Motion & Navigation Accessibility',
      'Scales of Justice',
      'System reduced-motion setting is active',
      'Controls the gentle bronze scales',
      'Pause Scales Motion',
      'Resume Scales Motion',
      'Desktop Sidebar Layout',
      'Persists collapsed or expanded sidebar state',
      'Expand Desktop Sidebar',
      'Collapse Desktop Sidebar',
    ];
    for (const literal of residuals) {
      assert.ok(!page.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
  });

  test('PA/HI settings drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA settings draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI settings draft translations'),
      'HI Sim-review marker',
    );
  });
});

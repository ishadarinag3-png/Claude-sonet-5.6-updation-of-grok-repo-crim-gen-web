import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// PublicCourtStatusDesk (judgments portal + daily judgments) chrome only:
// health/mode badges, stat labels and the filter-archive link. Adapter
// record data (courtName, jurisdiction, directSearchLabel,
// neverAssumeEmptyNotice, lastAttemptAt) stays as authored in
// lib/phase08/court-adapter-constants / Firestore. PA/HI are drafts for
// Sim review, not approved.
describe('Public court status desk chrome i18n (2026-12-26)', () => {
  const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const flatten = (value: unknown, prefix = ''): [string, string][] => {
    if (typeof value === 'string') return [[prefix, value]];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  test('EN copy is byte-identical to the previous hardcoded chrome strings', () => {
    assert.deepEqual(getUiStrings('en').publicCourtStatus, {
      connectorHealthy: 'Connector Healthy',
      circuitOpen: 'Circuit Open (Paused)',
      healthLabel: 'Health: {status}',
      manualLinkDesk: 'Manual Link Desk',
      manifestStaging: 'Manifest Staging',
      officialFeed: 'Official Feed',
      reviewedPublished: 'Reviewed Published',
      lastCheck: 'Last Check',
      filterArchive: 'Filter Archive →',
    });
  });

  test('keys exist in all 3 languages, PA/HI localised drafts, no English fallback', () => {
    const en = new Map(
      flatten(getUiStrings('en').publicCourtStatus, 'publicCourtStatus'),
    );
    assert.equal(en.size, 9);
    for (const [locale, script] of [
      ['pa', GURMUKHI],
      ['hi', DEVANAGARI],
    ] as const) {
      const localised = new Map(
        flatten(getUiStrings(locale).publicCourtStatus, 'publicCourtStatus'),
      );
      assert.deepEqual(
        [...localised.keys()].sort(),
        [...en.keys()].sort(),
        `${locale} key set`,
      );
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
      getUiStrings('en').publicCourtStatus.healthLabel.replace(
        '{status}',
        'degraded',
      ),
      'Health: degraded',
    );
  });

  test('desk is wired through ui-strings with no residual chrome literals', () => {
    const desk = source('components/PublicCourtStatusDesk.tsx');
    assert.ok(desk.includes("from '@/lib/i18n/ui-strings'"), 'imports ui-strings');
    assert.ok(desk.includes('publicCourtStatus'), 'resolves publicCourtStatus strings');
    assert.ok(desk.includes('useAcademy'), 'reads language from AcademyProvider');
    const residuals = [
      'Connector Healthy',
      'Circuit Open (Paused)',
      'Health: ${item.healthStatus}',
      'Manual Link Desk',
      'Manifest Staging',
      'Official Feed',
      'Reviewed Published',
      'Last Check',
      'Filter Archive →',
    ];
    for (const literal of residuals) {
      assert.ok(!desk.includes(literal), `residual hardcoded chrome: ${literal}`);
    }
    // Authored adapter/record data stays wired from its source, untouched.
    for (const kept of [
      'item.courtName',
      'item.jurisdiction',
      'item.directSearchLabel',
      'item.neverAssumeEmptyNotice',
      'item.lastAttemptAt',
    ]) {
      assert.ok(desk.includes(kept), `authored data still rendered: ${kept}`);
    }
  });

  test('PA/HI public-court-status drafts are marked for Sim review, not approved', () => {
    const strings = source('lib/i18n/ui-strings.ts');
    assert.ok(
      strings.includes('TODO(Sim review): PA public-court-status draft translations'),
      'PA Sim-review marker',
    );
    assert.ok(
      strings.includes('TODO(Sim review): HI public-court-status draft translations'),
      'HI Sim-review marker',
    );
  });
});

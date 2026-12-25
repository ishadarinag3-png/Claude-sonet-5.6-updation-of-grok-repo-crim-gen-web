import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getUiStrings } from '@/lib/i18n/ui-strings';

const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;
const source = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('Next.js error boundaries (monkey/infra-error-boundary)', () => {
  test('app/error.tsx and app/global-error.tsx exist as client components', () => {
    for (const file of ['app/error.tsx', 'app/global-error.tsx']) {
      assert.ok(existsSync(join(process.cwd(), file)), `${file} missing`);
      assert.match(source(file), /^'use client';/, `${file} must be a client component`);
    }
  });

  test('error.tsx wires reset retry and passes only the opaque digest through', () => {
    const text = source('app/error.tsx');
    assert.match(text, /reset/);
    assert.match(text, /error\.digest/);
    // Never hand the raw error object/message/stack to the view.
    assert.doesNotMatch(text, /error\.message/);
    assert.doesNotMatch(text, /error\.stack/);
    assert.doesNotMatch(text, /error\.name/);
  });

  test('global-error.tsx renders its own html/body shell with global styles', () => {
    const text = source('app/global-error.tsx');
    assert.match(text, /<html[\s>]/);
    assert.match(text, /<body[\s>]/);
    assert.match(text, /globals\.css/);
    assert.match(text, /reset/);
    assert.doesNotMatch(text, /error\.message/);
    assert.doesNotMatch(text, /error\.stack/);
  });

  test('shared view: accessible, trilingual, 44px targets, no leaked internals', () => {
    const text = source('components/ErrorBoundaryView.tsx');
    // Focus management + live announcement.
    assert.match(text, /tabIndex=\{-1\}/);
    assert.match(text, /\.focus\(\)/);
    assert.match(text, /aria-live|role="alert"/);
    assert.match(text, /aria-labelledby/);
    // Trilingual copy with language tags, sourced from ui-strings.
    assert.match(text, /getUiStrings\('en'\)/);
    assert.match(text, /getUiStrings\('pa'\)/);
    assert.match(text, /getUiStrings\('hi'\)/);
    assert.match(text, /lang="pa"/);
    assert.match(text, /lang="hi"/);
    // Retry (reset) + home link, both at least 44px tall (min-h-11).
    assert.match(text, /onRetry/);
    assert.match(text, /href="\/"/);
    assert.ok((text.match(/min-h-11/g) ?? []).length >= 2, 'retry and home need min-h-11');
    assert.match(text, /focus-visible:ring-2/);
    // Digest shown only as a validated opaque reference.
    assert.match(text, /\[A-Za-z0-9_-\]/);
    assert.doesNotMatch(text, /\.message\b/);
    assert.doesNotMatch(text, /\.stack\b/);
  });

  test('errorBoundary i18n keys: parity across EN/PA/HI, PA/HI localised', () => {
    const en = getUiStrings('en').sharedChrome.errorBoundary;
    for (const key of ['heading', 'body', 'retry', 'returnHome', 'referenceLabel'] as const) {
      assert.ok(en[key].trim().length > 0, `en.errorBoundary.${key} empty`);
    }
    for (const [locale, script] of [['pa', GURMUKHI], ['hi', DEVANAGARI]] as const) {
      const localised = getUiStrings(locale).sharedChrome.errorBoundary;
      assert.deepEqual(
        Object.keys(localised).sort(),
        Object.keys(en).sort(),
        `${locale}.errorBoundary key set`,
      );
      for (const [key, value] of Object.entries(localised)) {
        assert.ok(value.trim().length > 0, `${locale}.errorBoundary.${key} empty`);
        assert.match(value, script, `${locale}.errorBoundary.${key} lacks target script`);
        assert.notEqual(value, en[key as keyof typeof en], `${locale}.errorBoundary.${key} English fallback`);
      }
    }
    // Pre-existing keys keep their exact EN copy (AcademyProvider boundary).
    assert.equal(en.applicationNotice, 'Application Notice');
    assert.equal(en.reloadAcademy, 'Reload Academy');
  });

  test('AcademyProvider class boundary does not render raw error.message to guests', () => {
    const text = source('components/AcademyProvider.tsx');
    assert.doesNotMatch(text, /\{this\.state\.message\}/);
    assert.doesNotMatch(text, /message: error\.message/);
  });
});

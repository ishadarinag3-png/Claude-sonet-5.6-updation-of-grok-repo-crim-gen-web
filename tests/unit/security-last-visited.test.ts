import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isSafeInternalPath,
  parseLastVisitedRecord,
} from '@/lib/navigation/last-visited';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// The last-visited record is persisted in localStorage
// ('clpa_last_visited') and its href is rendered as the Continue
// Learning "Resume Learning" link. Persisted state is runtime-derived
// input (shared device, extension, future writer, earlier XSS): it
// must fail closed exactly like the chamber-bookmark / AI-chamber /
// navigation-back guards, never reaching an anchor as
// javascript:/data:/protocol-relative/backslash-authority navigation.
// The other rendered fields (title, directoryTitle) were unchecked
// casts, so a non-string value could crash the home section.
const valid = {
  title: 'Navigating Court Offices',
  href: '/courses/module-0-orientation/navigating-court-offices',
  directoryTitle: 'Module 00 — Orientation',
  directoryHref: '/courses/module-0-orientation',
  visitedAt: '2026-12-27T05:00:00.000Z',
};

describe('security: persisted last-visited record fails closed', () => {
  it('accepts a legitimate internal record and strips unknown fields', () => {
    assert.deepEqual(parseLastVisitedRecord(valid), valid);
    assert.deepEqual(
      parseLastVisitedRecord(JSON.stringify({ ...valid, extra: 'x' })),
      valid,
    );
    assert.equal(isSafeInternalPath('/judgments?tab=phhc#top'), true);
  });

  it('rejects script, external and authority-smuggled hrefs', () => {
    for (const href of [
      'javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'https://evil.example/phish',
      '//evil.example/phish',
      '/\\evil.example/phish',
      '/courses\\@evil.example',
      '/ courses',
      '/courses\t/x',
      '/courses/%2e%2e/admin',
      '/courses/%2f..%2fadmin',
      '/courses/%',
      '',
      '/' + 'a'.repeat(2048),
    ]) {
      assert.equal(isSafeInternalPath(href), false, `href: ${JSON.stringify(href)}`);
      assert.equal(parseLastVisitedRecord({ ...valid, href }), null);
      assert.equal(
        parseLastVisitedRecord({ ...valid, directoryHref: href }),
        null,
        `directoryHref: ${JSON.stringify(href)}`,
      );
    }
  });

  it('rejects malformed shapes instead of casting them', () => {
    for (const bad of [
      null,
      undefined,
      42,
      'not json',
      '{"title":',
      '[]',
      [],
      { ...valid, title: { toString: () => 'x' } },
      { ...valid, title: '' },
      { ...valid, title: 'x'.repeat(301) },
      { ...valid, directoryTitle: 42 },
      { ...valid, directoryTitle: null },
      { ...valid, visitedAt: 'not-a-date' },
      { ...valid, visitedAt: 0 },
      { title: valid.title, href: valid.href },
    ]) {
      assert.equal(parseLastVisitedRecord(bad), null, JSON.stringify(bad));
    }
  });

  it('provider validates on read and write; render re-checks the href', () => {
    const provider = read('components/AcademyProvider.tsx');
    // Read path: no unchecked cast of the persisted record.
    assert.doesNotMatch(provider, /JSON\.parse\(rawLastVisited\) as LastVisitedRecord/);
    assert.match(
      provider,
      /parseLastVisitedRecord\(localStorage\.getItem\('clpa_last_visited'\)\)/,
    );
    // Write path: recordVisit sanitises before state/storage.
    const recordVisit = provider.slice(provider.indexOf('const recordVisit'));
    assert.match(recordVisit.slice(0, 600), /parseLastVisitedRecord\(/);

    const section = read('components/home/ContinueLearningSection.tsx');
    assert.match(section, /isSafeInternalPath\(lastVisited\.href\)/);
    assert.doesNotMatch(section, /lastVisited\?\.href \|\|/);
  });
});

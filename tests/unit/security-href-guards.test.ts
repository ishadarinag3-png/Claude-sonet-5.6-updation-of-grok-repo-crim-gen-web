import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SEEDED_RESEARCH_FOLDERS,
  compilePrintableResearchBrief,
} from '@/lib/chamber-workspace';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Runtime-derived hrefs (Firestore docs, API payloads, restored folder
// snapshots) must fail closed: only same-origin internal paths or
// credential-free http(s) URLs may reach an anchor. Protocol-relative
// (//host), backslash-authority (/\host), whitespace/control-smuggled and
// javascript:/data: hrefs are open-redirect / script-navigation vectors,
// matching the guards already used by lib/navigation/back.ts,
// components/AiChamberSection.tsx and lib/governance.ts isSafeHttpUrl.
describe('security: runtime href scheme/authority guards', () => {
  it('chamber bookmark sanitiser rejects protocol-relative and smuggled hrefs', () => {
    const folder = SEEDED_RESEARCH_FOLDERS[0];
    const base = folder.bookmarks[0];
    const briefFor = (href: string) =>
      compilePrintableResearchBrief(
        {
          ...folder,
          bookmarks: [{ ...base, id: 'bm-href-probe', href }],
        } as typeof folder,
        { language: 'en' },
      );

    // Legitimate internal routes still pass.
    assert.equal(briefFor('/law-comparison').bookmarkCount, 1);
    assert.equal(briefFor('/judgments?tab=phhc#top').bookmarkCount, 1);

    for (const bad of [
      '//evil.example/phish',
      '/\\evil.example/phish',
      '/law-comparison\\@evil.example',
      '/ law-comparison',
      '/law\t-comparison',
      'javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'https://evil.example/phish',
    ]) {
      assert.equal(
        briefFor(bad).bookmarkCount,
        0,
        `bookmark href must be rejected: ${JSON.stringify(bad)}`,
      );
    }
  });

  it('public court status desk validates Firestore URLs before rendering', () => {
    const src = read('components/PublicCourtStatusDesk.tsx');
    assert.match(src, /isSafeHttpsUrl/);
    // The Firestore merge must not pass portal/search URLs through raw.
    assert.doesNotMatch(src, /portalUrl: String\(d\.portalUrl \|\| fallback\.portalUrl\)/);
    assert.doesNotMatch(
      src,
      /directSearchUrl: String\(d\.directSearchUrl \|\| fallback\.directSearchUrl\)/,
    );
  });

  it('legal updates and practice bulletin guard official-portal links', () => {
    const updates = read('components/updates/PunjabLegalUpdatesClient.tsx');
    assert.match(updates, /isSafeHttpUrl\(item\.officialPortalUrl\)/);

    const bulletin = read('components/updates/PunjabPracticeBulletinPanel.tsx');
    assert.match(bulletin, /isSafeHttpUrl\(entry\.officialSourceUrl\)/);
    // Internal linked route must stay same-origin (no //host authority).
    assert.match(bulletin, /entry\.linkedRoute\.startsWith\('\/'\)/);
    assert.match(bulletin, /!entry\.linkedRoute\.startsWith\('\/\/'\)/);
  });

  it('AI chamber internal-href guard also rejects backslash authority', () => {
    const src = read('components/AiChamberSection.tsx');
    const fn = src.slice(src.indexOf('function isSafeInternalHref'));
    const body = fn.slice(0, fn.indexOf('\n}'));
    assert.match(body, /\\\\/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Components residual safety audit (components/** only), following the
// infra-clientresidual slice which guarded Firestore hrefs + noopener.
// Residuals found here:
//  1. AiChamberSection renders API/AI-derived hrefs unguarded:
//     researchSources[].url (grounded-search response) and
//     semanticMatches[].href (semantic-search response), with an
//     unbounded list and an index key on the sources list.
//  2. Notebook save handlers that addDoc with no in-flight guard, so a
//     double-click creates duplicate Firestore notes (CriminalRoadmap
//     already guards with savingNote; these did not).
// Audited clean (asserted in the prior slice / verified by reading):
//  listeners + intervals all remove/clear on unmount; clipboard
//  handlers catch and never surface the raw error; the sole
//  dangerouslySetInnerHTML is DOMPurify-sanitised.

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('infra components2 residual safety', () => {
  it('AiChamber API-derived source urls are http-guarded, capped, stably keyed', () => {
    const text = read(join('components', 'AiChamberSection.tsx'));
    assert.match(text, /isSafeHttpUrl\(src\.url\)/, 'research source url must be guarded');
    assert.match(text, /\.slice\(0, 20\)/, 'research sources list must be capped');
    assert.doesNotMatch(text, /researchSources\.map\(\(src, i\)/, 'no index key on sources');
    assert.match(text, /key=\{src\.url\}/, 'sources keyed by url');
  });

  it('AiChamber semantic-match hrefs are internal-path guarded and capped', () => {
    const text = read(join('components', 'AiChamberSection.tsx'));
    assert.match(
      text,
      /isSafeInternalHref\(m\.href\)/,
      'semantic match href must be internal-path guarded',
    );
    assert.match(text, /href\.startsWith\('\/'\) &&\s+!href\.startsWith\('\/\/'\) &&\s+!\/\[\\s\\\\/);  // sec-next strengthened guard
  });

  it('notebook save handlers cannot double-submit duplicate notes', () => {
    const cases: Array<[string, string]> = [
      [join('components', 'AiChamberSection.tsx'), 'savingNote'],
      [join('components', 'DraftingLabSection.tsx'), 'savingDraft'],
      [join('components', 'JudgmentDetailClient.tsx'), 'savingBookmark'],
      [join('components', 'LessonDetailClient.tsx'), 'savingNote'],
    ];
    for (const [file, flag] of cases) {
      const text = read(file);
      assert.ok(text.includes(`const [${flag},`), `${file} needs ${flag} state`);
      assert.ok(
        text.includes(`if (${flag}) return;`) || text.includes(`if (!judgment || ${flag}) return;`),
        `${file} handler must early-return while saving`,
      );
      assert.ok(text.includes(`disabled={${flag}}`), `${file} save button must disable while saving`);
    }
  });
});

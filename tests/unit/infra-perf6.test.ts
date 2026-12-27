import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf6: /advanced-practice/[phase]/[chapter] First Load was 495 kB
// (483 gzip kB by manifest sum) at 8aba87a — the heaviest route in the
// build. ChapterReader (client) only needs the two draft-status strings,
// but statically imported them from lib/advanced-practice/lesson-bodies,
// whose module also builds ADVANCED_LESSON_BODIES from the 135 kB
// aggregator plus ~984 kB of wave2/wave3 lesson-body files; that corpus
// landed in First Load as a 1,085 kB raw / 259 gzip kB chunk even though
// the server page already passes the single selected chapter as a prop.
// It also statically imported react-markdown. Status strings now live in
// a slim module (re-exported by lesson-bodies for existing importers)
// and markdown loads via next/dynamic, mirroring perf4. Content, copy
// and design are verbatim.

test('chapter reader does not statically import lesson corpus or markdown', () => {
  const reader = read('components/advanced-practice/ChapterReader.tsx');
  assert.ok(
    !/^import \{[^}]*\} from '@\/lib\/advanced-practice\/lesson-bodies'/m.test(reader),
    'static lesson-bodies value import pulls the whole corpus into chapter First Load',
  );
  assert.ok(!/^import Markdown from 'react-markdown'/m.test(reader), 'eager Markdown import');
  assert.match(reader, /dynamic\(\(\) => import\('react-markdown'\)/);
  assert.match(reader, /from '@\/lib\/advanced-practice\/lesson-status'/);
});

test('lesson status strings live in a slim module, verbatim, re-exported by lesson-bodies', async () => {
  assert.ok(
    existsSync(new URL('../../lib/advanced-practice/lesson-status.ts', import.meta.url)),
    'slim lesson-status module missing',
  );
  const slim = read('lib/advanced-practice/lesson-status.ts');
  assert.ok(slim.length < 1000, `slim module should stay small, saw ${slim.length}`);
  assert.ok(!/ADVANCED_LESSON_BODIES|lesson-bodies\//.test(slim), 'slim module must not carry the corpus');
  const bodies = read('lib/advanced-practice/lesson-bodies.ts');
  assert.match(
    bodies,
    /export \{ ADVANCED_LESSON_STATUS, ADVANCED_LESSON_STATUS_PA \} from '\.\/lesson-status'/,
  );
  const status = await import('../../lib/advanced-practice/lesson-status');
  assert.equal(status.ADVANCED_LESSON_STATUS, 'Draft — Legal Verification Pending');
  assert.equal(status.ADVANCED_LESSON_STATUS_PA, 'ਖਰੜਾ — ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਬਾਕੀ');
  // Existing importers of lesson-bodies keep working with identical values.
  const viaBodies = await import('../../lib/advanced-practice/lesson-bodies');
  assert.equal(viaBodies.ADVANCED_LESSON_STATUS, status.ADVANCED_LESSON_STATUS);
  assert.equal(viaBodies.ADVANCED_LESSON_STATUS_PA, status.ADVANCED_LESSON_STATUS_PA);
  assert.ok(Object.keys(viaBodies.ADVANCED_LESSON_BODIES).length > 0);
});

test('advanced-practice chapter route has a ratcheted bundle budget', () => {
  const script = read('scripts/check-route-budgets.mjs');
  const m = script.match(/'\/advanced-practice\/\[phase\]\/\[chapter\]\/page': (\d+)/);
  assert.ok(m, '/advanced-practice/[phase]/[chapter]/page missing from route budgets');
  // Was 495 kB First Load / 483 gzip kB with the static corpus; budget
  // must stay well below that ceiling.
  assert.ok(Number(m[1]) <= 260, `chapter budget ${m[1]} > 260 gzip kB`);
});

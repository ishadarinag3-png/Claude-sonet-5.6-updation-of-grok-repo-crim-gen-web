import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// perf4: /special-statutes First Load was 595 kB because the client
// statically imported lib/practice-lab/special-statute-lessons (1.73 MB,
// all 18 lesson bodies EN/PA/HI) plus react-markdown, although only the
// selected statute's lesson is ever rendered. The lesson bodies now live
// one file per statute and load on demand; content is verbatim.

test('special-statutes client does not statically import the lesson corpus or markdown', () => {
  const client = read('components/practice-lab/SpecialStatutesClient.tsx');
  assert.ok(
    !/^import \{[^}]*\} from '@\/lib\/practice-lab\/special-statute-lessons'/m.test(client),
    'static special-statute-lessons value import pulls all 18 lessons into First Load',
  );
  assert.ok(!/from 'react-markdown'/.test(client), 'static react-markdown import');
  assert.match(client, /SpecialStatuteLessonPanel/);
  // Search/filter roster stays on the slim workspace module.
  assert.match(client, /from '@\/lib\/practice-lab\/special-statutes'/);
});

test('lesson panel lazy-loads the selected statute and markdown', () => {
  const panel = read('components/practice-lab/SpecialStatuteLessonPanel.tsx');
  assert.ok(
    !/^import \{[^}]*\} from '@\/lib\/practice-lab\/special-statute-lessons'/m.test(panel),
    'panel must not statically import the lesson corpus',
  );
  assert.ok(!/^import Markdown from 'react-markdown'/m.test(panel), 'eager Markdown import');
  assert.match(panel, /dynamic\(\(\) => import\('react-markdown'\)/);
  assert.match(panel, /loadSpecialStatuteLesson/);
  assert.match(panel, /from '@\/lib\/practice-lab\/special-statute-lesson-loader'/);
});

test('lesson loader dynamic-imports one data file per statute, never statically', () => {
  const loader = read('lib/practice-lab/special-statute-lesson-loader.ts');
  assert.ok(
    !/^import \{[^}]*\} from '\.\/special-statute-lessons-data\//m.test(loader),
    'static per-statute data import defeats the split',
  );
  const dynamicImports = loader.match(/import\('\.\/special-statute-lessons-data\/[a-z-]+'\)/g) ?? [];
  assert.equal(dynamicImports.length, 18, 'expected 18 per-statute dynamic imports');
  const dataDir = new URL('../../lib/practice-lab/special-statute-lessons-data/', import.meta.url);
  const files = readdirSync(dataDir).filter((f) => f.endsWith('.ts'));
  assert.equal(files.length, 18, 'expected 18 per-statute data files');
});

test('lesson types/status live in a slim module with no lesson bodies', () => {
  assert.ok(
    existsSync(new URL('../../lib/practice-lab/special-statute-lesson-types.ts', import.meta.url)),
  );
  const types = read('lib/practice-lab/special-statute-lesson-types.ts');
  assert.match(types, /export const SPECIAL_STATUTE_LESSON_STATUS_PA/);
  assert.ok(!/SPECIAL_STATUTE_LESSONS/.test(types), 'types module must not carry the corpus');
  assert.ok(types.length < 4000, `types module should stay slim, saw ${types.length} chars`);
});

test('aggregator still exposes all 18 lessons in original order for existing importers', async () => {
  const { SPECIAL_STATUTE_LESSONS, getSpecialStatuteLesson } = await import(
    '../../lib/practice-lab/special-statute-lessons'
  );
  assert.deepEqual(Object.keys(SPECIAL_STATUTE_LESSONS), [
    'ndps',
    'corruption',
    'pocso',
    'sc-st-atrocities',
    'arms',
    'ni-act',
    'it-act',
    'juvenile-justice',
    'domestic-violence',
    'motor-vehicles',
    'pmla',
    'uapa',
    'electricity',
    'essential-commodities',
    'drugs-cosmetics',
    'punjab-excise',
    'prison-law',
    'temporary-release',
  ]);
  for (const [slug, lesson] of Object.entries(SPECIAL_STATUTE_LESSONS)) {
    assert.equal(lesson.slug, slug);
    assert.equal(getSpecialStatuteLesson(slug), lesson);
  }
});

test('special-statutes route has a ratcheted bundle budget', () => {
  const script = read('scripts/check-route-budgets.mjs');
  const m = script.match(/'\/special-statutes\/page': (\d+)/);
  assert.ok(m, '/special-statutes/page missing from route budgets');
  // Was 595 kB First Load with the static corpus; budget must stay near
  // the post-split measurement, never back near the old ceiling.
  assert.ok(Number(m[1]) <= 220, `/special-statutes budget ${m[1]} > 220 gzip kB`);
});

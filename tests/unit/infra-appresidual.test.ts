import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// App-pages residual audit guards. Verified phases 0/65, gates 0/12,
// Level A 0, Gate 0 open: no app page may claim verified coverage.
const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('judgments page forwards only allowlisted bounded search params', () => {
  const src = read('app/judgments/page.tsx');
  assert.match(src, /ALLOWED_JUDGMENT_PARAM_KEYS/);
  for (const key of ['q','title','citation','case','bench','section','headnote','court','statute','tab','class','verification','from','to','pdf','sort']) {
    assert.ok(src.includes(`'${key}'`), `missing allowlisted key ${key}`);
  }
  assert.match(src, /value\.length <= 500/);
  assert.doesNotMatch(src, /Object\.entries\(resolved\)/);
});

test('theme init script allowlists stored reading width/size', () => {
  const src = read('app/layout.tsx');
  assert.match(src, /w==='narrow'\|\|w==='standard'\|\|w==='wide'/);
  assert.match(src, /s==='normal'\|\|s==='large'\|\|s==='xlarge'/);
  assert.doesNotMatch(src, /if\(w\)\{r\.dataset\.readingWidth=w;\}/);
  assert.doesNotMatch(src, /if\(s\)\{r\.dataset\.readingSize=s;\}/);
});

test('admin page does not call owner-published judgments verified (Level A 0)', () => {
  const src = read('components/admin/AdminClient.tsx');
  assert.doesNotMatch(src, /Publish your first verified judgment/);
});

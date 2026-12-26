import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Button-type / accidental-submission audit of app/ + components/ at
// 6b7a03f. The slice brief assumed ~375 <button> elements lacked an
// explicit type; the scripted scan shows the opposite — 375 is the
// line count of type="button" (387 occurrences; some lines carry
// several). Full classification (414 buttons in 78 files, 27 forms
// in 16 files):
//   - 387 type="button", 27 type="submit", 0 without an explicit type,
//     0 dynamic type={...}, 0 spread props that could hide a type.
//   - In-form (lexically inside <form>...</form>): 33 buttons —
//     exactly one type="submit" per form (27/27 forms) plus 6
//     type="button" onClick actions that must NOT submit:
//     admin "Revert to Canonical Default", AiChamberSection sample
//     prompts, LessonAuthoringPanel "Cancel Edit",
//     SourceRegistryPanel "New Entry", AdvocateDiaryClient "Cancel",
//     ReportErrorPanel "Cancel". All six already carry type="button".
//   - Outside forms: 381 buttons, all type="button" (382 of the 387
//     have onClick; the 5 without are design-system specimens and a
//     disabled pricing control). No submit sits outside a form and no
//     submit carries its own onClick — submission is form onSubmit.
//   - No <Button> wrapper component, role="button", form= association,
//     or createElement('button') exists, and because EVERY button in
//     the tree is explicit, a component rendered inside another
//     file's <form> is covered too.
// So there is no risky class left to fix and no attribute churn was
// made; this guard locks the invariant in so a future onClick-only
// button dropped into a form cannot silently become a submit button
// (the HTML default) and trigger accidental submission/reload.
// English-only in-form labels ("Cancel", "Cancel Edit", "New Entry",
// "Revert to Canonical Default", diary/report actions) are flagged
// for Sim's PA/HI pass; no copy was changed here.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

// End index of the JSX tag starting at `start`, respecting quoted
// strings and {...} expression nesting (arrow handlers contain '>').
function tagEnd(src: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '>' && depth === 0) return i;
  }
  return src.length - 1;
}

// Replace the contents of top-level {...} expressions and quoted
// strings with spaces, preserving length and the outer braces, so
// only attribute names/values at tag level remain visible.
function maskExpressions(tag: string): string {
  const out = tag.split('');
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < tag.length; i += 1) {
    const c = tag[i];
    if (quote) {
      if (c === '\\') {
        out[i] = ' ';
        if (i + 1 < tag.length) out[i + 1] = ' ';
        i += 1;
      } else if (c === quote) quote = null;
      else if (depth > 0) out[i] = ' ';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      if (depth > 0) out[i] = ' ';
    } else if (c === '{') {
      depth += 1;
      if (depth > 1) out[i] = ' ';
    } else if (c === '}') {
      if (depth > 1) out[i] = ' ';
      depth = Math.max(0, depth - 1);
    } else if (depth > 0) out[i] = ' ';
  }
  return out.join('');
}

// True only for a JSX spread attribute ({...props} at tag level),
// not for object spread inside a handler expression.
function hasSpreadAttribute(tag: string): boolean {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < tag.length; i += 1) {
    const c = tag[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') {
      if (depth === 0 && /^\{\s*\.\.\./.test(tag.slice(i))) return true;
      depth += 1;
    } else if (c === '}') depth = Math.max(0, depth - 1);
  }
  return false;
}

interface ButtonInfo {
  file: string;
  line: number;
  inForm: boolean;
  formLine: number | null;
  type: string | null;
  onClick: boolean;
  spread: boolean;
}

function scanButtons(file: string, src: string): { buttons: ButtonInfo[]; formLines: number[] } {
  const buttons: ButtonInfo[] = [];
  const formStack: number[] = [];
  const formLines: number[] = [];
  for (const m of src.matchAll(/<(\/?)(form|button)\b/g)) {
    const index = m.index ?? 0;
    const line = src.slice(0, index).split('\n').length;
    if (m[2] === 'form') {
      if (m[1] === '/') formStack.pop();
      else if (!src.slice(index, tagEnd(src, index) + 1).trimEnd().endsWith('/>')) {
        formStack.push(line);
        formLines.push(line);
      }
      continue;
    }
    if (m[1] === '/') continue;
    const tag = src.slice(index, tagEnd(src, index) + 1);
    // Mask {...} expression contents (same length) so handler bodies
    // cannot masquerade as attributes: "...prev" inside an onClick
    // state updater is not a JSX spread, and "type=" inside a
    // handler string is not the type attribute.
    const masked = maskExpressions(tag);
    const typeAttr = masked.match(/\btype\s*=/);
    const typeMatch = typeAttr
      ? tag.slice(typeAttr.index).match(/^type\s*=\s*(?:"([^"]*)"|\{\s*'([^']*)'\s*\}|\{\s*"([^"]*)"\s*\})/)
      : null;
    buttons.push({
      file,
      line,
      inForm: formStack.length > 0,
      formLine: formStack[formStack.length - 1] ?? null,
      type: typeMatch ? (typeMatch[1] ?? typeMatch[2] ?? typeMatch[3]) : null,
      onClick: /\bonClick\s*=/.test(masked),
      spread: hasSpreadAttribute(tag),
    });
  }
  return { buttons, formLines };
}

const ALL = [...tsxFiles('app'), ...tsxFiles('components')];
const SCANS = ALL.map((file) => scanButtons(file, readFileSync(join(process.cwd(), file), 'utf8')));
const BUTTONS = SCANS.flatMap((s) => s.buttons);
const FORMS = SCANS.flatMap((s, i) => s.formLines.map((line) => ({ file: ALL[i], line })));

test('scanner detects the risky class: form-contained button without explicit type', () => {
  const risky = scanButtons('synthetic.tsx', '<form onSubmit={save}><button onClick={cancel}>Cancel</button></form>');
  assert.equal(risky.buttons.length, 1);
  assert.equal(risky.buttons[0].inForm, true);
  assert.equal(risky.buttons[0].type, null);
  const safe = scanButtons(
    'synthetic.tsx',
    '<form onSubmit={save}><button type="button" onClick={() => go(1 > 0)}>Cancel</button><button type="submit">Save</button></form><button type="button" onClick={x}>Out</button>',
  );
  assert.deepEqual(
    safe.buttons.map((b) => [b.inForm, b.type]),
    [
      [true, 'button'],
      [true, 'submit'],
      [false, 'button'],
    ],
  );
  // Object spread inside a handler is not a JSX spread attribute;
  // a real {...props} spread (which could override type) is flagged.
  const handlerSpread = scanButtons('synthetic.tsx', '<button type="button" onClick={() => setState((p) => ({ ...p, open: true }))}>Open</button>');
  assert.equal(handlerSpread.buttons[0].spread, false);
  const jsxSpread = scanButtons('synthetic.tsx', '<button type="button" {...props}>Open</button>');
  assert.equal(jsxSpread.buttons[0].spread, true);
});

test('every button in app/ + components/ carries an explicit literal type', () => {
  assert.ok(BUTTONS.length >= 414, `expected at least the 414 buttons found at 6b7a03f, got ${BUTTONS.length}`);
  const offenders = BUTTONS.filter((b) => b.type === null || b.spread).map(
    (b) => `${b.file}:${b.line} type=${b.type} spread=${b.spread}`,
  );
  assert.deepEqual(offenders, []);
  assert.deepEqual(
    [...new Set(BUTTONS.map((b) => b.type))].sort(),
    ['button', 'submit'],
  );
});

test('no form-contained button lacks explicit type; each form has exactly one submit', () => {
  assert.ok(FORMS.length >= 27, `expected at least the 27 forms found at 6b7a03f, got ${FORMS.length}`);
  for (const form of FORMS) {
    const inside = BUTTONS.filter((b) => b.file === form.file && b.formLine === form.line);
    assert.ok(
      inside.every((b) => b.type !== null),
      `${form.file} form@${form.line} has a button without explicit type`,
    );
    assert.equal(
      inside.filter((b) => b.type === 'submit').length,
      1,
      `${form.file} form@${form.line} must have exactly one intended submit`,
    );
    // Non-submit actions inside a form must be type="button" with a
    // handler — never an implicit submit.
    for (const b of inside.filter((x) => x.type === 'button')) {
      assert.ok(b.onClick, `${b.file}:${b.line} in-form type="button" without onClick`);
    }
  }
});

test('no submit button sits outside a form or carries its own onClick', () => {
  const offenders = BUTTONS.filter((b) => b.type === 'submit' && (!b.inForm || b.onClick)).map(
    (b) => `${b.file}:${b.line} inForm=${b.inForm} onClick=${b.onClick}`,
  );
  assert.deepEqual(offenders, []);
});

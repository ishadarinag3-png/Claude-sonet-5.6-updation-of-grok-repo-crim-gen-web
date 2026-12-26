import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Image/icon/link/role audit of app/ + components/ at 04a8f0e (after
// next16 input semantics). Scripted scan, 137 .tsx files (app/api
// excluded):
//   (1) Images: 0 raw <img>; 5 next/image <Image>, every one with a
//       non-empty descriptive alt (i18n figureAlt/label.alt/imageAlt,
//       a literal painting description, course.title). No empty-alt
//       or missing-alt defect.
//   (2) Icons: 596 lucide-react icon usages, 508 with explicit
//       aria-hidden. The other 88 are NOT a runtime defect:
//       lucide-react 0.553 Icon.js injects aria-hidden="true" itself
//       when the icon has no children and no a11y prop, so decorative
//       icons are already hidden and no churn was made. The one real
//       icon defect is the inverse: CoursesDirectoryClient's
//       completed-lesson CheckCircle2 carries aria-label
//       (strings.courses.completedAria) with no role, so the svg's
//       name is not reliably exposed; it now has role="img".
//   (3) Links: 68 <a> + 176 <Link>, every one with href, none
//       href="#"; 40 target="_blank", every one with rel. No defect.
//   (4) tabIndex: 0 positive values. role="button": 0 (the 2 div
//       onClick handlers are modal backdrops with role="dialog").
//       aria-hidden on a/link/button/input/select/textarea: 0.
//   (5) The genuine residual class is aria-label/aria-labelledby on
//       generic elements with no role, where naming is prohibited
//       and the label is silently dropped by assistive tech:
//       7 instances fixed attribute-only — JudgmentsPortal active-
//       filters row, BilingualAudioParityPanel correspondence
//       badges, SpecialStatutesClient draft body + supplements,
//       PracticeTutorClient rubric feedback (all role="group"), and
//       EditableDiagramStudio loading canvas (role="status"). The
//       design-system colour swatch duplicated its adjacent heading
//       + hex text, so it is now aria-hidden decorative instead.
//       <ol aria-label> (PunjabPracticeLabClient) is left alone:
//       the list role supports author naming. The diagram preview
//       itself (dangerouslySetInnerHTML svg string, 2 built-in
//       diagrams, no <title>) had no accessible name at all; its
//       wrapper now carries role="img" + aria-label, matching the
//       loading state's label. That label is English-only, like the
//       loading label it mirrors — flagged for Sim's PA/HI pass.
//   (6) Duplicate main landmark (next16 residual): AppShell renders
//       <main id="main-content"> around every page via app/layout,
//       and AdvocateDiaryClient rendered a second <main> inside it
//       on /advocate-diary. It is now a <div> with identical classes;
//       global-error's standalone <main> is the only other one.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (rel === join('app', 'api')) continue;
      out.push(...tsxFiles(rel));
    } else if (entry.name.endsWith('.tsx')) out.push(rel);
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
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0) return i;
  }
  return src.length - 1;
}

interface Tag { file: string; line: number; name: string; text: string }

function allTags(): Tag[] {
  const out: Tag[] = [];
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf8');
    for (const m of src.matchAll(/<([A-Za-z][A-Za-z0-9.]*)(?=[\s>/])/g)) {
      const start = m.index;
      out.push({
        file,
        line: src.slice(0, start).split('\n').length,
        name: m[1],
        text: src.slice(start, tagEnd(src, start) + 1),
      });
    }
  }
  return out;
}

const tags = allTags();
const at = (t: Tag) => `${t.file}:${t.line} <${t.name}>`;

test('next17: no aria-label/labelledby on generic elements without a role', () => {
  const generic = new Set(['div', 'span', 'p', 'li', 'figure', 'figcaption', 'pre']);
  const bad = tags.filter(
    (t) => generic.has(t.name) && /aria-label(ledby)?\s*=/.test(t.text) && !/\brole\s*=/.test(t.text),
  );
  assert.deepEqual(bad.map(at), []);
});

test('next17: lucide icons with aria-label carry role="img"', () => {
  const bad: string[] = [];
  for (const file of [...tsxFiles('app'), ...tsxFiles('components')]) {
    const src = readFileSync(join(process.cwd(), file), 'utf8');
    const imp = src.match(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/);
    if (!imp) continue;
    const names = new Set(
      imp[1].split(',').map((n) => n.trim().split(/\s+as\s+/).pop()?.trim()).filter(Boolean),
    );
    for (const t of tags.filter((x) => x.file === file && names.has(x.name))) {
      if (/aria-label\s*=/.test(t.text) && !/role\s*=\s*["']img["']/.test(t.text)) bad.push(at(t));
    }
  }
  assert.deepEqual(bad, []);
});

test('next17: exactly one main landmark per page shell', () => {
  const mains = tags.filter((t) => t.name === 'main').map((t) => t.file).sort();
  assert.deepEqual(mains, ['app/global-error.tsx', 'components/AppShell.tsx']);
});

test('next17: diagram preview svg wrapper is a named image', () => {
  const preview = tags.filter(
    (t) => t.file === 'components/EditableDiagramStudio.tsx' && t.text.includes('dangerouslySetInnerHTML'),
  );
  assert.equal(preview.length, 1);
  assert.match(preview[0].text, /role\s*=\s*["']img["']/);
  assert.match(preview[0].text, /aria-label\s*=/);
});

test('next17: images, links, tabIndex, role misuse stay clean', () => {
  const bad: string[] = [];
  for (const t of tags) {
    if (t.name === 'img' && !/\balt\s*=/.test(t.text)) bad.push(`${at(t)} missing alt`);
    // next20: alt="" is the correct decorative marker (course-card
    // artwork duplicating its heading); only a missing alt fails.
    if (t.name === 'Image' && !/\balt\s*=\s*(\{[^}]+\}|"[^"]*"|'[^']*')/.test(t.text)) {
      bad.push(`${at(t)} missing alt`);
    }
    if ((t.name === 'a' || t.name === 'Link')) {
      if (!/\bhref\s*=/.test(t.text)) bad.push(`${at(t)} missing href`);
      if (/href\s*=\s*["']#["']/.test(t.text)) bad.push(`${at(t)} href="#"`);
      if (t.text.includes('_blank') && !/\brel\s*=/.test(t.text)) bad.push(`${at(t)} _blank no rel`);
      if (/aria-hidden\s*=/.test(t.text)) bad.push(`${at(t)} aria-hidden link`);
    }
    if (['button', 'input', 'select', 'textarea'].includes(t.name) && /aria-hidden\s*=/.test(t.text)) {
      bad.push(`${at(t)} aria-hidden focusable`);
    }
    if (/tabIndex\s*=\s*\{?\s*[1-9]/.test(t.text)) bad.push(`${at(t)} positive tabIndex`);
    if (/role\s*=\s*["']button["']/.test(t.text)) bad.push(`${at(t)} role=button`);
  }
  assert.deepEqual(bad, []);
});

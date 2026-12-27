import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Heading-structure scan of app/ + components/ at e13042d (after next13):
// 463 headings (44 h1, 162 h2, 202 h3, 52 h4, 3 h5), no empty headings,
// and exactly one in-file level skip. Render-tree follow-up found the
// real defects fixed here; tag level only changed, className/copy kept:
//
// 1. /courses LazyPanelShell renders its disclosure title as <h2>, but
//    10 of its 13 lazy panels (Phase 11-19 + Essential Law Books) opened
//    with their own <h2>, so panel titles were outline siblings of the
//    shell title instead of children, and their h3/h4 subsections sat a
//    level too high. Phase18PracticeSupplement already used h3/h4 under
//    the shell, proving the intended nesting. Those 10 panels shift
//    down one level (h2->h3, h3->h4, h4->h5). The 2 Academic companion
//    panels are dual-use (h2 is correct as a sibling section on lesson
//    pages), so they take a headingLevel prop the shell passes as 3.
// 2. AiChamberSection (home): section <h2> then the research tab's
//    web-sources <h4> with no guaranteed h3 between (the Markdown
//    report above it may contain none) — now <h3>.
// 3. EmptyState hard-coded <h3>; on /courses it renders directly under
//    the page <h1> (module grid section has only an aria-label), an
//    h1->h3 skip when a filter matches nothing. EmptyState/ErrorState
//    take headingLevel (default 3, correct for the other callers, which
//    all sit under an <h2>); /courses passes 2.
//
// False positives checked, not churned:
// - Files with 2 <h1> (admin, admin/plans, notebook,
//   JudgmentDetailClient) are mutually exclusive early returns
//   (guest/owner, not-found/found) — one h1 per render.
// - Pages with no <h1> in page.tsx delegate to a client component that
//   carries the single h1; SiteHeader/SiteFooter/DesktopSidebar have
//   no headings, MobileNavigation's h2/h3 are inside its modal drawer
//   after <main>, ErrorBoundaryView's h1 replaces the page.
// Residuals: CollapsibleHomeSection's title bar is a <span> (children
// carry their own h2s); AI Markdown report headings are model output,
// not source-controlled.

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(rel));
    else if (entry.name.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

function headingLevels(src: string): number[] {
  return [...src.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
}

const ALL = [...tsxFiles('app'), ...tsxFiles('components')];
const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

test('no file skips a heading level in source order, and none is empty', () => {
  const offenders: string[] = [];
  for (const file of ALL) {
    const src = read(file);
    const levels = headingLevels(src);
    for (let i = 1; i < levels.length; i += 1) {
      if (levels[i] > levels[i - 1] + 1) {
        offenders.push(`${file}: h${levels[i - 1]} -> h${levels[i]}`);
      }
    }
    if (/<h[1-6]\b[^>]*>\s*<\/h[1-6]>/.test(src)) offenders.push(`${file}: empty heading`);
  }
  assert.deepEqual(offenders, []);
});

test('only the mutually-exclusive early-return files carry two h1s', () => {
  const multi = ALL.filter((file) => headingLevels(read(file)).filter((l) => l === 1).length > 1)
    .sort();
  assert.deepEqual(multi, [
    'components/JudgmentDetailClient.tsx',
    'components/admin/AdminClient.tsx',
    'components/admin/AdminPlansClient.tsx',
    'components/notebook/NotebookClient.tsx',
  ]);
  for (const file of multi) {
    assert.equal(headingLevels(read(file)).filter((l) => l === 1).length, 2, file);
  }
});

const SHELL_PANELS = [
  'Phase11ComplaintJourneyPanel',
  'Phase12CustodyBailOfficesPanel',
  'Phase13MedicalForensicRecordsPanel',
  'Phase14ExhibitsElectronicEvidencePanel',
  'Phase15TrialAdvocacyPanel',
  'Phase16VigilanceNdpsArmsPanel',
  'Phase17MatrimonialProtectiveRemediesPanel',
  'Phase18MotorAccidentsMactPanel',
  'Phase18PracticeSupplement',
  'Phase19PunjabSpecialCyberFinancialPanel',
  'EssentialLawBooksReference',
];

test('every /courses lazy panel nests under the shell h2 (opens at h3)', () => {
  const shell = read('components/CoursesDirectoryClient.tsx');
  assert.match(shell, /<h2>\s*<button[^>]*aria-expanded/);
  assert.match(shell, /<Panel headingLevel=\{3\} \/>/);
  for (const panel of SHELL_PANELS) {
    const levels = headingLevels(read(`components/courses/${panel}.tsx`));
    assert.equal(levels[0], 3, `${panel} must open at h3 under the shell h2`);
    assert.ok(!levels.includes(2), `${panel} must not contain an h2`);
  }
  // Dual-use Academic panels default to h2 (lesson pages) and accept 3.
  for (const file of [
    'components/AcademicPhase01CompanionPanel.tsx',
    'components/AcademicPhasesCompanionPanel.tsx',
  ]) {
    assert.match(read(file), /headingLevel = 2/, file);
    assert.match(read(file), /headingLevel === 3 \? 'h3' : 'h2'/, file);
  }
});

test('AiChamberSection outline is h2 then h3, with no h4', () => {
  assert.deepEqual(headingLevels(read('components/AiChamberSection.tsx')), [2, 3]);
});

test('EmptyState under the /courses h1 renders at h2; default stays h3', () => {
  const states = read('components/ui/States.tsx');
  assert.equal((states.match(/headingLevel = 3/g) ?? []).length, 2);
  assert.match(states, /headingLevel === 2 \? \(\s*<h2 /);
  const courses = read('components/CoursesDirectoryClient.tsx');
  assert.match(courses, /<EmptyState\s+headingLevel=\{2\}/);
  // No other caller passes headingLevel: they all sit under an h2.
  for (const file of ALL) {
    if (file === 'components/CoursesDirectoryClient.tsx') continue;
    assert.ok(!/<(EmptyState|ErrorState)[^>]*headingLevel/.test(read(file)), file);
  }
});

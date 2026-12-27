/**
 * Regenerates lib/academic-phases/lesson-link-index.ts — slim lesson→phase
 * link projection so LessonDetailClient does not import the full academic
 * registry (~9.5 MB source) or AC01 chapters just to decide whether the
 * companion panels render. Panels themselves are next/dynamic chunks.
 * Run after any lessonLinks change: bun scripts/generate-academic-lesson-links.ts
 *
 * Fail-closed (infra-generators2): the generated index previously had no
 * runtime freeze and getAcademicPhaseIdsForLesson returned the live mutable
 * array, so any caller could rewrite phase links for every other surface.
 * This generator now emits a deep-freeze block for both exports (and
 * regeneration retains it). Output is deterministic (registry record order
 * for phase keys, stable-sorted AC01 keys, no timestamps), source data is
 * validated before anything is written (malformed slugs/keys throw and the
 * existing file is untouched), and the write is atomic via a same-directory
 * temp file + rename. Importing this module has no side effects; the CLI
 * runs only when invoked directly.
 */
import { existsSync, lstatSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACADEMIC_STUDY_PHASES } from '../lib/academic-phases/registry';
import { AC01_CHAPTERS } from '../lib/academic-phases/ac01-phase01';

export const LESSON_LINK_OUTPUT = 'lib/academic-phases/lesson-link-index.ts';

/** Runtime freeze block appended to the generated file. */
export const LESSON_LINK_FREEZE_BLOCK = `
// Shared link index is read-only at runtime: getAcademicPhaseIdsForLesson
// returns the stored array directly, so deep-freeze both exports to stop a
// caller mutating phase links for every other surface. Emitted by
// scripts/generate-academic-lesson-links.ts — regeneration retains it.
function deepFreezeLessonLinks(value: unknown): void {
  const seen = new Set<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    for (const nested of Object.values(current)) stack.push(nested);
    Object.freeze(current);
  }
}
deepFreezeLessonLinks(ACADEMIC_PHASE_IDS_BY_LESSON);
deepFreezeLessonLinks(AC01_LESSON_KEYS);
`;

export interface LessonLinkIndex {
  phases: Record<string, string[]>;
  ac01: string[];
}

// Slugs become lookup keys, never paths: refuse separators, dots, whitespace
// and traversal segments outright rather than emitting a poisoned key.
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function assertSlug(value: unknown, path: string): string {
  if (typeof value !== 'string' || !SLUG_PATTERN.test(value)) {
    throw new Error(`Malformed lesson links: ${path} is not a valid slug: ${String(value)}`);
  }
  return value;
}

function assertLessonKey(key: unknown, path: string): string {
  if (typeof key !== 'string') {
    throw new Error(`Malformed lesson links: ${path} key is not a string`);
  }
  const parts = key.split('/');
  if (parts.length !== 2) {
    throw new Error(`Malformed lesson links: ${path} key "${key}" is not courseSlug/lessonSlug`);
  }
  assertSlug(parts[0], `${path} key "${key}" course slug`);
  assertSlug(parts[1], `${path} key "${key}" lesson slug`);
  return key;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateLessonLinkIndex(data: unknown): asserts data is LessonLinkIndex {
  if (!isPlainRecord(data)) {
    throw new Error('Malformed lesson links: expected { phases, ac01 }');
  }
  for (const key of Object.keys(data)) {
    if (key !== 'phases' && key !== 'ac01') {
      throw new Error(`Malformed lesson links: unexpected field ${key}`);
    }
  }
  if (!isPlainRecord(data.phases) || Object.keys(data.phases).length === 0) {
    throw new Error('Malformed lesson links: phases is empty or not an object');
  }
  for (const [key, phaseIds] of Object.entries(data.phases)) {
    assertLessonKey(key, 'phases');
    if (!Array.isArray(phaseIds) || phaseIds.length === 0) {
      throw new Error(`Malformed lesson links: phases["${key}"] is empty or not an array`);
    }
    const seen = new Set<string>();
    for (const phaseId of phaseIds) {
      if (typeof phaseId !== 'string' || phaseId.trim() === '' || /[\s/\\]/.test(phaseId)) {
        throw new Error(`Malformed lesson links: invalid phase id in phases["${key}"]`);
      }
      if (seen.has(phaseId)) {
        throw new Error(`Malformed lesson links: duplicate phase id "${phaseId}" in phases["${key}"]`);
      }
      seen.add(phaseId);
    }
  }
  if (!Array.isArray(data.ac01)) {
    throw new Error('Malformed lesson links: ac01 is not an array');
  }
  data.ac01.forEach((key, i) => {
    assertLessonKey(key, 'ac01');
    if (i > 0 && (data.ac01 as string[])[i - 1] >= (key as string)) {
      throw new Error('Malformed lesson links: ac01 keys must be sorted and unique');
    }
  });
}

export function buildLessonLinkIndex(
  phases: typeof ACADEMIC_STUDY_PHASES = ACADEMIC_STUDY_PHASES,
  chapters: typeof AC01_CHAPTERS = AC01_CHAPTERS,
): LessonLinkIndex {
  if (!Array.isArray(phases) || phases.length === 0) {
    throw new Error('Malformed lesson links: academic phase registry is empty');
  }
  const byLesson: Record<string, string[]> = {};
  for (const phase of phases) {
    if (typeof phase.academicPhase !== 'string' || phase.academicPhase.trim() === '') {
      throw new Error('Malformed lesson links: phase without an academicPhase id');
    }
    if (!Array.isArray(phase.lessonLinks)) {
      throw new Error(`Malformed lesson links: ${phase.academicPhase}.lessonLinks is not an array`);
    }
    for (const link of phase.lessonLinks) {
      const key = `${assertSlug(link.courseSlug, `${phase.academicPhase} courseSlug`)}/${assertSlug(link.lessonSlug, `${phase.academicPhase} lessonSlug`)}`;
      const ids = (byLesson[key] ??= []);
      // Registry order is the deterministic order; a repeated link for the
      // same phase is a duplicate, not a second entry.
      if (!ids.includes(phase.academicPhase)) ids.push(phase.academicPhase);
    }
  }
  if (!Array.isArray(chapters) || chapters.length === 0) {
    throw new Error('Malformed lesson links: AC01 chapter list is empty');
  }
  const ac01: string[] = [
    ...new Set(
      chapters.map(
        (c) =>
          `${assertSlug(c.existingCourseSlug, 'AC01 existingCourseSlug')}/${assertSlug(c.existingParentLessonSlug, 'AC01 existingParentLessonSlug')}`,
      ),
    ),
  ].sort();
  const data: LessonLinkIndex = { phases: byLesson, ac01 };
  validateLessonLinkIndex(data);
  return data;
}

export function renderLessonLinkIndex(data: LessonLinkIndex): string {
  validateLessonLinkIndex(data);
  return `/**
 * GENERATED by scripts/generate-academic-lesson-links.ts — do not edit by hand.
 * Slim projection: lesson key -> academic phase ids (verbatim from registry
 * lessonLinks) and AC01-linked lesson keys. Heavy phase content stays in
 * lib/academic-phases/* and loads only via the dynamic companion panels.
 * tests/unit/academic-lesson-links-slim.test.ts fails if this drifts.
 */

export const ACADEMIC_PHASE_IDS_BY_LESSON: Record<string, string[]> = ${JSON.stringify(data.phases, null, 2)};

export const AC01_LESSON_KEYS: string[] = ${JSON.stringify(data.ac01, null, 2)};

export function getAcademicPhaseIdsForLesson(courseSlug: string, lessonSlug: string): string[] {
  return ACADEMIC_PHASE_IDS_BY_LESSON[\`\${courseSlug}/\${lessonSlug}\`] ?? [];
}

export function hasAc01ChaptersForLesson(courseSlug: string, lessonSlug: string): boolean {
  return AC01_LESSON_KEYS.includes(\`\${courseSlug}/\${lessonSlug}\`);
}
${LESSON_LINK_FREEZE_BLOCK}`;
}

/** Output must stay inside the repo root; absolute/traversal paths refuse. */
export function resolveOutputPath(repoRoot: string, relativePath: string): string {
  if (!relativePath || isAbsolute(relativePath)) {
    throw new Error(`Refusing absolute or empty output path: ${relativePath}`);
  }
  const root = resolve(repoRoot);
  const target = resolve(root, relativePath);
  if (!target.startsWith(root + sep)) {
    throw new Error(`Refusing output path outside repo root: ${relativePath}`);
  }
  return target;
}

/**
 * Atomic write: render/validate fully first, refuse output without the
 * freeze block, then temp-file + rename in the same directory so a failure
 * never leaves a partial or truncated generated file behind.
 */
export function writeGeneratedOutput(outputPath: string, contents: string): void {
  if (!contents.endsWith(LESSON_LINK_FREEZE_BLOCK)) {
    throw new Error('Refusing to write generated lesson-link index without its freeze block');
  }
  // A symlinked output file/dir would redirect the write outside the
  // repo despite the lexical root check; refuse before touching anything.
  for (const target of [dirname(outputPath), outputPath]) {
    if (existsSync(target) && lstatSync(target).isSymbolicLink()) {
      throw new Error(`Refusing to write generated output through symlinked path: ${target}`);
    }
  }
  const tmp = join(dirname(outputPath), `.${basename(outputPath)}.tmp-${process.pid}`);
  // Only remove the temp file if this call created it: on EEXIST the
  // pre-existing file at the predictable temp path is not ours to delete.
  let created = false;
  try {
    writeFileSync(tmp, contents, { encoding: 'utf8', flag: 'wx' });
    created = true;
    renameSync(tmp, outputPath);
  } catch (error) {
    if (created) rmSync(tmp, { force: true });
    throw error;
  }
}

function main(): void {
  const data = buildLessonLinkIndex();
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  writeGeneratedOutput(
    resolveOutputPath(repoRoot, LESSON_LINK_OUTPUT),
    renderLessonLinkIndex(data),
  );
  console.log(
    `wrote lesson-link-index: ${Object.keys(data.phases).length} lessons, ${data.ac01.length} ac01 keys`,
  );
}

// Symlink-safe entry check: comparing argv[1] lexically would silently
// exit 0 (stale generated output) when invoked through a symlink on a
// runtime that does not realpath argv[1] (cf. script-guards.mjs).
function isInvokedDirectly(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isInvokedDirectly()) {
  // Unknown arguments refuse: a typo must not silently regenerate.
  if (process.argv.slice(2).length > 0) {
    console.error('unknown argument (value not echoed; this generator takes no arguments)');
    process.exit(2);
  }
  main();
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  GLOBAL_SEARCH_INDEX_FREEZE_BLOCK,
  buildGlobalSearchIndex,
  renderGlobalSearchIndex,
  resolveOutputPath as resolveSearchOutputPath,
  validateGlobalSearchIndex,
  writeGeneratedOutput as writeSearchOutput,
} from '../../scripts/generate-global-search-index';
import {
  COURSE_METADATA_FREEZE_BLOCK,
  buildCourseMetadata,
  renderCourseMetadata,
  resolveOutputPath as resolveCourseOutputPath,
  validateCourseMetadata,
  writeGeneratedOutput as writeCourseOutput,
} from '../../scripts/generate-course-metadata';
import {
  LESSON_LINK_FREEZE_BLOCK,
  buildLessonLinkIndex,
  renderLessonLinkIndex,
  resolveOutputPath as resolveLessonOutputPath,
  validateLessonLinkIndex,
  writeGeneratedOutput as writeLessonOutput,
} from '../../scripts/generate-academic-lesson-links';
import {
  AC01_LESSON_KEYS,
  ACADEMIC_PHASE_IDS_BY_LESSON,
  getAcademicPhaseIdsForLesson,
} from '../../lib/academic-phases/lesson-link-index';

/**
 * Generator freeze retention (infra-generators2): lib/global-search-index.ts
 * and lib/course-metadata.ts were deep-frozen at runtime by later slices,
 * but their generators did not emit the freeze, so regeneration would
 * silently unfreeze shared catalogue/search data. The lesson-link index had
 * no freeze at all and its getter returned the live mutable array. These
 * tests pin: generators emit the exact freeze block, output is deterministic
 * and byte-identical to the committed generated files, malformed source data
 * fails closed before anything is written, writes are atomic, and output
 * paths cannot escape the repo root.
 */
const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('generator freeze retention', () => {
  it('global search render is byte-identical to the committed frozen index', () => {
    const rendered = renderGlobalSearchIndex(buildGlobalSearchIndex());
    assert.equal(rendered, read('lib/global-search-index.ts'));
    assert.ok(rendered.endsWith(GLOBAL_SEARCH_INDEX_FREEZE_BLOCK));
    assert.equal(rendered.split('deepFreezeIndex(indexExport)').length - 1, 1);
  });

  it('course metadata render is byte-identical to the committed frozen catalogue', () => {
    const rendered = renderCourseMetadata(buildCourseMetadata());
    assert.equal(rendered, read('lib/course-metadata.ts'));
    assert.ok(rendered.endsWith(COURSE_METADATA_FREEZE_BLOCK));
    assert.equal(rendered.split('deepFreezeCatalogue(ACADEMY_COURSE_METADATA)').length - 1, 1);
  });

  it('lesson-link render is byte-identical to the committed index and freezes it', () => {
    const rendered = renderLessonLinkIndex(buildLessonLinkIndex());
    assert.equal(rendered, read('lib/academic-phases/lesson-link-index.ts'));
    assert.ok(rendered.endsWith(LESSON_LINK_FREEZE_BLOCK));
    assert.ok(Object.isFrozen(ACADEMIC_PHASE_IDS_BY_LESSON));
    assert.ok(Object.isFrozen(AC01_LESSON_KEYS));
    const [firstKey] = Object.keys(ACADEMIC_PHASE_IDS_BY_LESSON);
    assert.ok(Object.isFrozen(ACADEMIC_PHASE_IDS_BY_LESSON[firstKey]));
    const [courseSlug, lessonSlug] = firstKey.split('/');
    assert.ok(Object.isFrozen(getAcademicPhaseIdsForLesson(courseSlug, lessonSlug)));
  });
});

describe('generator determinism', () => {
  it('renders identical bytes on repeat and carries no timestamp', () => {
    for (const rendered of [
      renderGlobalSearchIndex(buildGlobalSearchIndex()),
      renderCourseMetadata(buildCourseMetadata()),
      renderLessonLinkIndex(buildLessonLinkIndex()),
    ]) {
      assert.doesNotMatch(rendered, /\b20\d\d-\d\d-\d\d[T ]\d\d:\d\d/);
    }
    assert.equal(
      renderGlobalSearchIndex(buildGlobalSearchIndex()),
      renderGlobalSearchIndex(buildGlobalSearchIndex()),
    );
    assert.equal(renderCourseMetadata(buildCourseMetadata()), renderCourseMetadata(buildCourseMetadata()));
    assert.equal(
      renderLessonLinkIndex(buildLessonLinkIndex()),
      renderLessonLinkIndex(buildLessonLinkIndex()),
    );
  });

  it('global search render uses canonical export order regardless of input key order', () => {
    const index = buildGlobalSearchIndex();
    const shuffled = Object.fromEntries(Object.entries(index).reverse());
    assert.equal(renderGlobalSearchIndex(shuffled), renderGlobalSearchIndex(index));
  });
});

describe('generator fail-closed validation', () => {
  it('rejects missing/extra/empty datasets and undefined or non-finite fields', () => {
    const index = buildGlobalSearchIndex();
    assert.throws(() => validateGlobalSearchIndex({ ...index, EXTRA: [] }), /unexpected|extra/i);
    const { SAMPLE_JUDGMENTS: _dropped, ...missing } = index;
    assert.throws(() => validateGlobalSearchIndex(missing), /missing/i);
    assert.throws(() => validateGlobalSearchIndex({ ...index, SAMPLE_JUDGMENTS: [] }), /empty/i);
    assert.throws(
      () =>
        validateGlobalSearchIndex({
          ...index,
          SAMPLE_JUDGMENTS: [{ id: 'x', slug: undefined }],
        }),
      /undefined/i,
    );
    assert.throws(
      () =>
        validateGlobalSearchIndex({
          ...index,
          ACADEMY_COURSES: [{ id: 'x', slug: 'y', moduleNumber: Number.NaN }],
        }),
      /finite|NaN/i,
    );
    const circular: Record<string, unknown> = { id: 'x' };
    circular.self = circular;
    assert.throws(
      () => validateGlobalSearchIndex({ ...index, SAMPLE_JUDGMENTS: [circular] }),
      /circular/i,
    );
  });

  it('rejects duplicate ids/slugs in the search index', () => {
    const index = buildGlobalSearchIndex();
    const [first] = index.SAMPLE_JUDGMENTS;
    assert.throws(
      () => validateGlobalSearchIndex({ ...index, SAMPLE_JUDGMENTS: [first, first] }),
      /duplicate/i,
    );
  });

  it('rejects malformed course metadata', () => {
    const slim = buildCourseMetadata();
    assert.throws(() => validateCourseMetadata([]), /empty/i);
    assert.throws(() => validateCourseMetadata([slim[0], slim[0]]), /duplicate/i);
    assert.throws(
      () => validateCourseMetadata([{ ...slim[0], lessons: [] }]),
      /lessons/i,
    );
    assert.throws(
      () => validateCourseMetadata([{ ...slim[0], moduleNumber: 1.5 }]),
      /moduleNumber/i,
    );
    assert.throws(
      () => validateCourseMetadata([{ ...slim[0], titlePa: '' }]),
      /titlePa/i,
    );
    assert.throws(
      () =>
        validateCourseMetadata([
          { ...slim[0], lessons: [{ ...slim[0].lessons[0], slug: undefined }] },
        ] as never),
      /slug/i,
    );
  });

  it('rejects malformed lesson-link data and traversal slugs', () => {
    const data = buildLessonLinkIndex();
    assert.throws(
      () => validateLessonLinkIndex({ phases: { '../evil': ['AC01'] }, ac01: [] }),
      /key|slug/i,
    );
    assert.throws(
      () => validateLessonLinkIndex({ phases: { 'a/b': [] }, ac01: [] }),
      /empty/i,
    );
    assert.throws(
      () => validateLessonLinkIndex({ phases: { 'a/b': ['AC01', 'AC01'] }, ac01: [] }),
      /duplicate/i,
    );
    assert.throws(
      () => validateLessonLinkIndex({ phases: data.phases, ac01: ['b/b', 'a/a'] }),
      /sorted/i,
    );
    assert.throws(
      () =>
        buildLessonLinkIndex(
          [{ academicPhase: 'AC99', lessonLinks: [{ courseSlug: '..', lessonSlug: 'x' }] }] as never,
          [],
        ),
      /slug/i,
    );
  });
});

describe('generator output path safety and atomic writes', () => {
  it('refuses output paths escaping the repo root', () => {
    for (const resolve of [resolveSearchOutputPath, resolveCourseOutputPath, resolveLessonOutputPath]) {
      assert.throws(() => resolve(root, '../evil.ts'), /outside|escape/i);
      assert.throws(() => resolve(root, 'lib/../../evil.ts'), /outside|escape/i);
      assert.throws(() => resolve(root, '/tmp/evil.ts'), /absolute|outside/i);
      assert.equal(resolve(root, 'lib/example.ts'), join(root, 'lib/example.ts'));
    }
  });

  it('writes atomically, leaves no temp file, and refuses unfrozen output', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clpav4-generators-'));
    try {
      const target = join(dir, 'out.ts');
      writeFileSync(target, 'original\n');
      for (const write of [writeSearchOutput, writeCourseOutput, writeLessonOutput]) {
        assert.throws(() => write(target, 'export const x = [];\n'), /freeze/i);
        assert.equal(readFileSync(target, 'utf8'), 'original\n');
      }
      writeSearchOutput(target, renderGlobalSearchIndex(buildGlobalSearchIndex()));
      assert.equal(readFileSync(target, 'utf8'), read('lib/global-search-index.ts'));
      assert.deepEqual(readdirSync(dir), ['out.ts']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

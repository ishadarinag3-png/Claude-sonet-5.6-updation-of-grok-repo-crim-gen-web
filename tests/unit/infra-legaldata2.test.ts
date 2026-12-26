import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { mock } from 'bun:test';

// Controllable Firestore page source for readPages; registered before the
// dynamic import below so lib/read-pages binds to this stub.
// Test isolation: a static import of a module this file mock.module()s
// binds to whichever mock an earlier file registered (and re-registering
// it in after() poisons later files), so the real implementation is
// captured through a '?real' specifier Bun treats as a distinct module.
// After this file the mocks delegate to that real implementation and
// mock.restore() clears the registrations for downstream suites.
const actualFirestore = (await import(
  'firebase/firestore?real' as string
)) as typeof import('firebase/firestore');
let pageQueue: unknown[] = [];
// Bun mock.module registrations leak into later test files in the same
// process: after this file, the stub delegates to the real Firestore
// module (spread, so no export goes missing) and mock.restore()
// clears the registration, so downstream suites see production
// behaviour.
let mocksActive = true;
after(() => {
  mocksActive = false;
  pageQueue = [];
  mock.restore();
});
// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { pageQueue = []; });

mock.module('firebase/firestore', () => ({
  ...actualFirestore,
  getDocsFromServer: async (...args: unknown[]) =>
    mocksActive
      ? pageQueue.shift()
      : (actualFirestore.getDocsFromServer as (...a: unknown[]) => unknown)(...args),
  query: (...args: unknown[]) =>
    mocksActive ? args[0] : (actualFirestore.query as (...a: unknown[]) => unknown)(...args),
  startAfter: (...args: unknown[]) =>
    mocksActive
      ? args[0]
      : (actualFirestore.startAfter as (...a: unknown[]) => unknown)(...args),
}));

import {
  ACADEMY_COURSES,
  DRAFTING_TEMPLATES,
  PUNJAB_COURT_GLOSSARY,
  STATUTE_TRANSITION_TABLE,
} from '../../lib/legal-data';
import { SAMPLE_JUDGMENTS } from '../../lib/sample-judgments';
import { ESSENTIAL_BOOK_GROUPS } from '../../lib/essential-law-books';
import { ACADEMY_COURSE_METADATA } from '../../lib/course-metadata';
import {
  BILINGUAL_LEGAL_LEXICON,
  CADENCE_LABELS,
  DIGESTS_DISCLAIMER,
  DIGEST_CADENCES,
  LEXICON_CATEGORIES,
  LEXICON_CATEGORY_LABELS,
  buildPersonalisedLegalDigest,
  formatDigestBilingualText,
  searchBilingualLegalLexicon,
  validateDigestPreferenceStorage,
} from '../../lib/legal-digests-bilingual';

const as = <T,>(v: unknown): T => v as T;
const attempt = (fn: () => void) => {
  try {
    fn();
  } catch {
    /* frozen structures throw in strict mode; either way value must hold */
  }
};

describe('infra-legaldata2: shared exported data cannot be mutated by callers', () => {
  it('sample judgments stay marked sample / never official-verified', () => {
    assert.ok(SAMPLE_JUDGMENTS.length >= 1);
    for (const j of SAMPLE_JUDGMENTS) {
      assert.equal(j.isSample, true);
      assert.ok(Object.isFrozen(j));
      assert.ok(Object.isFrozen(j.statutes));
    }
    assert.ok(Object.isFrozen(SAMPLE_JUDGMENTS));
    const first = SAMPLE_JUDGMENTS[0];
    attempt(() => {
      as<{ isSample: boolean }>(first).isSample = false;
    });
    attempt(() => {
      as<unknown[]>(SAMPLE_JUDGMENTS).push({ isSample: false, status: 'published' });
    });
    assert.equal(SAMPLE_JUDGMENTS[0].isSample, true);
    assert.ok(SAMPLE_JUDGMENTS.every((j) => j.isSample === true));
  });

  it('legal-data catalogues are deep-frozen', () => {
    for (const table of [
      STATUTE_TRANSITION_TABLE,
      PUNJAB_COURT_GLOSSARY,
      ACADEMY_COURSES,
      DRAFTING_TEMPLATES,
    ]) {
      assert.ok(Object.isFrozen(table));
      assert.ok(table.length >= 1);
      assert.ok(Object.isFrozen(table[0]));
    }
    const course = ACADEMY_COURSES[0];
    assert.ok(Object.isFrozen(course.lessons));
    assert.ok(Object.isFrozen(course.lessons[0]));
    assert.ok(Object.isFrozen(course.lessons[0].mcqs));
    assert.ok(Object.isFrozen(course.lessons[0].checklist));
    const template = DRAFTING_TEMPLATES[0];
    assert.ok(Object.isFrozen(template.fields));
    assert.ok(Object.isFrozen(template.fields[0]));
    assert.ok(Object.isFrozen(template.requiredAnnexures));
    const title = course.title;
    attempt(() => {
      as<{ title: string }>(course).title = 'tampered';
    });
    assert.equal(ACADEMY_COURSES[0].title, title);
  });

  it('essential books and course metadata are deep-frozen', () => {
    assert.ok(Object.isFrozen(ESSENTIAL_BOOK_GROUPS));
    assert.ok(Object.isFrozen(ESSENTIAL_BOOK_GROUPS[0]));
    assert.ok(Object.isFrozen(ESSENTIAL_BOOK_GROUPS[0].entries));
    assert.ok(Object.isFrozen(ESSENTIAL_BOOK_GROUPS[0].entries[0]));
    assert.ok(Object.isFrozen(ACADEMY_COURSE_METADATA));
    assert.ok(Object.isFrozen(ACADEMY_COURSE_METADATA[0]));
    assert.ok(Object.isFrozen(ACADEMY_COURSE_METADATA[0].lessons));
    assert.ok(Object.isFrozen(ACADEMY_COURSE_METADATA[0].lessons[0]));
  });

  it('digest constants, labels, disclaimer and lexicon are deep-frozen', () => {
    assert.ok(Object.isFrozen(DIGEST_CADENCES));
    assert.ok(Object.isFrozen(LEXICON_CATEGORIES));
    assert.ok(Object.isFrozen(CADENCE_LABELS));
    assert.ok(Object.isFrozen(CADENCE_LABELS.daily));
    assert.ok(Object.isFrozen(LEXICON_CATEGORY_LABELS));
    assert.ok(Object.isFrozen(LEXICON_CATEGORY_LABELS['fir-investigation']));
    assert.ok(Object.isFrozen(DIGESTS_DISCLAIMER));
    assert.ok(Object.isFrozen(BILINGUAL_LEGAL_LEXICON));
    assert.ok(Object.isFrozen(BILINGUAL_LEGAL_LEXICON[0]));
    assert.ok(Object.isFrozen(BILINGUAL_LEGAL_LEXICON[0].term));
    assert.ok(Object.isFrozen(BILINGUAL_LEGAL_LEXICON[0].linkedStatutoryMappingIds));
    assert.ok(BILINGUAL_LEGAL_LEXICON.every((e) => e.syntheticDemoRecord === true));
  });
});

describe('infra-legaldata2: digest storage validation fails closed', () => {
  it('truthy non-boolean encryption declarations never widen storage', () => {
    for (const bogus of ['yes', 'true', 1, {}, []]) {
      const r = validateDigestPreferenceStorage(
        as({ containsConfidentialClientData: true, isEncrypted: bogus }),
      );
      assert.equal(r.allowed, false, `isEncrypted=${String(bogus)}`);
    }
    assert.equal(
      validateDigestPreferenceStorage({
        containsConfidentialClientData: true,
        isEncrypted: true,
      }).allowed,
      true,
    );
  });

  it('malformed confidentiality declarations are treated as confidential', () => {
    for (const bogus of ['no', 0, null, {}]) {
      const r = validateDigestPreferenceStorage(
        as({ containsConfidentialClientData: bogus, isEncrypted: false }),
      );
      assert.equal(r.allowed, false, `contains=${String(bogus)}`);
    }
    // Absent flag + no notes keeps the existing ui_preference behaviour.
    assert.equal(validateDigestPreferenceStorage({}).allowed, true);
    assert.equal(
      validateDigestPreferenceStorage({ containsConfidentialClientData: false }).allowed,
      true,
    );
  });

  it('non-string or oversized clientNotes still count as client notes', () => {
    for (const notes of [42, { text: 'secret' }, ['secret'], 'x'.repeat(20_001)]) {
      const r = validateDigestPreferenceStorage(as({ clientNotes: notes }));
      assert.equal(r.allowed, false, `notes=${typeof notes}`);
    }
    assert.equal(validateDigestPreferenceStorage({ clientNotes: '   ' }).allowed, true);
  });

  it('null / throwing-getter / flipping-getter inputs are refused, snapshot once', () => {
    assert.equal(validateDigestPreferenceStorage(as(null)).allowed, false);
    assert.equal(validateDigestPreferenceStorage(as('x')).allowed, false);
    const throwing = {};
    Object.defineProperty(throwing, 'isEncrypted', {
      get() {
        throw new Error('boom');
      },
    });
    assert.equal(validateDigestPreferenceStorage(as(throwing)).allowed, false);

    let reads = 0;
    const flipping = {
      containsConfidentialClientData: true,
      get isEncrypted() {
        reads += 1;
        return reads === 1 ? true : false;
      },
    };
    // Single snapshot: the first (only) read decides; no second read to flip.
    validateDigestPreferenceStorage(as(flipping));
    assert.equal(reads, 1);
  });
});

describe('infra-legaldata2: digest builder fails closed on malformed preferences', () => {
  it('all-bogus courts/topics do not widen to everything', () => {
    const r = buildPersonalisedLegalDigest(as({ courts: ['bogus-court'] }));
    assert.equal(r.ok, false);
    assert.equal(r.digest, undefined);
    const r2 = buildPersonalisedLegalDigest(as({ topics: ['bogus-topic'] }));
    assert.equal(r2.ok, false);
    assert.equal(r2.digest, undefined);
  });

  it('non-array courts/topics and null preferences are refused, not thrown/widened', () => {
    assert.equal(buildPersonalisedLegalDigest(as({ courts: 'phhc' })).ok, false);
    assert.equal(buildPersonalisedLegalDigest(as({ topics: 'bail' })).ok, false);
    assert.equal(buildPersonalisedLegalDigest(as(null)).ok, false);
    assert.equal(buildPersonalisedLegalDigest(as('weekly')).ok, false);
    assert.equal(buildPersonalisedLegalDigest(as({ courts: [42, null] })).ok, false);
  });

  it('duplicate courts/topics are de-duplicated; bogus language/cadence normalised', () => {
    const r = buildPersonalisedLegalDigest(
      as({
        courts: ['phhc', 'phhc', 'bogus'],
        topics: ['bail', 'bail'],
        cadence: 'hourly',
        language: 'xx-verified-official',
      }),
    );
    assert.equal(r.ok, true);
    assert.deepEqual(r.digest?.selectedCourts, ['phhc']);
    assert.deepEqual(r.digest?.selectedTopics, ['bail']);
    assert.equal(r.digest?.cadence, 'weekly');
    assert.equal(r.digest?.language, 'bilingual');
  });

  it('unbounded preference arrays are refused', () => {
    const huge = Array.from({ length: 5_000 }, () => 'phhc');
    assert.equal(buildPersonalisedLegalDigest(as({ courts: huge })).ok, false);
  });

  it('flipping getters are read once', () => {
    let reads = 0;
    const prefs = {
      get courts() {
        reads += 1;
        return reads === 1 ? ['phhc'] : ['bogus'];
      },
    };
    const r = buildPersonalisedLegalDigest(as(prefs));
    assert.equal(reads, 1);
    assert.equal(r.ok, true);
    assert.deepEqual(r.digest?.selectedCourts, ['phhc']);
  });

  it('mutating a returned digest does not pollute shared source data', () => {
    const r = buildPersonalisedLegalDigest({ cadence: 'weekly' });
    assert.equal(r.ok, true);
    const item = r.digest!.items[0];
    const headline = item.headline.en;
    attempt(() => {
      as<{ headline: { en: string } }>(item).headline.en = 'tampered';
    });
    const again = buildPersonalisedLegalDigest({ cadence: 'weekly' });
    assert.equal(again.digest!.items[0].headline.en, headline);
    assert.equal(again.digest!.exportReadiness.filingReady, false);
    assert.equal(again.digest!.syntheticDemoRecord, true);
  });
});

describe('infra-legaldata2: lexicon search and text formatting fail closed', () => {
  it('bogus category returns nothing instead of every category', () => {
    assert.deepEqual(searchBilingualLegalLexicon('', as('bogus-category')), []);
    assert.ok(searchBilingualLegalLexicon('', 'all').length >= 1);
    assert.ok(searchBilingualLegalLexicon('').length >= 1);
  });

  it('non-string / oversized queries return nothing, never throw', () => {
    assert.deepEqual(searchBilingualLegalLexicon(as(null)), []);
    assert.deepEqual(searchBilingualLegalLexicon(as(42)), []);
    assert.deepEqual(searchBilingualLegalLexicon('x'.repeat(5_000)), []);
  });

  it('mutating search results does not pollute the lexicon or mappings', () => {
    const [hit] = searchBilingualLegalLexicon('');
    const term = hit.term.en;
    attempt(() => {
      as<{ term: { en: string } }>(hit).term.en = 'tampered';
    });
    attempt(() => {
      as<string[]>(hit.linkedStatutoryMappingIds).push('bogus');
    });
    if (hit.linkedStatutoryMappings[0]) {
      const label = hit.linkedStatutoryMappings[0].id;
      attempt(() => {
        as<{ id: string }>(hit.linkedStatutoryMappings[0]).id = 'tampered';
      });
      const [again] = searchBilingualLegalLexicon('');
      assert.equal(again.linkedStatutoryMappings[0]?.id, label);
    }
    const [again] = searchBilingualLegalLexicon('');
    assert.equal(again.term.en, term);
    assert.ok(!again.linkedStatutoryMappingIds.includes('bogus'));
  });

  it('formatDigestBilingualText snapshots once and never prints undefined', () => {
    assert.equal(formatDigestBilingualText(as(null), 'en'), '');
    assert.equal(formatDigestBilingualText(as({ en: 42, pa: null }), 'bilingual'), ' · ');
    assert.equal(
      formatDigestBilingualText({ en: 'E', pa: 'P', hi: 'H' }, as('bogus')),
      'E',
    );
    let reads = 0;
    const flipping = {
      get en() {
        reads += 1;
        return reads === 1 ? 'first' : 'second';
      },
      pa: 'P',
      hi: 'H',
    };
    assert.equal(formatDigestBilingualText(as(flipping), 'bilingual'), 'first · P');
    assert.equal(reads, 1);
    const throwing = {
      get en(): string {
        throw new Error('boom');
      },
      pa: 'P',
      hi: 'H',
    };
    assert.equal(formatDigestBilingualText(as(throwing), 'en'), '');
  });
});

describe('infra-legaldata2: readPages fails closed on malformed pages', () => {
  const doc = (id: unknown) => ({ id });
  const page = (docs: unknown[], size = docs.length) => ({ docs, size });

  it('rejects a missing base query before touching Firestore', async () => {
    const { readPages } = await import('../../lib/read-pages');
    pageQueue = [page([])];
    await assert.rejects(readPages(as(null), 10), /Invalid read budget/);
    await assert.rejects(readPages(as(undefined), 10), /Invalid read budget/);
  });

  it('returns docs for well-formed pages and stops on a short page', async () => {
    const { readPages } = await import('../../lib/read-pages');
    pageQueue = [page([doc('a'), doc('b')]), page([doc('c')])];
    const docs = await readPages(as({}), 2);
    assert.deepEqual(
      docs.map((d) => d.id),
      ['a', 'b', 'c'],
    );
  });

  it('rejects size/docs mismatch, oversized pages and non-array docs', async () => {
    const { readPages } = await import('../../lib/read-pages');
    pageQueue = [page([doc('a')], 0)]; // size claims empty, docs present
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
    pageQueue = [page([doc('a'), doc('b'), doc('c')])]; // exceeds page size 2
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
    pageQueue = [{ docs: 'nope', size: 1 }];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
    pageQueue = [null];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
  });

  it('rejects blank, duplicate and non-string document ids', async () => {
    const { readPages } = await import('../../lib/read-pages');
    pageQueue = [page([doc('a'), doc('a')]), page([])];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete|duplicate/i);
    pageQueue = [page([doc('  ')])];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
    pageQueue = [page([doc(42)])];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete/i);
    // Duplicate across pages: cursor failed to advance.
    pageQueue = [page([doc('a'), doc('b')]), page([doc('b')])];
    await assert.rejects(readPages(as({}), 2), /malformed|incomplete|duplicate/i);
  });
});

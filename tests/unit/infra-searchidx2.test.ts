import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  codePointLength,
  codePointOffsetToUtf16Index,
  findTermHighlightUtf16,
  hasLoneSurrogate,
  isValidHighlightRange,
  sliceByCodePointOffsets,
  verifyChunkAgainstCanonical,
} from '../../lib/chunk-offsets';
import * as globalIndex from '../../lib/global-search-index';
import {
  COURT_FACET_LABELS,
  INDEXED_JUDGMENT_RECORDS,
  JUDGMENT_SEARCH_DISCLAIMER,
  formatJudgmentLocalizedText,
  getLinkedJudgmentStatutoryMappings,
  getLocalizedJudgmentSearchStrings,
  searchJudgments,
  validateJudgmentVerificationSubmission,
  type IndexedJudgmentRecord,
} from '../../lib/judgment-search';
import {
  DEFAULT_JUDGMENT_FILTER,
  countAdvancedFilters,
  filterAndSortJudgments,
  formatDateToIso,
  getActiveFilterDescriptors,
  isStrictIsoDate,
  normalizeJudgmentDecisionDate,
  parseJudgmentFilterFromSearchParams,
  resolveDatePresetRange,
  serializeJudgmentFilterToSearchParams,
  tokenizeSearchTerms,
  validateDateRangeFilter,
  type JudgmentSearchFilter,
} from '../../lib/judgments-search';
import {
  DOMAIN_LABELS,
  PRACTICE_HUB_DISCLAIMER,
  PRACTICE_HUB_DOMAINS,
  compileTopicHubStudyPack,
  formatHubLocalizedText,
  getCriminalPracticeTopicHub,
  listCriminalPracticeTopicHubs,
  searchCrossAcademy,
} from '../../lib/practice-hub-search';
import type { JudgmentRecord } from '../../lib/sample-judgments';

const asAny = (v: unknown) => v as never;

function flipping<T>(first: T, second: T): () => T {
  let n = 0;
  return () => (n++ === 0 ? first : second);
}

describe('chunk-offsets fail-closed', () => {
  it('non-string text never throws and never validates', () => {
    assert.equal(codePointLength(asAny(null)), 0);
    assert.equal(codePointLength(asAny(42)), 0);
    assert.equal(hasLoneSurrogate(asAny(null)), true);
    assert.equal(codePointOffsetToUtf16Index(asAny(null), 0), null);
    assert.equal(sliceByCodePointOffsets(asAny(undefined), 0, 1), null);
    assert.equal(verifyChunkAgainstCanonical(asAny(null), asAny(null)).ok, false);
    assert.equal(verifyChunkAgainstCanonical('abc', asAny(null)).ok, false);
    assert.equal(verifyChunkAgainstCanonical('abc', asAny([])).ok, false);
    assert.equal(
      verifyChunkAgainstCanonical(asAny(123), { text: 'a', char_start: 0, char_end: 1 }).ok,
      false
    );
  });

  it('chunk fields are snapshot-once, own-only', () => {
    const chunk: Record<string, unknown> = {};
    Object.defineProperty(chunk, 'text', { enumerable: true, get: flipping('ab', 'zz') });
    Object.defineProperty(chunk, 'char_start', { enumerable: true, get: flipping(0, 1) });
    Object.defineProperty(chunk, 'char_end', { enumerable: true, get: flipping(2, 3) });
    assert.equal(verifyChunkAgainstCanonical('abcd', asAny(chunk)).ok, true);
    const proto = Object.create({ text: 'ab', char_start: 0, char_end: 2 });
    assert.equal(verifyChunkAgainstCanonical('abcd', proto).ok, false);
    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'text', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    throwing.char_start = 0;
    throwing.char_end = 1;
    assert.equal(verifyChunkAgainstCanonical('abcd', asAny(throwing)).ok, false);
  });

  it('highlight search rejects malformed passage/terms and bounds work', () => {
    assert.equal(findTermHighlightUtf16(asAny(null), ['bail']), null);
    assert.equal(findTermHighlightUtf16('bail order', asAny('bail')), null);
    assert.equal(findTermHighlightUtf16('bail order', asAny([42, null])), null);
    assert.deepEqual(findTermHighlightUtf16('bail order', [asAny(42), 'bail']), {
      start: 0,
      end: 4,
    });
    assert.equal(findTermHighlightUtf16('bail', Array(1000).fill('bail')), null);
    assert.equal(findTermHighlightUtf16('x'.repeat(200001), ['x']), null);
  });

  it('highlight range guard rejects arrays, prototype and flipping values', () => {
    assert.equal(isValidHighlightRange(asAny(null), { start: 0, end: 1 }), false);
    assert.equal(isValidHighlightRange('abc', asAny([0, 1])), false);
    assert.equal(isValidHighlightRange('abc', Object.create({ start: 0, end: 1 })), false);
    const range: Record<string, unknown> = {};
    Object.defineProperty(range, 'start', { enumerable: true, get: flipping(0, 2) });
    Object.defineProperty(range, 'end', { enumerable: true, get: flipping(1, 99) });
    assert.equal(isValidHighlightRange('abc', range), true);
  });
});

describe('global-search-index immutability', () => {
  it('every exported index array and record is deep-frozen', () => {
    for (const [name, value] of Object.entries(globalIndex)) {
      assert.ok(Array.isArray(value), name);
      assert.ok(Object.isFrozen(value), name);
      for (const rec of value as unknown[]) {
        assert.ok(Object.isFrozen(rec), `${name} record`);
      }
    }
    const sample = globalIndex.SAMPLE_JUDGMENTS[0] as unknown as Record<string, unknown>;
    assert.equal(sample.isSample, true);
    assert.throws(() => {
      sample.isSample = false;
    });
    assert.throws(() => {
      (globalIndex.SAMPLE_JUDGMENTS as unknown[]).push({});
    });
  });
});

function indexedFixture(overrides: Record<string, unknown> = {}): IndexedJudgmentRecord {
  return { ...INDEXED_JUDGMENT_RECORDS[0], id: 'fixture-1', ...overrides } as IndexedJudgmentRecord;
}

describe('judgment-search fail-closed', () => {
  it('exported constants and records are deep-frozen', () => {
    assert.ok(Object.isFrozen(INDEXED_JUDGMENT_RECORDS));
    assert.ok(Object.isFrozen(INDEXED_JUDGMENT_RECORDS[0]));
    assert.ok(Object.isFrozen(INDEXED_JUDGMENT_RECORDS[0].headnote));
    assert.ok(Object.isFrozen(JUDGMENT_SEARCH_DISCLAIMER));
    assert.ok(Object.isFrozen(COURT_FACET_LABELS));
    assert.ok(Object.isFrozen(COURT_FACET_LABELS.phhc));
    assert.ok(Object.isFrozen(getLocalizedJudgmentSearchStrings('en')));
  });

  it('malformed options fail closed instead of throwing or widening', () => {
    for (const bad of [null, [], 'x', 42]) {
      const r = searchJudgments(asAny(bad));
      assert.equal(r.ok, false);
      assert.equal(r.results.length, 0);
    }
    assert.equal(searchJudgments(asAny({ q: 42 })).ok, false);
    assert.equal(searchJudgments(asAny({ court: 'bogus_court' })).ok, false);
    assert.equal(searchJudgments(asAny({ bench: 'bogus_bench' })).ok, false);
    assert.equal(searchJudgments(asAny({ statute: ['bnss'] })).ok, false);
    for (const yearFrom of [NaN, Infinity, 2020.5, -5, 0, '2020']) {
      assert.equal(searchJudgments(asAny({ yearFrom })).ok, false, String(yearFrom));
    }
    assert.equal(searchJudgments({ q: 'x'.repeat(501) }).ok, false);
    assert.equal(searchJudgments({ q: Array(40).fill('bail').join(' ') }).ok, false);
  });

  it('options are snapshot-once, own-only; throwing getter fails closed', () => {
    const opts: Record<string, unknown> = {};
    Object.defineProperty(opts, 'court', { enumerable: true, get: flipping('all', 'phhc') });
    Object.defineProperty(opts, 'q', { enumerable: true, get: flipping('', 'zzzznope') });
    const r = searchJudgments(asAny(opts));
    assert.equal(r.ok, true);
    assert.equal(r.totalCount, INDEXED_JUDGMENT_RECORDS.length);
    const proto = Object.create({ court: 'phhc' });
    assert.equal(searchJudgments(proto).totalCount, INDEXED_JUDGMENT_RECORDS.length);
    const throwing: Record<string, unknown> = {};
    Object.defineProperty(throwing, 'q', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    assert.equal(searchJudgments(asAny(throwing)).ok, false);
  });

  it('malformed, duplicate and blank-id corpus records are excluded everywhere', () => {
    const good = indexedFixture();
    const corpus = asAny([
      good,
      null,
      [],
      { ...good },
      indexedFixture({ id: '  ' }),
      indexedFixture({ id: 'bad-year', decisionYear: NaN }),
      indexedFixture({ id: 'bad-court', courtKey: 'moon_court' }),
      indexedFixture({ id: 'bad-statutes', statutes: 'BNSS' }),
      indexedFixture({ id: 'bad-headnote', headnote: { en: 'x' } }),
      indexedFixture({ id: 'bad-flag', syntheticDemoRecord: 'false' }),
    ]);
    const r = searchJudgments({}, corpus);
    assert.equal(r.ok, true);
    assert.deepEqual(
      r.results.map((x) => x.id),
      ['fixture-1']
    );
    assert.equal(r.facets.courts[good.courtKey], 1);
    assert.equal(searchJudgments({}, asAny('not-array')).ok, false);
  });

  it('bogus verified / positively-verified corpus claims are never trusted (Level A is 0)', () => {
    const claimed = indexedFixture({
      editorialStage: 'verified',
      precedentTreatment: 'positively_verified_with_evidence',
    });
    const r = searchJudgments({}, [claimed]);
    assert.equal(r.results.length, 1);
    assert.notEqual(r.results[0].editorialStage, 'verified');
    assert.notEqual(r.results[0].precedentTreatment, 'positively_verified_with_evidence');
    assert.equal(r.facets.treatments.positively_verified_with_evidence, 0);
    assert.equal(searchJudgments({ editorialStage: 'verified' }, [claimed]).results.length, 0);
    assert.equal(
      searchJudgments({ treatment: 'positively_verified_with_evidence' }, [claimed]).results
        .length,
      0
    );
  });

  it('linked mappings and localized text reject malformed input', () => {
    assert.deepEqual(getLinkedJudgmentStatutoryMappings(asAny(null)), []);
    assert.deepEqual(
      getLinkedJudgmentStatutoryMappings(asAny({ linkedStatutoryMappingIds: 'x' })),
      []
    );
    assert.equal(formatJudgmentLocalizedText(asAny(null), 'en'), '');
    assert.equal(formatJudgmentLocalizedText({ en: 'A', pa: 'B', hi: 'C' }, asAny('xx')), '');
    assert.equal(formatJudgmentLocalizedText({ en: 'A', pa: 'B', hi: 'C' }, 'bilingual'), 'A — B');
    assert.equal(getLocalizedJudgmentSearchStrings(asAny('xx')).pageTitle, getLocalizedJudgmentSearchStrings('en').pageTitle);
  });

  it('verification submission: malformed input and truthy non-boolean owner flag fail closed', () => {
    for (const bad of [null, [], 'x']) {
      const r = validateJudgmentVerificationSubmission(asAny(bad));
      assert.equal(r.ok, false);
      assert.equal(r.isPositivelyVerified, false);
    }
    const base = {
      recordId: 'fixture-1',
      fromStage: 'legal_review',
      toStage: 'verified',
      precedentTreatment: 'unverified',
      precedentRelationships: [],
    };
    assert.equal(
      validateJudgmentVerificationSubmission(asAny({ ...base, actorIsSoleOwner: 'yes' })).ok,
      false
    );
    assert.equal(
      validateJudgmentVerificationSubmission(asAny({ ...base, recordId: 42, actorIsSoleOwner: true })).ok,
      false
    );
    assert.equal(
      validateJudgmentVerificationSubmission(
        asAny({ ...base, actorIsSoleOwner: true, precedentRelationships: 'none' })
      ).ok,
      false
    );
  });
});

function recordFixture(overrides: Record<string, unknown> = {}): JudgmentRecord {
  return {
    id: 'rec-1',
    slug: 'rec-1',
    caseTitle: 'Bail Order',
    citation: '2024 SCC 1',
    courtName: 'Punjab and Haryana High Court',
    bench: 'Single Bench',
    decisionDate: '2024-08-01',
    statutes: ['Section 483 BNSS'],
    headnote: 'bail headnote',
    headnotePa: 'ਜ਼ਮਾਨਤ',
    headnoteHi: 'जमानत',
    fullSummary: 'summary',
    officialSourceUrl: 'https://example.invalid/',
    status: 'published',
    isSample: false,
    ...overrides,
  } as JudgmentRecord;
}

function filterFixture(overrides: Record<string, unknown> = {}): JudgmentSearchFilter {
  return { ...DEFAULT_JUDGMENT_FILTER, ...overrides } as JudgmentSearchFilter;
}

describe('judgments-search fail-closed', () => {
  it('default filter is frozen', () => {
    assert.ok(Object.isFrozen(DEFAULT_JUDGMENT_FILTER));
  });

  it('date/token helpers reject non-strings and invalid dates', () => {
    assert.equal(isStrictIsoDate(asAny(null)), false);
    assert.equal(normalizeJudgmentDecisionDate(asAny(20240801)), null);
    assert.deepEqual(tokenizeSearchTerms(asAny(null)), []);
    assert.ok(validateDateRangeFilter(asAny(null), ''));
    assert.equal(formatDateToIso(new Date(NaN)), '');
    assert.equal(formatDateToIso(asAny('2024-08-01')), '');
    assert.deepEqual(resolveDatePresetRange('all'), { dateFrom: '', dateTo: '' });
    const bogus = resolveDatePresetRange(asAny('bogus-preset'));
    assert.ok(validateDateRangeFilter(bogus.dateFrom, bogus.dateTo));
    const invalidRef = resolveDatePresetRange('last-30-days', new Date(NaN));
    assert.ok(validateDateRangeFilter(invalidRef.dateFrom, invalidRef.dateTo));
    assert.ok(tokenizeSearchTerms(Array(200).fill('bail').join(' ')).length <= 64);
  });

  it('malformed filter or judgments fail closed; bogus enums do not widen', () => {
    assert.equal(filterAndSortJudgments([recordFixture()], asAny(null)).items.length, 0);
    assert.ok(filterAndSortJudgments([recordFixture()], asAny(null)).dateRangeError);
    assert.equal(filterAndSortJudgments(asAny('x'), filterFixture()).items.length, 0);
    for (const bad of [
      { verificationFilter: 'verifiedd' },
      { courtTab: 'moon' },
      { docClassFilter: 'scroll' },
      { sortBy: 'random' },
      { hasPdfOnly: 'yes' },
      { query: 42 },
      { query: 'x'.repeat(501) },
    ]) {
      const r = filterAndSortJudgments([recordFixture()], filterFixture(bad));
      assert.equal(r.items.length, 0, JSON.stringify(bad));
      assert.ok(r.dateRangeError, JSON.stringify(bad));
    }
  });

  it('filter is snapshot-once; malformed/duplicate records excluded', () => {
    const filter: Record<string, unknown> = { ...DEFAULT_JUDGMENT_FILTER };
    Object.defineProperty(filter, 'verificationFilter', {
      enumerable: true,
      get: flipping('all', 'verified'),
    });
    const sample = recordFixture({ id: 'sample-1', isSample: true });
    const r = filterAndSortJudgments([sample], asAny(filter));
    assert.equal(r.items.length, 1);
    const dup = filterAndSortJudgments(
      asAny([recordFixture(), recordFixture(), null, [], recordFixture({ id: ' ' }),
        recordFixture({ id: 'bad', statutes: 'BNSS' }),
        recordFixture({ id: 'bad2', isSample: 'false' })]),
      filterFixture()
    );
    assert.deepEqual(
      dup.items.map((i) => i.judgment.id),
      ['rec-1']
    );
  });

  it('verified filter trusts only published non-sample records', () => {
    const rows = [
      recordFixture({ id: 'published' }),
      recordFixture({ id: 'archived', status: 'archived' }),
      recordFixture({ id: 'draft', status: 'draft' }),
      recordFixture({ id: 'bogus-status', status: 'verified' }),
      recordFixture({ id: 'sample', isSample: true }),
    ];
    const r = filterAndSortJudgments(rows, filterFixture({ verificationFilter: 'verified' }));
    assert.deepEqual(
      r.items.map((i) => i.judgment.id),
      ['published']
    );
    const all = filterAndSortJudgments(rows, filterFixture());
    const archived = all.items.find((i) => i.judgment.id === 'archived');
    assert.equal(archived?.relevanceScore, 0);
  });

  it('descriptors/count/serialize/parse reject malformed input and bound values', () => {
    assert.deepEqual(getActiveFilterDescriptors(asAny(null)), []);
    assert.equal(countAdvancedFilters(asAny(null)), 0);
    assert.equal(serializeJudgmentFilterToSearchParams(asAny(null)).toString(), '');
    const bogus = serializeJudgmentFilterToSearchParams(
      filterFixture({ verificationFilter: 'verifiedd', sortBy: 'random', hasPdfOnly: 'yes' })
    );
    assert.equal(bogus.get('verification'), null);
    assert.equal(bogus.get('sort'), null);
    assert.equal(bogus.get('pdf'), null);
    assert.deepEqual(parseJudgmentFilterFromSearchParams(asAny(null)), {});
    const long = parseJudgmentFilterFromSearchParams(
      new URLSearchParams({ q: 'x'.repeat(600), verification: 'verified' })
    );
    assert.equal(long.query, undefined);
    assert.equal(long.verificationFilter, 'verified');
    let calls = 0;
    const flippingParams = {
      get(key: string) {
        calls += 1;
        if (key === 'q') return calls % 2 === 1 ? 'bail' : 'zzzz';
        return null;
      },
    };
    assert.equal(
      parseJudgmentFilterFromSearchParams(asAny(flippingParams)).query,
      'bail'
    );
  });
});

describe('practice-hub-search fail-closed', () => {
  it('exported labels, disclaimer, domains and hub data are frozen', () => {
    assert.ok(Object.isFrozen(DOMAIN_LABELS));
    assert.ok(Object.isFrozen(DOMAIN_LABELS.judgment));
    assert.ok(Object.isFrozen(PRACTICE_HUB_DISCLAIMER));
    assert.ok(Object.isFrozen(PRACTICE_HUB_DOMAINS));
    const hubs = listCriminalPracticeTopicHubs();
    assert.ok(Object.isFrozen(hubs[0].keyStatutes));
    const detail = getCriminalPracticeTopicHub(hubs[0].slug);
    assert.ok(detail && Object.isFrozen(detail.allItems[0]));
    assert.equal(getCriminalPracticeTopicHub(asAny(null)), null);
  });

  it('no hub item claims verified / positively-verified / no-negative status', () => {
    const all = searchCrossAcademy({});
    assert.ok(all.items.length > 0);
    for (const item of all.items) {
      assert.notEqual(item.verificationStatus, 'positively_verified_with_evidence');
      assert.notEqual(item.verificationStatus, 'no_negative_treatment_found');
      assert.notEqual(item.editorialStage, 'verified');
      assert.ok(!/^VERIFIED\b/.test(item.statusBadge), item.statusBadge);
    }
  });

  it('malformed options and bogus domain/hub do not widen to all', () => {
    for (const bad of [null, [], 'x', { query: 42 }, { domain: 'moon' }, { hub: 'moon' },
      { language: 'xx' }, { query: 'x'.repeat(501) }]) {
      const r = searchCrossAcademy(asAny(bad));
      assert.equal(r.items.length, 0, JSON.stringify(bad));
      assert.equal(r.totalMatched, 0);
    }
    const opts: Record<string, unknown> = {};
    Object.defineProperty(opts, 'domain', { enumerable: true, get: flipping('all', 'judgment') });
    assert.equal(searchCrossAcademy(asAny(opts)).activeDomain, 'all');
  });

  it('localized text rejects malformed input', () => {
    assert.equal(formatHubLocalizedText(asAny(null)), '');
    assert.equal(formatHubLocalizedText({ en: 'A', pa: 'B', hi: 'C' }, asAny('xx')), '');
    assert.equal(formatHubLocalizedText({ en: 'A', pa: 'B', hi: 'C' }, 'en-pa'), 'A · B');
  });

  it('study pack: truthy non-boolean flags and bogus claims fail closed', () => {
    const slug = listCriminalPracticeTopicHubs()[0].slug;
    assert.equal(compileTopicHubStudyPack({ hubSlug: slug }).ok, true);
    for (const bad of [
      null,
      [],
      { hubSlug: slug, paidAiEnabled: 'yes' },
      { hubSlug: slug, paymentProcessingEnabled: 1 },
      { hubSlug: slug, filingReady: 'true' },
      { hubSlug: slug, assertGoodLaw: 'yes' },
      { hubSlug: slug, isEncrypted: 'yes', containsConfidentialClientData: true, recordType: 'client_note' },
      { hubSlug: slug, recordType: 'moon' },
      { hubSlug: slug, language: 'xx' },
      { hubSlug: slug, treatmentStatus: 'positively_verified_with_evidence' },
      { hubSlug: 42 },
      { hubSlug: '  ' },
    ]) {
      assert.equal(compileTopicHubStudyPack(asAny(bad)).ok, false, JSON.stringify(bad));
    }
  });
});

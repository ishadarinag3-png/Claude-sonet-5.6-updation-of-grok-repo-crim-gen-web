import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROMAN_PALETTE,
  ROMAN_PALETTE_SPEC,
  SEMANTIC_DESIGN_TOKENS,
  TYPOGRAPHY_ROLES,
} from '../../lib/design/tokens';
import { MEDIA_ASSET_REGISTRY, getMediaAssetById } from '../../lib/design/media-registry';
import {
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  TRANSLATION_NAMESPACES,
  isSupportedLocale,
  verifyUtf8ScriptIntegrity,
} from '../../lib/i18n/config';
import { getUiStrings } from '../../lib/i18n/ui-strings';
import { navigateAcademyBack } from '../../lib/navigation/back';
import {
  COMMERCIAL_TIERS_PROPOSED,
  DAILY_JUDGMENT_PORTALS,
  EVIDENCE_SPOTLIGHT_TOPICS,
  PRACTICAL_QUESTIONS,
  PRACTICE_DIRECTORIES,
  PRACTICE_TOOLS,
  getExploreTopicBySlug,
} from '../../lib/navigation/catalogue';
import {
  ACADEMIC_STUDY_PHASES,
  countAcademicPhaseWords,
  getAcademicStudyPhase,
  getAcademicStudyPhases,
  getAcademicStudyPhasesForLesson,
} from '../../lib/academic-phases/registry';
import { resolveHindiAcademicSection } from '../../lib/academic-phases/section-language';
import {
  DRAFT_SOURCES,
  LESSONS,
  makeIndependentStudyPhase,
} from '../../lib/academic-phases/independent-draft';
import {
  OPS34_STUDY_PHASE,
  OPERATIONAL_STUDY_PHASES,
} from '../../lib/academic-phases/operational-supplements';

const asAny = (v: unknown) => v as never;

function assertDeepFrozen(value: unknown, path = 'root'): void {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value), `${path} must be frozen`);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    assertDeepFrozen(v, `${path}.${k}`);
  }
}

describe('infra-designi18n2: shared constants are immutable', () => {
  test('design tokens, media registry, locale registry deep-frozen; values unchanged', () => {
    assertDeepFrozen(ROMAN_PALETTE);
    assertDeepFrozen(ROMAN_PALETTE_SPEC);
    assertDeepFrozen(SEMANTIC_DESIGN_TOKENS);
    assertDeepFrozen(TYPOGRAPHY_ROLES);
    assertDeepFrozen(MEDIA_ASSET_REGISTRY);
    assertDeepFrozen(SUPPORTED_LOCALES);
    assertDeepFrozen(LOCALE_REGISTRY);
    assertDeepFrozen(TRANSLATION_NAMESPACES);
    assert.equal(ROMAN_PALETTE.imperialBurgundy, '#782C3C');
    assert.deepEqual([...SUPPORTED_LOCALES], ['en', 'pa', 'hi']);
    assert.equal(LOCALE_REGISTRY.pa.script, 'Gurmukhi');
    assert.equal(new Set(ROMAN_PALETTE_SPEC.map((s) => s.id)).size, ROMAN_PALETTE_SPEC.length);
    assert.equal(new Set(TYPOGRAPHY_ROLES.map((s) => s.id)).size, TYPOGRAPHY_ROLES.length);
    assert.equal(new Set(MEDIA_ASSET_REGISTRY.map((s) => s.assetId)).size, MEDIA_ASSET_REGISTRY.length);
    for (const a of MEDIA_ASSET_REGISTRY) {
      assert.ok(a.assetId.trim().length > 0);
      assert.ok(a.publicPath.startsWith('/') && !a.publicPath.startsWith('//'));
      assert.ok(!a.publicPath.includes('..') && !a.publicPath.includes('\\'));
    }
  });

  test('ui strings for every mode deep-frozen, bogus modes fall back to English only', () => {
    for (const mode of ['en', 'pa', 'hi', 'bilingual'] as const) assertDeepFrozen(getUiStrings(mode));
    assert.equal(getUiStrings(asAny('fr')), getUiStrings('en'));
    assert.equal(getUiStrings(asAny({ toString: () => 'pa' })), getUiStrings('en'));
    assert.equal(getUiStrings(asAny(null)), getUiStrings('en'));
    assert.notEqual(getUiStrings('pa'), getUiStrings('en'));
    assert.notEqual(getUiStrings('hi'), getUiStrings('en'));
  });

  test('catalogue, draft sources/lessons, operational phases deep-frozen', () => {
    for (const list of [
      PRACTICAL_QUESTIONS, PRACTICE_DIRECTORIES, EVIDENCE_SPOTLIGHT_TOPICS,
      PRACTICE_TOOLS, COMMERCIAL_TIERS_PROPOSED, DAILY_JUDGMENT_PORTALS,
      OPERATIONAL_STUDY_PHASES,
    ]) assertDeepFrozen(list);
    assertDeepFrozen(DRAFT_SOURCES);
    assertDeepFrozen(LESSONS);
    assertDeepFrozen(OPS34_STUDY_PHASE);
    const slugs = [...PRACTICE_DIRECTORIES, ...EVIDENCE_SPOTLIGHT_TOPICS, ...PRACTICE_TOOLS].map((e) => e.slug);
    assert.equal(new Set(slugs).size, slugs.length, 'lookup slugs unique across namespaces');
    for (const e of [...PRACTICAL_QUESTIONS, ...PRACTICE_DIRECTORIES, ...EVIDENCE_SPOTLIGHT_TOPICS, ...PRACTICE_TOOLS]) {
      assert.ok(e.href.startsWith('/') && !e.href.startsWith('//') && !e.href.includes('\\'), e.href);
    }
    for (const p of DAILY_JUDGMENT_PORTALS) {
      assert.ok(p.portalUrl.startsWith('https://'));
      if (p.directSearchUrl) assert.ok(p.directSearchUrl.startsWith('https://'));
    }
  });

  test('academic registry array frozen, phase ids unique and well-formed', () => {
    assert.ok(Object.isFrozen(ACADEMIC_STUDY_PHASES));
    assert.ok(Object.isFrozen(getAcademicStudyPhases()));
    const ids = ACADEMIC_STUDY_PHASES.map((p) => p.academicPhase);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^(AC|OPS)\d{2}$/);
  });
});

describe('infra-designi18n2: lookups fail closed on malformed input', () => {
  test('media / explore / phase lookups: exact match only, bounded, non-string safe', () => {
    assert.equal(getMediaAssetById('CLPA-ART-001')?.assetId, 'CLPA-ART-001');
    for (const bad of ['', ' ', 'clpa-art-001', 'CLPA-ART-001 ', '../CLPA-ART-001', 'x'.repeat(500)]) {
      assert.equal(getMediaAssetById(bad), undefined, JSON.stringify(bad.slice(0, 30)));
    }
    assert.equal(getMediaAssetById(asAny(null)), undefined);
    assert.equal(getMediaAssetById(asAny({ toString: () => 'CLPA-ART-001' })), undefined);

    const dir = PRACTICE_DIRECTORIES[0];
    assert.equal(getExploreTopicBySlug(dir.slug)?.slug, dir.slug);
    for (const bad of ['', ' ', dir.slug.toUpperCase(), `../${dir.slug}`, `${dir.slug}/../x`, '//evil.example', 'x'.repeat(500)]) {
      assert.equal(getExploreTopicBySlug(bad), null, JSON.stringify(bad.slice(0, 30)));
    }
    assert.equal(getExploreTopicBySlug(asAny(undefined)), null);
    const lookup = getExploreTopicBySlug(dir.slug);
    assert.ok(lookup && Object.isFrozen(lookup));
    assert.ok(lookup.relatedHref?.startsWith('/') && !lookup.relatedHref.startsWith('//'));

    assert.equal(getAcademicStudyPhase('AC02')?.academicPhase, 'AC02');
    for (const bad of ['', 'ac02', 'AC2', 'AC02 ', '../AC02', 'x'.repeat(500)]) {
      assert.equal(getAcademicStudyPhase(bad), undefined);
    }
    assert.equal(getAcademicStudyPhase(asAny(2)), undefined);
    const link = ACADEMIC_STUDY_PHASES[0].lessonLinks[0];
    assert.ok(getAcademicStudyPhasesForLesson(link.courseSlug, link.lessonSlug).length >= 1);
    assert.deepEqual(getAcademicStudyPhasesForLesson('', ''), []);
    assert.deepEqual(getAcademicStudyPhasesForLesson(asAny(null), link.lessonSlug), []);
    assert.deepEqual(getAcademicStudyPhasesForLesson('x'.repeat(500), link.lessonSlug), []);
  });

  test('locale guard and script integrity: bogus declarations rejected', () => {
    assert.equal(isSupportedLocale('pa'), true);
    for (const bad of ['PA', ' pa', 'pa-IN', 'bilingual', '__proto__', 'x'.repeat(500)]) {
      assert.equal(isSupportedLocale(bad), false);
    }
    assert.equal(isSupportedLocale(asAny(null)), false);
    assert.equal(verifyUtf8ScriptIntegrity(LOCALE_REGISTRY.pa.sampleVerificationPhrase, 'Gurmukhi'), true);
    assert.equal(verifyUtf8ScriptIntegrity(LOCALE_REGISTRY.hi.sampleVerificationPhrase, 'Devanagari'), true);
    assert.equal(verifyUtf8ScriptIntegrity('English only', 'Gurmukhi'), false);
    assert.equal(verifyUtf8ScriptIntegrity('English only', asAny('Latin')), false, 'bogus script must not pass');
    assert.equal(verifyUtf8ScriptIntegrity('English only', asAny('__proto__')), false);
    assert.equal(verifyUtf8ScriptIntegrity('', undefined), false);
    assert.equal(verifyUtf8ScriptIntegrity(asAny(null)), false);
    assert.equal(verifyUtf8ScriptIntegrity(asAny({ toString: () => 'ਪੰਜਾਬੀ' }), 'Gurmukhi'), false);
    assert.equal(verifyUtf8ScriptIntegrity('ਪ'.repeat(2_000_000), 'Gurmukhi'), false, 'unbounded input rejected');
    assert.equal(verifyUtf8ScriptIntegrity('\uD800abc'), false, 'lone surrogate rejected');
  });
});

describe('infra-designi18n2: back navigation only to internal safe paths', () => {
  function run(parentHref: unknown, browser: unknown) {
    const actions: string[] = [];
    navigateAcademyBack(
      { back: () => actions.push('back'), push: (h: string) => actions.push(h) },
      asAny(parentHref),
      asAny(browser),
    );
    return actions;
  }
  const noBack = { history: { length: 5 }, navigation: { canGoBack: false } };

  test('valid internal parents preserved, incl. hash/query', () => {
    assert.deepEqual(run('/courses/fixture-course', noBack), ['/courses/fixture-course']);
    assert.deepEqual(run('/#practice-directories', noBack), ['/#practice-directories']);
    assert.deepEqual(run('/practice-lab?tab=courtroom', noBack), ['/practice-lab?tab=courtroom']);
    assert.deepEqual(run('/', { history: { length: 3 }, navigation: { canGoBack: true } }), ['back']);
    assert.deepEqual(run('/', { history: { length: 4 } }), ['/']);
  });

  test('open-redirect / traversal / scheme parents fall back to /', () => {
    for (const bad of [
      '//evil.example/x', 'https://evil.example', 'http://evil.example', 'javascript:alert(1)',
      '/\\evil.example', '\\\\evil.example', ' /courses', '/courses ', '/\tcourses',
      '/../etc', '/courses/../admin', '/%2e%2e/admin', '/courses/%2E%2E/admin',
      '/courses/..;/admin', '', 'courses', 'x'.repeat(3000), '/courses\nSet-Cookie: x',
    ]) {
      assert.deepEqual(run(bad, noBack), ['/'], JSON.stringify(bad.slice(0, 40)));
    }
    assert.deepEqual(run(null, noBack), ['/']);
    assert.deepEqual(run({ toString: () => '/courses' }, noBack), ['/']);
  });

  test('flipping/throwing browser getters snapshot once, never throw', () => {
    let reads = 0;
    const flipping = {
      history: { length: 1 },
      get navigation() { reads += 1; return { canGoBack: reads === 1 }; },
    };
    assert.deepEqual(run('/courses', flipping), ['back']);
    assert.equal(reads, 1);
    const throwing = {
      history: { length: 1 },
      get navigation() { throw new Error('boom'); },
    };
    assert.deepEqual(run('/courses', throwing), ['/courses']);
    assert.deepEqual(run('/courses', null), ['/courses']);
    assert.deepEqual(run('/courses', { navigation: { get canGoBack() { throw new Error('x'); } } }), ['/courses']);
    // malformed router: no throw
    navigateAcademyBack(asAny(null), '/courses', asAny(noBack));
    navigateAcademyBack(asAny({}), '/courses', asAny(noBack));
    navigateAcademyBack(asAny({ back: 'no', push: 42 }), '/courses', asAny(noBack));
  });
});

describe('infra-designi18n2: Hindi section resolution', () => {
  const base = { code: 'S01', title: 'English title', content: 'English body' };

  test('genuine Devanagari Hindi used; English masquerading as Hindi falls back', () => {
    const ok = resolveHindiAcademicSection({
      ...base, titleHi: 'हिन्दी शीर्षक', contentHi: 'हिन्दी पाठ',
    });
    assert.equal(ok.titleLanguage, 'hi');
    assert.equal(ok.contentLanguage, 'hi');
    assert.equal(ok.isFallback, false);

    const bogus = resolveHindiAcademicSection({
      ...base, titleHi: 'Just English', contentHi: 'Also English only',
    });
    assert.equal(bogus.titleLanguage, 'en');
    assert.equal(bogus.contentLanguage, 'en');
    assert.equal(bogus.title, 'English title');
    assert.equal(bogus.isFallback, true);
  });

  test('malformed / flipping / throwing section snapshot-once, no throw', () => {
    assert.equal(resolveHindiAcademicSection(asAny(null)).title, '');
    assert.equal(resolveHindiAcademicSection(asAny({ title: 42, content: null })).content, '');
    let reads = 0;
    const flipping = {
      ...base,
      get titleHi() { reads += 1; return reads === 1 ? 'हिन्दी शीर्षक' : 'Flipped English'; },
      contentHi: 'हिन्दी पाठ',
    };
    const r = resolveHindiAcademicSection(asAny(flipping));
    assert.equal(r.title, 'हिन्दी शीर्षक');
    assert.equal(reads, 1);
    const throwing = { ...base, get titleHi() { throw new Error('x'); } };
    assert.equal(resolveHindiAcademicSection(asAny(throwing)).title, 'English title');
    const huge = resolveHindiAcademicSection({ ...base, titleHi: `ह${'x'.repeat(500_000)}` });
    assert.equal(huge.titleLanguage, 'en', 'unbounded Hindi field not echoed as Hindi');
  });
});

describe('infra-designi18n2: word count and phase builder guards', () => {
  test('countAcademicPhaseWords preserves valid count, malformed -> 0', () => {
    const phase = ACADEMIC_STUDY_PHASES[0];
    assert.ok(countAcademicPhaseWords(phase) > 0);
    assert.equal(countAcademicPhaseWords(asAny({ sections: [{ title: 'a b', content: 'c d e' }] })), 5);
    assert.equal(countAcademicPhaseWords(asAny(null)), 0);
    assert.equal(countAcademicPhaseWords(asAny({})), 0);
    assert.equal(countAcademicPhaseWords(asAny({ sections: 'nope' })), 0);
    assert.equal(countAcademicPhaseWords(asAny({ sections: [{ title: 1, content: null }] })), 0);
    assert.equal(
      countAcademicPhaseWords(asAny({ sections: Array.from({ length: 5000 }, () => ({ title: 'a', content: 'b' })) })),
      0, 'unbounded sections rejected',
    );
    let reads = 0;
    const flipping = {
      get sections() { reads += 1; return reads === 1 ? [{ title: 'a', content: 'b' }] : []; },
    };
    assert.equal(countAcademicPhaseWords(asAny(flipping)), 2);
    assert.equal(reads, 1);
    assert.equal(countAcademicPhaseWords(asAny({ get sections() { throw new Error('x'); } })), 0);
  });

  const validDraft = ['Title', 'ਸਿਰਲੇਖ', 'English body text.', 'ਪੰਜਾਬੀ ਪਾਠ।'] as const;

  test('makeIndependentStudyPhase valid build preserved, copied and frozen', () => {
    const links = [{ courseSlug: 'module-1-x', lessonSlug: 'lesson-y' }];
    const phase = makeIndependentStudyPhase(41, 'Title EN', 'ਸਿਰਲੇਖ ਪੰਜਾਬੀ', links, [validDraft], 'operational');
    assert.equal(phase.academicPhase, 'AC41');
    assert.equal(phase.sections[0].code, 'S01');
    assertDeepFrozen(phase);
    links[0].courseSlug = 'mutated-after';
    assert.equal(phase.lessonLinks[0].courseSlug, 'module-1-x', 'caller mutation must not leak in');
  });

  test('makeIndependentStudyPhase rejects bogus number/kind/language/refs/links without raw echo', () => {
    const links = [{ courseSlug: 'module-1-x', lessonSlug: 'lesson-y' }];
    const secret = 'SECRET-ECHO-MARKER';
    const attempts: Array<() => unknown> = [
      () => makeIndependentStudyPhase(asAny(NaN), 'T', 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(0, 'T', 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(100, 'T', 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41.5, 'T', 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, ' ', 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'English only', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', links, [validDraft], asAny('bogus')),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', [], [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', [{ courseSlug: '../etc', lessonSlug: 'x' }], [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', [links[0], links[0]], [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', links, [], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', links, [asAny(['T', 'ਸਿਰਲੇਖ', 'Body', 'ਪਾਠ', ['__proto__']])], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', links, [asAny(['T', 'ਸਿਰਲੇਖ', 'Body', 'English only'])], 'operational'),
      () => makeIndependentStudyPhase(41, secret.repeat(2000), 'ਸਿਰਲੇਖ', links, [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', asAny(null), [validDraft], 'operational'),
      () => makeIndependentStudyPhase(41, 'T', 'ਸਿਰਲੇਖ', links, asAny('nope'), 'operational'),
    ];
    for (const attempt of attempts) {
      assert.throws(attempt, (err: Error) => !err.message.includes(secret));
    }
    // duplicate refs deduped, known ref resolved to frozen source
    const withRefs = makeIndependentStudyPhase(42, 'T', 'ਸਿਰਲੇਖ', links,
      [['T', 'ਸਿਰਲੇਖ', 'Body', 'ਪਾਠ', ['bnss', 'bnss']]], 'legal-access');
    assert.equal(withRefs.sections[0].references?.length, 1);
    assert.equal(withRefs.sections[0].references?.[0], DRAFT_SOURCES.bnss);
    const emptyRefs = makeIndependentStudyPhase(43, 'T', 'ਸਿਰਲੇਖ', links,
      [['T', 'ਸਿਰਲੇਖ', 'Body', 'ਪਾਠ', []]], 'legal-access');
    assert.equal(emptyRefs.sections[0].references?.length, 0);
    const throwingDrafts = [validDraft];
    Object.defineProperty(throwingDrafts, '0', { get() { throw new Error(secret); } });
    assert.throws(
      () => makeIndependentStudyPhase(44, 'T', 'ਸਿਰਲੇਖ', links, asAny(throwingDrafts), 'operational'),
      (err: Error) => !err.message.includes(secret),
    );
  });
});

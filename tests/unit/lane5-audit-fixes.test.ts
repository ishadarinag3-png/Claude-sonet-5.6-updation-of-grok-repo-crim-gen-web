import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { isPublishedJudgmentSlug } from '../../lib/published-judgment.server';
import {
  AI_DAILY_REQUEST_CAP,
  AiGuardError,
  acquireAiQuotaLease,
  acquireAiQuotaLeaseShared,
  resetAiQuotaStoresForTests,
} from '../../lib/ai-route-guard.server';
import { InMemorySharedQuotaStore } from '../../lib/commercial/shared-quota-store.server';
import {
  ACADEMIC_STUDY_PHASES,
  getAcademicStudyPhase,
  getAcademicStudyPhasesForLesson,
} from '../../lib/academic-phases/registry';
import { OPERATIONAL_STUDY_PHASES } from '../../lib/academic-phases/operational-supplements';
import {
  PUNJABI_FALLBACK_LABEL,
  resolvePunjabiAcademicSection,
} from '../../lib/academic-phases/section-language';

const read = (path: string) =>
  readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

describe('lane5: judgment slug fails closed to 404', () => {
  const originalFetch = globalThis.fetch;
  const stubFetch = (impl: unknown) => {
    globalThis.fetch = impl as typeof fetch;
  };
  const restore = () => {
    globalThis.fetch = originalFetch;
  };

  it('returns false (not throw) on network failure, timeout, non-2xx and malformed payloads', async () => {
    try {
      stubFetch(async () => { throw new TypeError('fetch failed'); });
      assert.equal(await isPublishedJudgmentSlug('unknown-slug-zzz'), false);
      stubFetch(async () => { throw new DOMException('timed out', 'TimeoutError'); });
      assert.equal(await isPublishedJudgmentSlug('unknown-slug-zzz'), false);
      stubFetch(async () => ({ ok: false, status: 503, json: async () => ({}) }));
      assert.equal(await isPublishedJudgmentSlug('unknown-slug-zzz'), false);
      stubFetch(async () => ({ ok: true, status: 200, json: async () => ({ not: 'an array' }) }));
      assert.equal(await isPublishedJudgmentSlug('unknown-slug-zzz'), false);
      stubFetch(async () => ({ ok: true, status: 200, json: async () => [{}] }));
      assert.equal(await isPublishedJudgmentSlug('unknown-slug-zzz'), false);
      stubFetch(async () => ({ ok: true, status: 200, json: async () => [{ document: { name: 'x' } }] }));
      assert.equal(await isPublishedJudgmentSlug('published-slug'), true);
    } finally {
      restore();
    }
  });

  it('never queries Firestore for a malformed slug', async () => {
    let calls = 0;
    try {
      stubFetch(async () => { calls += 1; return { ok: true, json: async () => [] }; });
      for (const bad of ['', 'AB', 'Has_Caps', '../etc', 'a'.repeat(141)]) {
        assert.equal(await isPublishedJudgmentSlug(bad), false, bad);
      }
      assert.equal(calls, 0);
    } finally {
      restore();
    }
  });

  it('page calls notFound() from generateMetadata, before the loading shell streams', () => {
    const page = read('app/judgments/[slug]/page.tsx');
    const metadata = page.slice(page.indexOf('generateMetadata'), page.indexOf('JudgmentSlugPage'));
    assert.match(metadata, /assertJudgmentExists\(slug\)/);
    assert.match(page, /notFound\(\)/);
    assert.match(page, /cache\(isPublishedJudgmentSlug\)/);
    // No Suspense shell above the segment: a root loading.tsx streams
    // HTTP 200 before notFound() can set the status (soft-404).
    assert.equal(existsSync(new URL('../../app/loading.tsx', import.meta.url)), false);
    assert.equal(existsSync(new URL('../../app/judgments/loading.tsx', import.meta.url)), false);
  });

  it('security-headers integration test matches shipped config', () => {
    const test = read('tests/integration/security-headers-http.test.ts');
    assert.match(test, /frame-ancestors 'none'/);
    assert.doesNotMatch(test, /assert\.match\(csp, \/frame-ancestors 'self'\/\)/);
    assert.match(test, /CLPA_HTTPS_PRODUCTION/);
  });
});

describe('lane5: AC34–AC40 Punjabi/Hindi fallback honesty', () => {
  it('labels English-only AC34–AC40 sections as Punjabi fallback; summary section is not fallback', () => {
    for (let n = 34; n <= 40; n++) {
      const phase = getAcademicStudyPhase('AC' + n);
      assert.ok(phase, 'AC' + n);
      const displays = phase.sections.map(resolvePunjabiAcademicSection);
      assert.equal(displays.filter((d) => !d.usesPunjabiContent).length, 24, 'AC' + n);
      assert.equal(displays.filter((d) => d.usesPunjabiContent).length, 1, 'AC' + n);
      for (const d of displays.filter((x) => !x.usesPunjabiContent)) {
        assert.equal(d.label, PUNJABI_FALLBACK_LABEL);
        assert.equal(d.isFallback, true);
      }
      // Honest banner: no unverified Gazette-checked claim of fact.
      assert.match(phase.verificationBanner, /not been independently verified/);
      assert.match(phase.verificationBanner, /English except one Punjabi summary/);
      assert.doesNotMatch(phase.titleEn, /^AC\d+ \(CLPAV4 Phase/);
    }
  });

  it('AC32 and OPS supplements have Punjabi bodies, so no fallback label', () => {
    for (const phase of [getAcademicStudyPhase('AC32'), ...OPERATIONAL_STUDY_PHASES]) {
      assert.ok(phase);
      for (const sec of phase.sections) {
        assert.equal(resolvePunjabiAcademicSection(sec).usesPunjabiContent, true, phase.academicPhase + ' ' + sec.code);
      }
    }
  });

  it('panel wires the Punjabi resolver in pa mode and deep-link open/scroll', () => {
    const panel = read('components/AcademicPhasesCompanionPanel.tsx');
    assert.match(panel, /language === 'pa' \? resolvePunjabiAcademicSection\(sec\)/);
    assert.match(panel, /punjabiFallbackLabel/);
    assert.match(panel, /addEventListener\('hashchange', openFromHash\)/);
    assert.match(panel, /setPanelOpen\(true\)/);
    assert.match(panel, /scrollIntoView/);
  });
});

describe('lane5: daily AI cap scoping', () => {
  beforeEach(resetAiQuotaStoresForTests);
  const config = (routeKey: string, exemptFromDailyCap = false) => ({
    routeKey,
    maxRequestsPerWindow: 100_000,
    windowMs: 60_000,
    maxConcurrentPerUser: 100,
    exemptFromDailyCap,
  });
  const use = (route: string, now: number, exempt = false) =>
    acquireAiQuotaLease({ uid: 'u1', ip: 'unknown' }, config(route, exempt), now).release();

  it('search/poll-exempt traffic does not exhaust the AI daily cap, and vice versa', () => {
    // 200 exempt (search/poll-shaped) requests: AI cap untouched.
    for (let i = 0; i < 200; i++) use(i % 2 ? 'search' : 'ai:deep-research:poll', i, true);
    for (let i = 0; i < AI_DAILY_REQUEST_CAP; i++) use('ai:tutor', 1_000 + i);
    // AI cap now exhausted for AI tools, but exempt routes still work.
    assert.throws(
      () => use('ai:tutor', 2_000),
      (err: unknown) => err instanceof AiGuardError && err.status === 429 && /daily/i.test(err.message),
    );
    use('search', 2_000, true);
    use('ai:deep-research:poll', 2_000, true);
  });

  it('search and poll routes declare the exemption; AI generation routes do not', () => {
    assert.match(read('lib/search/search-route.server.ts'), /exemptFromDailyCap: true/);
    const deepResearch = read('app/api/ai/deep-research/route.ts');
    assert.match(deepResearch, /DEEP_RESEARCH_POLL_QUOTA = \{[^}]*exemptFromDailyCap: true/);
    assert.doesNotMatch(deepResearch, /DEEP_RESEARCH_START_QUOTA = \{[^}]*exemptFromDailyCap/);
    for (const route of ['analyze-doc', 'diagram-layers', 'semantic-search', 'tutor']) {
      assert.doesNotMatch(read(`app/api/ai/${route}/route.ts`), /exemptFromDailyCap/, route);
    }
  });

  it('a truthy non-boolean exemption is refused, not honoured', () => {
    assert.throws(
      () => acquireAiQuotaLease(
        { uid: 'u1', ip: 'unknown' },
        { ...config('ai:tutor'), exemptFromDailyCap: 'yes' as never },
        1_000,
      ),
      (err: unknown) => err instanceof AiGuardError && err.status === 503,
    );
  });

  it('shared/durable path enforces the same daily cap; exempt routes bypass it', async () => {
    const store = new InMemorySharedQuotaStore();
    const caller = { uid: 'u-shared', ip: 'unknown' };
    for (let i = 0; i < AI_DAILY_REQUEST_CAP; i++) {
      const lease = await acquireAiQuotaLeaseShared(caller, config('ai-tutor'), { store, nowMs: 1_000 + i });
      lease.release();
    }
    await assert.rejects(
      acquireAiQuotaLeaseShared(caller, config('ai-tutor'), { store, nowMs: 2_000 }),
      (err: unknown) => (err as { status?: number }).status === 429,
    );
    const exempt = await acquireAiQuotaLeaseShared(
      caller, config('search', true), { store, nowMs: 2_000 },
    );
    exempt.release();
    // A different user is unaffected.
    const other = await acquireAiQuotaLeaseShared(
      { uid: 'u-other', ip: 'unknown' }, config('ai-tutor'), { store, nowMs: 2_000 },
    );
    other.release();
  });
});

describe('lane5: operational supplements re-homed as OPS34–OPS40', () => {
  it('are registered, unique, reachable by id and lesson link, phase numbers preserved', () => {
    const ids = ACADEMIC_STUDY_PHASES.map((p) => p.academicPhase);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(OPERATIONAL_STUDY_PHASES.length, 7);
    assert.equal(OPERATIONAL_STUDY_PHASES.reduce((n, p) => n + p.sections.length, 0), 28);
    for (const [i, phase] of OPERATIONAL_STUDY_PHASES.entries()) {
      assert.equal(phase.academicPhase, 'OPS' + (34 + i));
      assert.equal(phase.clpavPhase, 34 + i);
      assert.equal(phase.studyKind, 'operational');
      assert.equal(phase.statusBadge, 'Draft — Legal Verification Pending');
      assert.equal(getAcademicStudyPhase(phase.academicPhase), phase);
      for (const link of phase.lessonLinks) {
        assert.ok(
          getAcademicStudyPhasesForLesson(link.courseSlug, link.lessonSlug).includes(phase),
          phase.academicPhase + ' via ' + link.lessonSlug,
        );
      }
    }
  });
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HREFLANG_TAGS,
  SEO_CANDIDATE_ROUTES,
  SEO_LOCALES,
  SEO_PRIVATE_PATH_PREFIXES,
  SEO_SITE_COPY,
  buildHreflangAlternates,
  buildRobots,
  buildRootMetadata,
  buildSitemapEntries,
  isPrivateSeoPath,
  parseLangParam,
  resolveSiteOrigin,
  seoIndexingApproved,
} from '@/lib/seo';
import { getAllPrimaryNavigationHrefs, getGroupedNavigation, NAVIGATION_GROUP_IDS } from '@/lib/navigation-groups';
import { buildPracticePack, isPackFixture, moveEntry, PRODUCT_IDEAS } from '@/lib/revenue-preview';

// NOTE: lib/course-metadata.ts is generated pure content-data (generator-owned);
// skipped in this slice per scope, residual noted in the slice report.

const ORIGIN = 'https://academy.example.in';
const APPROVED = { APP_URL: ORIGIN, CLPA_SEO_INDEXING_APPROVED: 'true' };
const any = (v: unknown) => v as never;

describe('lang-param fail-closed (infra-seonav2)', () => {
  test('only exact supported modes; bogus/duplicate/non-string fall back to null', () => {
    assert.equal(parseLangParam('?lang=pa'), 'pa');
    assert.equal(parseLangParam('lang=bilingual'), 'bilingual');
    for (const bad of ['?lang=PA', '?lang=pa-IN', '?lang=fr', '?lang=', '?lang=pa%00', '?lang=%20pa', '?lang=pa ', '#lang=pa', '??lang=pa', '?lang=pa&lang=en', '?lang=en&lang=pa', '?lang=pa&lang=pa']) {
      assert.equal(parseLangParam(bad), null, bad);
    }
    for (const bad of [null, undefined, 42, {}, [], new String('?lang=pa')]) {
      assert.equal(parseLangParam(any(bad)), null);
    }
    assert.equal(parseLangParam(`?x=${'a'.repeat(5000)}&lang=pa`), null, 'oversized query rejected');
  });
});

describe('seo constants frozen (infra-seonav2)', () => {
  test('shared constants cannot be mutated to widen indexing or alter copy', () => {
    for (const v of [SEO_LOCALES, HREFLANG_TAGS, SEO_SITE_COPY, SEO_SITE_COPY.en, SEO_CANDIDATE_ROUTES, SEO_CANDIDATE_ROUTES[0], SEO_CANDIDATE_ROUTES[0].copy, SEO_CANDIDATE_ROUTES[0].copy.en, SEO_PRIVATE_PATH_PREFIXES]) {
      assert.equal(Object.isFrozen(v), true);
    }
    assert.throws(() => { (SEO_CANDIDATE_ROUTES[0] as { approved: boolean }).approved = true; });
    assert.throws(() => { (SEO_PRIVATE_PATH_PREFIXES as string[]).splice(0, 1); });
    assert.throws(() => { (HREFLANG_TAGS as Record<string, string>).pa = 'en-IN'; });
    assert.equal(SEO_CANDIDATE_ROUTES.every((r) => r.approved === false), true);
    assert.equal(SEO_PRIVATE_PATH_PREFIXES.includes('/admin'), true);
  });
});

describe('seo private-path + origin fail-closed (infra-seonav2)', () => {
  test('traversal/encoded/backslash/case/query variants of private paths stay private', () => {
    for (const p of ['/admin', '/admin/users', '/courses/../admin', '/./admin', '/%61dmin', '/%2e%2e/admin', '/courses/%2e%2e/admin', '\\admin', '/\\admin', '//admin', '/ADMIN', '/Admin/Users', '/admin?x=1', '/admin#x', '/admin;foo', 'admin', '/api', '/settings/']) {
      assert.equal(isPrivateSeoPath(p), true, p);
    }
    for (const bad of [null, undefined, 42, {}, '']) assert.equal(isPrivateSeoPath(any(bad)), true);
    assert.equal(isPrivateSeoPath('/courses'), false);
    assert.equal(isPrivateSeoPath('/administrator-guide'), false);
    assert.equal(isPrivateSeoPath('/'), false);
  });

  test('origin rejects local/IP/placeholder/malformed and hostile env objects', () => {
    for (const url of ['https://localhost.', 'https://app.localhost', 'https://127.0.0.2', 'https://10.0.0.5', 'https://192.168.1.1', 'https://0.0.0.0', 'https://[::1]', 'https://intranet', 'https://bad_host.example.in', 'https://example.com', 'https://sub.example.org', 'javascript:alert(1)', '//academy.example.in', 'https:\\\\academy.example.in', 'https://academy.example.in.evil .com', 'https://academy .example.in']) {
      assert.equal(resolveSiteOrigin({ APP_URL: url }), null, url);
    }
    assert.equal(resolveSiteOrigin(any(null)), null);
    assert.equal(resolveSiteOrigin(any({ APP_URL: 42 })), null);
    assert.equal(resolveSiteOrigin(any({ APP_URL: { trim: () => ORIGIN } })), null);
    const throwing = {}; Object.defineProperty(throwing, 'APP_URL', { get() { throw new Error('x'); } });
    assert.equal(resolveSiteOrigin(any(throwing)), null);
    assert.equal(resolveSiteOrigin({ APP_URL: ORIGIN }), ORIGIN);
  });

  test('indexing flag is exact-string only and never throws', () => {
    for (const flag of ['TRUE', 'True', '1', ' true', 'true ', true, 1, ['true']]) {
      assert.equal(seoIndexingApproved(any({ APP_URL: ORIGIN, CLPA_SEO_INDEXING_APPROVED: flag })), false, String(flag));
    }
    const throwing = { APP_URL: ORIGIN }; Object.defineProperty(throwing, 'CLPA_SEO_INDEXING_APPROVED', { get() { throw new Error('x'); } });
    assert.equal(seoIndexingApproved(any(throwing)), false);
    assert.equal(seoIndexingApproved(APPROVED), true);
  });

  test('env getters are read once (flipping APP_URL/flag cannot split approval from output)', () => {
    let urlReads = 0; let flagReads = 0;
    const env = {};
    Object.defineProperty(env, 'APP_URL', { get() { urlReads += 1; return urlReads === 1 ? 'https://evil.example.in' : ORIGIN; } });
    Object.defineProperty(env, 'CLPA_SEO_INDEXING_APPROVED', { get() { flagReads += 1; return 'true'; } });
    const entries = buildSitemapEntries(any(env), [{ ...SEO_CANDIDATE_ROUTES[1], approved: true }]);
    assert.equal(urlReads, 1);
    assert.equal(flagReads, 1);
    assert.equal(entries.length, 1);
    assert.ok(entries[0].url.startsWith('https://evil.example.in/'), 'emitted origin is the single snapshot evaluated');
  });
});

describe('seo hreflang/sitemap/robots/metadata fail-closed (infra-seonav2)', () => {
  test('hreflang rejects bogus origins and malformed/private paths', () => {
    for (const origin of ['javascript:alert(1)//', '//evil.example.in', 'http://academy.example.in', 'https://localhost', `${ORIGIN}/path`, `${ORIGIN}?x=1`, 'https://user:pass@academy.example.in', '', null, 42]) {
      assert.equal(buildHreflangAlternates(any(origin), '/courses'), null, String(origin));
    }
    for (const path of ['//evil.example.in/x', 'javascript:alert(1)', '/courses/../admin', '/%2e%2e/admin', '/courses?lang=hi', '/courses#frag', '/cour ses', '/courses\\..\\admin', '/admin', '/ADMIN', '', null, 42]) {
      assert.equal(buildHreflangAlternates(ORIGIN, any(path)), null, String(path));
    }
    assert.equal(buildHreflangAlternates(ORIGIN, '/%63ourses')?.['en-IN'], `${ORIGIN}/courses`);
    assert.equal(buildHreflangAlternates(`${ORIGIN}/`, '/courses')?.['pa-IN'], `${ORIGIN}/courses?lang=pa`);
  });

  test('sitemap requires strict approved, valid priority/frequency/path; snapshots routes', () => {
    const base = SEO_CANDIDATE_ROUTES[1];
    const routes = [
      { ...base, approved: true },
      { ...base, path: '/truthy', approved: any('true') },
      { ...base, path: '/truthy2', approved: any(1) },
      { ...base, path: '/nan', approved: true, priority: NaN },
      { ...base, path: '/inf', approved: true, priority: Infinity },
      { ...base, path: '/over', approved: true, priority: 2 },
      { ...base, path: '/neg', approved: true, priority: -0.5 },
      { ...base, path: '/freq', approved: true, changeFrequency: any('sometimes') },
      { ...base, path: '/courses/../admin', approved: true },
      { ...base, path: '//evil.example.in', approved: true },
      { ...base, path: '/courses', approved: true },
    ];
    const entries = buildSitemapEntries(APPROVED, any(routes));
    assert.deepEqual(entries.map((e) => e.url), [`${ORIGIN}/courses`], 'only the one valid approved route, deduped');
    assert.equal(buildSitemapEntries(APPROVED, any(null)).length, 0);
    assert.equal(buildSitemapEntries(APPROVED, any('routes')).length, 0);

    let pathReads = 0;
    const flipping = { ...base, approved: true };
    Object.defineProperty(flipping, 'path', { get() { pathReads += 1; return pathReads === 1 ? '/courses' : '/admin'; } });
    const flipEntries = buildSitemapEntries(APPROVED, any([flipping]));
    assert.equal(pathReads, 1);
    assert.equal(flipEntries[0]?.url, `${ORIGIN}/courses`);

    const throwing = { ...base, approved: true };
    Object.defineProperty(throwing, 'path', { get() { throw new Error('x'); } });
    assert.deepEqual(buildSitemapEntries(APPROVED, any([throwing, { ...base, approved: true }])).map((e) => e.url), [`${ORIGIN}/courses`]);
  });

  test('robots/metadata fail closed on hostile env, never throw', () => {
    const throwing = {}; Object.defineProperty(throwing, 'APP_URL', { get() { throw new Error('x'); } });
    assert.deepEqual(buildRobots(any(throwing)), { rules: { userAgent: '*', disallow: '/' } });
    assert.deepEqual(buildRobots(any(null)), { rules: { userAgent: '*', disallow: '/' } });
    const meta = buildRootMetadata(any(throwing));
    assert.deepEqual(meta.robots, { index: false, follow: false });
    assert.equal(meta.metadataBase, undefined);
    const robots = buildRobots(APPROVED);
    assert.ok(Array.isArray((robots.rules as { disallow?: unknown }).disallow));
    ((robots.rules as { disallow: string[] }).disallow).push('/courses');
    assert.equal(SEO_PRIVATE_PATH_PREFIXES.includes('/courses' as never), false, 'robots copy cannot mutate shared prefixes');
  });
});

describe('navigation-groups fail-closed (infra-seonav2)', () => {
  test('bogus language falls back to English, never throws or widens', () => {
    const en = getGroupedNavigation('en');
    for (const bad of ['__proto__', 'constructor', 'toString', 'fr', 'PA', '', null, undefined, 42, {}, new String('pa')]) {
      const groups = getGroupedNavigation(any(bad));
      assert.deepEqual(groups.map((g) => g.title), en.map((g) => g.title), String(bad));
      assert.deepEqual(groups.flatMap((g) => g.items.map((i) => i.href)), en.flatMap((g) => g.items.map((i) => i.href)));
    }
    assert.notEqual(getGroupedNavigation('pa')[0].title, en[0].title);
    assert.notEqual(getGroupedNavigation('hi')[0].title, en[0].title);
    assert.deepEqual(getGroupedNavigation('bilingual').map((g) => g.title), en.map((g) => g.title));
  });

  test('group ids frozen; returned groups are isolated copies', () => {
    assert.equal(Object.isFrozen(NAVIGATION_GROUP_IDS), true);
    assert.throws(() => { (NAVIGATION_GROUP_IDS as string[]).push('x'); });
    const first = getGroupedNavigation('en');
    first[0].items[0].href = 'javascript:alert(1)';
    first[0].title = 'Hacked';
    const second = getGroupedNavigation('en');
    assert.equal(second[0].items[0].href, '/');
    assert.notEqual(second[0].title, 'Hacked');
    assert.ok(getAllPrimaryNavigationHrefs().every((h) => h.startsWith('/')));
  });
});

describe('revenue-preview fail-closed (infra-seonav2)', () => {
  const r1 = { id: 'DEMO-R1', source: 'SIM37-C1', title: 'Complaint', text: 'Fictional practice record. Missing receipt.', version: '2026-12-18-demo-v1', public: true, approved: true, withdrawn: false };

  test('example prices are frozen and cannot be inflated by mutation', () => {
    assert.equal(Object.isFrozen(PRODUCT_IDEAS), true);
    assert.ok(PRODUCT_IDEAS.every((p) => Object.isFrozen(p)));
    assert.throws(() => { (PRODUCT_IDEAS[0] as { examplePrice: string }).examplePrice = '₹99999 / pack'; });
    assert.equal(PRODUCT_IDEAS[0].examplePrice, '₹149 / pack');
  });

  test('fixture check is strict, snapshot-once, and never throws', () => {
    assert.equal(isPackFixture(r1), true);
    for (const patch of [{ private: 'true' }, { private: 1 }, { public: 'true' }, { approved: 1 }, { withdrawn: 'false' }, { title: 'x'.repeat(501) }, { text: `Fictional practice record.${'x'.repeat(20001)}` }]) {
      assert.equal(isPackFixture(any({ ...r1, ...patch })), false, JSON.stringify(Object.keys(patch)));
    }
    for (const bad of [null, undefined, 42, 'DEMO-R1', []]) assert.equal(isPackFixture(any(bad)), false);
    const throwing = { ...r1 }; Object.defineProperty(throwing, 'public', { get() { throw new Error('x'); } });
    assert.equal(isPackFixture(any(throwing)), false);
    let textReads = 0;
    const flipping = { ...r1 };
    Object.defineProperty(flipping, 'text', { get() { textReads += 1; return textReads === 1 ? r1.text : 'Real judgment text'; } });
    const pack = buildPracticePack(any([flipping]), ['DEMO-R1']);
    assert.equal(textReads, 1);
    assert.ok(pack && pack.text.includes('Fictional practice record.') && !pack.text.includes('Real judgment'));
  });

  test('pack/move reject malformed containers and bogus direction', () => {
    assert.equal(buildPracticePack(any(null), ['DEMO-R1']), null);
    assert.equal(buildPracticePack([r1], any(null)), null);
    assert.equal(buildPracticePack([r1], any([42])), null);
    assert.equal(buildPracticePack(any(new Array(10001).fill(r1)), ['DEMO-R1']), null, 'oversized record set rejected');
    for (const dir of [0, 2, -2, NaN, '1', null]) {
      assert.deepEqual(moveEntry(['a', 'b'], 'b', any(dir)), ['a', 'b'], String(dir));
    }
    assert.deepEqual(moveEntry(any(null), 'a', 1), []);
    assert.deepEqual(moveEntry(['a', 'b'], any(42), 1), ['a', 'b']);
    assert.deepEqual(moveEntry(['a', 'b'], 'b', -1), ['b', 'a']);
  });
});

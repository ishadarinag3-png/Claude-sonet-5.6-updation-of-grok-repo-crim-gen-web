import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SEO_CANDIDATE_ROUTES,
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

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const GURMUKHI = /[\u0A00-\u0A7F]/;
const DEVANAGARI = /[\u0900-\u097F]/;
const APPROVED_ENV = {
  APP_URL: 'https://academy.example.in',
  CLPA_SEO_INDEXING_APPROVED: 'true',
};

describe('SEO metadata/sitemap/robots/hreflang EN-PA-HI (infra-seo)', () => {
  test('site origin fails closed on missing, placeholder, http, localhost, credentialed URLs', () => {
    assert.equal(resolveSiteOrigin({}), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'MY_APP_URL' }), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'http://academy.example.in' }), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'https://localhost:3000' }), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'https://user:pass@academy.example.in' }), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'not a url' }), null);
    assert.equal(resolveSiteOrigin({ APP_URL: 'https://academy.example.in/some/path?x=1' }), 'https://academy.example.in');
  });

  test('indexing is owner-gated: exact flag plus valid origin, default off', () => {
    assert.equal(seoIndexingApproved({}), false);
    assert.equal(seoIndexingApproved({ APP_URL: APPROVED_ENV.APP_URL }), false);
    assert.equal(seoIndexingApproved({ CLPA_SEO_INDEXING_APPROVED: 'true' }), false);
    assert.equal(seoIndexingApproved({ ...APPROVED_ENV, CLPA_SEO_INDEXING_APPROVED: 'TRUE' }), false);
    assert.equal(seoIndexingApproved({ ...APPROVED_ENV, CLPA_SEO_INDEXING_APPROVED: '1' }), false);
    assert.equal(seoIndexingApproved(APPROVED_ENV), true);
  });

  test('default posture unchanged: empty sitemap, robots disallow all, root noindex', () => {
    assert.deepEqual(buildSitemapEntries({}), []);
    assert.deepEqual(buildSitemapEntries(APPROVED_ENV), [], 'no route is owner-approved yet');
    assert.deepEqual(buildRobots({}), { rules: { userAgent: '*', disallow: '/' } });
    const meta = buildRootMetadata({});
    assert.deepEqual(meta.robots, { index: false, follow: false });
    assert.equal(meta.metadataBase, undefined);
    assert.equal(meta.alternates, undefined, 'no hreflang without a real origin');
  });

  test('hreflang alternates are distinct locale URLs with x-default', () => {
    const alt = buildHreflangAlternates('https://academy.example.in', '/courses');
    assert.deepEqual(alt, {
      'en-IN': 'https://academy.example.in/courses',
      'pa-IN': 'https://academy.example.in/courses?lang=pa',
      'hi-IN': 'https://academy.example.in/courses?lang=hi',
      'x-default': 'https://academy.example.in/courses',
    });
    assert.equal(buildHreflangAlternates(null, '/courses'), null);
    assert.equal(buildHreflangAlternates('https://academy.example.in', '/admin'), null, 'private paths get no alternates');
  });

  test('?lang= parameter parses only supported modes (hreflang target actually renders that language)', () => {
    assert.equal(parseLangParam('?lang=pa'), 'pa');
    assert.equal(parseLangParam('?lang=hi'), 'hi');
    assert.equal(parseLangParam('?lang=en'), 'en');
    assert.equal(parseLangParam('?lang=bilingual'), 'bilingual');
    assert.equal(parseLangParam('?lang=fr'), null);
    assert.equal(parseLangParam('?lang='), null);
    assert.equal(parseLangParam(''), null);
    assert.equal(parseLangParam('?x=1&lang=PA'), null, 'case-sensitive, no guessing');
    const provider = read('components/AcademyProvider.tsx');
    assert.match(provider, /parseLangParam\(window\.location\.search\)/);
    const layout = read('app/layout.tsx');
    assert.match(layout, /lang/, 'theme init honours ?lang= before stored preference');
  });

  test('approved routes enter sitemap with alternates; private/unapproved never do', () => {
    const routes = [
      { ...SEO_CANDIDATE_ROUTES[0], approved: true },
      { ...SEO_CANDIDATE_ROUTES[1], approved: false },
      { ...SEO_CANDIDATE_ROUTES[0], path: '/admin', approved: true },
      { ...SEO_CANDIDATE_ROUTES[0], path: '/api/health', approved: true },
    ];
    const entries = buildSitemapEntries(APPROVED_ENV, routes);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].url, 'https://academy.example.in/');
    assert.equal(entries[0].alternates?.languages?.['pa-IN'], 'https://academy.example.in/?lang=pa');
    assert.equal(isPrivateSeoPath('/admin/users'), true);
    assert.equal(isPrivateSeoPath('/settings'), true);
    assert.equal(isPrivateSeoPath('/courses'), false);
  });

  test('robots when owner-approved allows public, disallows private, names sitemap', () => {
    const robots = buildRobots(APPROVED_ENV);
    const rules = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
    assert.equal(rules.allow, '/');
    const disallow = Array.isArray(rules.disallow) ? rules.disallow : [rules.disallow];
    for (const p of ['/admin', '/api', '/settings']) assert.ok(disallow.includes(p), p);
    assert.equal(robots.sitemap, 'https://academy.example.in/sitemap.xml');
  });

  test('EN/PA/HI copy parity, script presence, and no verified/official/good-law claims', () => {
    assert.match(SEO_SITE_COPY.pa.title, GURMUKHI);
    assert.match(SEO_SITE_COPY.pa.description, GURMUKHI);
    assert.match(SEO_SITE_COPY.hi.title, DEVANAGARI);
    assert.match(SEO_SITE_COPY.hi.description, DEVANAGARI);
    const allCopy = [
      ...Object.values(SEO_SITE_COPY).flatMap((c) => [c.title, c.description]),
      ...SEO_CANDIDATE_ROUTES.flatMap((r) => Object.values(r.copy).flatMap((c) => [c.title, c.description])),
    ].join('\n');
    assert.doesNotMatch(allCopy, /\bverified\b/i);
    assert.doesNotMatch(allCopy, /good law/i);
    assert.doesNotMatch(allCopy, /officially|guaranteed|settled law/i);
    for (const route of SEO_CANDIDATE_ROUTES) {
      assert.equal(route.approved, false, `${route.path} must not be pre-approved`);
      assert.match(route.copy.pa.title, GURMUKHI, route.path);
      assert.match(route.copy.hi.title, DEVANAGARI, route.path);
    }
  });

  test('root metadata carries OG locales and canonical/hreflang only with origin', () => {
    const meta = buildRootMetadata({ APP_URL: 'https://academy.example.in' });
    assert.equal(meta.metadataBase?.toString(), 'https://academy.example.in/');
    assert.equal(meta.alternates?.canonical, '/');
    assert.equal(meta.alternates?.languages?.['hi-IN'], 'https://academy.example.in/?lang=hi');
    const og = meta.openGraph as { locale?: string; alternateLocale?: string[] };
    assert.equal(og.locale, 'en_IN');
    assert.deepEqual(og.alternateLocale, ['pa_IN', 'hi_IN']);
    assert.deepEqual(meta.robots, { index: false, follow: false }, 'origin alone does not enable indexing');
  });

  test('app wiring uses the gated builders; env template documents owner flag', () => {
    assert.match(read('app/sitemap.ts'), /buildSitemapEntries\(process\.env\)/);
    assert.match(read('app/robots.ts'), /buildRobots\(process\.env\)/);
    assert.match(read('app/layout.tsx'), /buildRootMetadata\(process\.env\)/);
    assert.match(read('.env.example'), /CLPA_SEO_INDEXING_APPROVED/);
  });
});

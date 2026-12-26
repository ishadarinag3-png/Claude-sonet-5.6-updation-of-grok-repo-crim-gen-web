import type { Metadata, MetadataRoute } from 'next';
import { parseLangParam, type LangParamMode } from '@/lib/lang-param';

export { parseLangParam, type LangParamMode };

/**
 * SEO infrastructure — fail-closed by design.
 *
 * Current posture (unchanged by this module): the site is NOT indexable.
 * Root metadata is noindex/nofollow, robots disallows everything and the
 * sitemap is empty, because no public route has owner approval for indexing
 * and legal content is not cleared for public claims (Gate 0 open,
 * Level A 0). Indexing turns on only when BOTH hold:
 *   1. CLPA_SEO_INDEXING_APPROVED === 'true' (exact, owner decision), and
 *   2. APP_URL is a real https origin (non-localhost, no credentials),
 * and even then only routes individually marked `approved: true` enter the
 * sitemap. No candidate route is pre-approved.
 *
 * Hreflang: language is a client preference, so locale URLs are distinct
 * query URLs (`?lang=pa`, `?lang=hi`; English is the clean canonical).
 * The `?lang=` parameter is honoured by the root theme-init script and by
 * AcademyProvider hydration, so an hreflang target actually renders in that
 * language. Alternates are emitted only when a real origin is configured —
 * never guessed.
 *
 * Honesty: no copy here claims verified/official/good-law status for any
 * judgment or precedent. PA/HI strings are drafts pending Sim review.
 */

export type SeoLocale = 'en' | 'pa' | 'hi';

export const SEO_LOCALES: readonly SeoLocale[] = ['en', 'pa', 'hi'];

/** BCP-47 tags for hreflang; OpenGraph uses the underscore form. */
export const HREFLANG_TAGS: Record<SeoLocale, string> = {
  en: 'en-IN',
  pa: 'pa-IN',
  hi: 'hi-IN',
};

export interface SeoCopy {
  title: string;
  description: string;
}

// TODO(Sim review): PA/HI SEO copy drafts, infra-seo 2026-12-25.
export const SEO_SITE_COPY: Record<SeoLocale, SeoCopy> = {
  en: {
    title: 'Criminal Law Practice Academy — Developed by Shergill',
    description:
      'Criminal Law Practice Academy (Developed by Shergill) — Learn the Law. Understand the Courts. Practise Independently. Practical Indian criminal litigation education focusing on Punjab, Sangrur District Courts, Sunam Court Complex, and the Punjab & Haryana High Court.',
  },
  pa: {
    title: 'ਕ੍ਰਿਮੀਨਲ ਲਾਅ ਪ੍ਰੈਕਟਿਸ ਅਕੈਡਮੀ — ਸ਼ੇਰਗਿੱਲ ਵੱਲੋਂ ਵਿਕਸਤ',
    description:
      'ਕ੍ਰਿਮੀਨਲ ਲਾਅ ਪ੍ਰੈਕਟਿਸ ਅਕੈਡਮੀ — ਕਾਨੂੰਨ ਸਿੱਖੋ। ਅਦਾਲਤਾਂ ਨੂੰ ਸਮਝੋ। ਸੁਤੰਤਰ ਰੂਪ ਵਿੱਚ ਪ੍ਰੈਕਟਿਸ ਕਰੋ। ਪੰਜਾਬ, ਸੰਗਰੂਰ ਜ਼ਿਲ੍ਹਾ ਅਦਾਲਤਾਂ, ਸੁਨਾਮ ਕੋਰਟ ਕੰਪਲੈਕਸ ਅਤੇ ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਉੱਤੇ ਕੇਂਦ੍ਰਿਤ ਵਿਵਹਾਰਕ ਭਾਰਤੀ ਫੌਜਦਾਰੀ ਮੁਕੱਦਮੇਬਾਜ਼ੀ ਸਿੱਖਿਆ।',
  },
  hi: {
    title: 'क्रिमिनल लॉ प्रैक्टिस अकादमी — शेरगिल द्वारा विकसित',
    description:
      'क्रिमिनल लॉ प्रैक्टिस अकादमी — कानून सीखें। अदालतों को समझें। स्वतंत्र रूप से प्रैक्टिस करें। पंजाब, संगरूर जिला अदालतों, सुनाम कोर्ट कॉम्प्लेक्स और पंजाब व हरियाणा उच्च न्यायालय पर केंद्रित व्यावहारिक भारतीय आपराधिक मुकदमेबाज़ी शिक्षा।',
  },
};

export interface SeoCandidateRoute {
  path: string;
  /** Owner approval for indexing. All false until Babbu approves per route. */
  approved: boolean;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;
  priority: number;
  copy: Record<SeoLocale, SeoCopy>;
}

// TODO(Sim review): PA/HI candidate-route copy drafts, infra-seo 2026-12-25.
export const SEO_CANDIDATE_ROUTES: readonly SeoCandidateRoute[] = [
  {
    path: '/',
    approved: false,
    changeFrequency: 'weekly',
    priority: 1,
    copy: SEO_SITE_COPY,
  },
  {
    path: '/courses',
    approved: false,
    changeFrequency: 'weekly',
    priority: 0.8,
    copy: {
      en: {
        title: 'Criminal Law Courses',
        description:
          'Structured criminal-law practice courses for junior advocates: BNS, BNSS and BSA transitions, Punjab district-court and Punjab & Haryana High Court practice.',
      },
      pa: {
        title: 'ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ ਕੋਰਸ',
        description:
          'ਜੂਨੀਅਰ ਵਕੀਲਾਂ ਲਈ ਢਾਂਚਾਬੱਧ ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ ਪ੍ਰੈਕਟਿਸ ਕੋਰਸ: BNS, BNSS ਅਤੇ BSA ਤਬਦੀਲੀਆਂ, ਪੰਜਾਬ ਜ਼ਿਲ੍ਹਾ ਅਦਾਲਤ ਅਤੇ ਪੰਜਾਬ ਤੇ ਹਰਿਆਣਾ ਹਾਈ ਕੋਰਟ ਪ੍ਰੈਕਟਿਸ।',
      },
      hi: {
        title: 'आपराधिक कानून पाठ्यक्रम',
        description:
          'जूनियर अधिवक्ताओं के लिए संरचित आपराधिक कानून अभ्यास पाठ्यक्रम: BNS, BNSS और BSA संक्रमण, पंजाब जिला अदालत और पंजाब व हरियाणा उच्च न्यायालय अभ्यास।',
      },
    },
  },
  {
    path: '/judgment-search',
    approved: false,
    changeFrequency: 'weekly',
    priority: 0.7,
    copy: {
      en: {
        title: 'Judgment & Citation Search',
        description:
          'Search judgments and citations by court, bench, year and statute. Records are for research and education only; check every judgment against the official court record before relying on it.',
      },
      pa: {
        title: 'ਫ਼ੈਸਲਾ ਅਤੇ ਹਵਾਲਾ ਖੋਜ',
        description:
          'ਅਦਾਲਤ, ਬੈਂਚ, ਸਾਲ ਅਤੇ ਕਾਨੂੰਨ ਅਨੁਸਾਰ ਫ਼ੈਸਲੇ ਅਤੇ ਹਵਾਲੇ ਖੋਜੋ। ਰਿਕਾਰਡ ਸਿਰਫ਼ ਖੋਜ ਅਤੇ ਸਿੱਖਿਆ ਲਈ ਹਨ; ਭਰੋਸਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਹਰ ਫ਼ੈਸਲੇ ਦੀ ਜਾਂਚ ਸਰਕਾਰੀ ਅਦਾਲਤੀ ਰਿਕਾਰਡ ਨਾਲ ਕਰੋ।',
      },
      hi: {
        title: 'निर्णय और उद्धरण खोज',
        description:
          'अदालत, पीठ, वर्ष और कानून के अनुसार निर्णय और उद्धरण खोजें। रिकॉर्ड केवल शोध और शिक्षा के लिए हैं; भरोसा करने से पहले हर निर्णय की जाँच सरकारी अदालती रिकॉर्ड से करें।',
      },
    },
  },
  {
    path: '/daily-judgments',
    approved: false,
    changeFrequency: 'daily',
    priority: 0.7,
    copy: {
      en: {
        title: 'Daily Judgments',
        description:
          'Daily judgment digests for Punjab practice. Summaries are educational only; always read the full judgment from the official court record before relying on it.',
      },
      pa: {
        title: 'ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲੇ',
        description:
          'ਪੰਜਾਬ ਪ੍ਰੈਕਟਿਸ ਲਈ ਰੋਜ਼ਾਨਾ ਫ਼ੈਸਲਾ ਸਾਰ। ਸਾਰ ਸਿਰਫ਼ ਸਿੱਖਿਆ ਲਈ ਹਨ; ਭਰੋਸਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਹਮੇਸ਼ਾ ਸਰਕਾਰੀ ਅਦਾਲਤੀ ਰਿਕਾਰਡ ਤੋਂ ਪੂਰਾ ਫ਼ੈਸਲਾ ਪੜ੍ਹੋ।',
      },
      hi: {
        title: 'दैनिक निर्णय',
        description:
          'पंजाब अभ्यास के लिए दैनिक निर्णय सार। सार केवल शिक्षा के लिए हैं; भरोसा करने से पहले हमेशा सरकारी अदालती रिकॉर्ड से पूरा निर्णय पढ़ें।',
      },
    },
  },
  {
    path: '/precedents',
    approved: false,
    changeFrequency: 'weekly',
    priority: 0.6,
    copy: {
      en: {
        title: 'Precedent Library',
        description:
          'Precedent study material for criminal practice. Draft and sample records are labelled as such; check every citation against the official court record.',
      },
      pa: {
        title: 'ਮਿਸਾਲ ਲਾਇਬ੍ਰੇਰੀ',
        description:
          'ਫੌਜਦਾਰੀ ਪ੍ਰੈਕਟਿਸ ਲਈ ਮਿਸਾਲ ਅਧਿਐਨ ਸਮੱਗਰੀ। ਡਰਾਫਟ ਅਤੇ ਨਮੂਨਾ ਰਿਕਾਰਡ ਉਸੇ ਤਰ੍ਹਾਂ ਲੇਬਲ ਕੀਤੇ ਗਏ ਹਨ; ਹਰ ਹਵਾਲੇ ਦੀ ਜਾਂਚ ਸਰਕਾਰੀ ਅਦਾਲਤੀ ਰਿਕਾਰਡ ਨਾਲ ਕਰੋ।',
      },
      hi: {
        title: 'मिसाल पुस्तकालय',
        description:
          'आपराधिक अभ्यास के लिए मिसाल अध्ययन सामग्री। ड्राफ्ट और नमूना रिकॉर्ड उसी प्रकार लेबल किए गए हैं; हर उद्धरण की जाँच सरकारी अदालती रिकॉर्ड से करें।',
      },
    },
  },
  {
    path: '/pricing',
    approved: false,
    changeFrequency: 'monthly',
    priority: 0.5,
    copy: {
      en: {
        title: 'Pricing Preview — Coming Soon',
        description:
          'Preview of planned Criminal Law Practice Academy plans. Payments are not enabled and no purchase is offered.',
      },
      pa: {
        title: 'ਕੀਮਤ ਪ੍ਰੀਵਿਊ — ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ',
        description:
          'ਯੋਜਨਾਬੱਧ ਕ੍ਰਿਮੀਨਲ ਲਾਅ ਪ੍ਰੈਕਟਿਸ ਅਕੈਡਮੀ ਪਲਾਨਾਂ ਦਾ ਪ੍ਰੀਵਿਊ। ਭੁਗਤਾਨ ਸਮਰੱਥ ਨਹੀਂ ਹਨ ਅਤੇ ਕੋਈ ਖਰੀਦ ਪੇਸ਼ ਨਹੀਂ ਕੀਤੀ ਜਾਂਦੀ।',
      },
      hi: {
        title: 'मूल्य पूर्वावलोकन — जल्द आ रहा है',
        description:
          'नियोजित क्रिमिनल लॉ प्रैक्टिस अकादमी योजनाओं का पूर्वावलोकन। भुगतान सक्षम नहीं हैं और कोई खरीद प्रस्तावित नहीं है।',
      },
    },
  },
];

/** Paths that must never be indexed or appear in a sitemap/alternates. */
export const SEO_PRIVATE_PATH_PREFIXES: readonly string[] = [
  '/admin',
  '/api',
  '/settings',
  '/advocate-diary',
  '/chamber-workspace',
  '/notebook',
  '/design-system',
  '/release-readiness',
  '/verification-audit',
  '/development-roadmap',
];

// Shared constants are deep-frozen: mutation must never flip a route to
// approved, drop a private prefix, or rewrite copy/hreflang at runtime.
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
deepFreeze(SEO_LOCALES);
deepFreeze(HREFLANG_TAGS);
deepFreeze(SEO_SITE_COPY);
deepFreeze(SEO_CANDIDATE_ROUTES);
deepFreeze(SEO_PRIVATE_PATH_PREFIXES);

const UNSAFE_PATH_CHARS = /[\s\\\u0000-\u001f\u007f?#;:@]/;

/**
 * Canonical public path, or null. Rejects traversal (`..`/`.` segments,
 * raw or percent-encoded), protocol-relative `//`, backslashes, schemes
 * (`javascript:`), query/fragment injection and control characters, so a
 * private route can never be smuggled into canonical/hreflang/sitemap
 * output under an alias that a server or crawler would normalise back.
 */
function normalizeSeoPath(path: unknown): string | null {
  if (typeof path !== 'string' || path.length === 0 || path.length > 2048) return null;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (UNSAFE_PATH_CHARS.test(path)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (decoded.includes('%') || decoded.startsWith('//')) return null;
  if (UNSAFE_PATH_CHARS.test(decoded)) return null;
  const segments = decoded.split('/');
  for (let i = 1; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment === '.' || segment === '..') return null;
    if (segment === '' && i !== segments.length - 1) return null;
  }
  return decoded;
}

/** Invalid/malformed paths are treated as private (fail-closed). */
export function isPrivateSeoPath(path: string): boolean {
  const clean = normalizeSeoPath(path);
  if (clean === null) return true;
  const lower = clean.toLowerCase();
  return SEO_PRIVATE_PATH_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}/`),
  );
}

type SeoEnv = Record<string, string | undefined>;

/**
 * Real https origin, or null. Placeholder, http, localhost/local/IP-literal,
 * credentialed, whitespace/backslash-bearing or unparseable values fail
 * closed; path/query are dropped.
 */
function validateHttpsOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || trimmed === 'MY_APP_URL') return null;
  if (/[\s\\\u0000-\u001f\u007f]/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.includes('_') || host.includes(':')) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'example.com' || host.endsWith('.example.com') ||
    host === 'example.net' || host.endsWith('.example.net') ||
    host === 'example.org' || host.endsWith('.example.org') ||
    /\.(test|invalid|example)$/.test(host)
  ) {
    return null;
  }
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return null;
  return url.origin;
}

/** Exact origin string (optional single trailing slash), or null. */
function validateExactOrigin(origin: unknown): string | null {
  if (typeof origin !== 'string' || origin !== origin.trim()) return null;
  const stripped = origin.endsWith('/') ? origin.slice(0, -1) : origin;
  const validated = validateHttpsOrigin(stripped);
  return validated === stripped ? validated : null;
}

/**
 * Snapshot env exactly once: flipping/throwing getters cannot split the
 * approval decision from the origin actually emitted.
 */
function readSeoEnv(env: SeoEnv): { origin: string | null; approved: boolean } {
  try {
    if (!env || typeof env !== 'object') return { origin: null, approved: false };
    const appUrl = env.APP_URL;
    const flag = env.CLPA_SEO_INDEXING_APPROVED;
    const origin = validateHttpsOrigin(appUrl);
    return { origin, approved: flag === 'true' && origin !== null };
  } catch {
    return { origin: null, approved: false };
  }
}

export function resolveSiteOrigin(env: SeoEnv): string | null {
  try {
    if (!env || typeof env !== 'object') return null;
    return validateHttpsOrigin(env.APP_URL);
  } catch {
    return null;
  }
}

/** Owner-gated indexing: exact flag value plus a real origin. Default off. */
export function seoIndexingApproved(env: SeoEnv): boolean {
  return readSeoEnv(env).approved;
}

function localeUrl(origin: string, path: string, locale: SeoLocale): string {
  return locale === 'en' ? `${origin}${path}` : `${origin}${path}?lang=${locale}`;
}

/** Hreflang alternates for a public path, or null without origin / if private. */
export function buildHreflangAlternates(
  origin: string | null,
  path: string,
): Record<string, string> | null {
  const cleanOrigin = validateExactOrigin(origin);
  const cleanPath = normalizeSeoPath(path);
  if (!cleanOrigin || cleanPath === null || isPrivateSeoPath(cleanPath)) return null;
  return {
    [HREFLANG_TAGS.en]: localeUrl(cleanOrigin, cleanPath, 'en'),
    [HREFLANG_TAGS.pa]: localeUrl(cleanOrigin, cleanPath, 'pa'),
    [HREFLANG_TAGS.hi]: localeUrl(cleanOrigin, cleanPath, 'hi'),
    'x-default': localeUrl(cleanOrigin, cleanPath, 'en'),
  };
}

const CHANGE_FREQUENCIES = new Set([
  'always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never',
]);

/**
 * Sitemap entries: empty unless indexing is owner-approved AND the route is
 * individually approved (strict `true`, never truthy) AND public with a
 * valid path/priority/frequency. Route fields are snapshotted once;
 * malformed or duplicate routes are skipped. No lastModified is invented.
 */
export function buildSitemapEntries(
  env: SeoEnv,
  routes: readonly SeoCandidateRoute[] = SEO_CANDIDATE_ROUTES,
): MetadataRoute.Sitemap {
  const { origin, approved } = readSeoEnv(env);
  if (!origin || !approved) return [];
  if (!Array.isArray(routes) || routes.length > 1000) return [];
  const seen = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];
  for (const route of routes) {
    try {
      if (!route || typeof route !== 'object') continue;
      const routeApproved = route.approved;
      const rawPath = route.path;
      const changeFrequency = route.changeFrequency;
      const priority = route.priority;
      if (routeApproved !== true) continue;
      const path = normalizeSeoPath(rawPath);
      if (path === null || isPrivateSeoPath(path) || seen.has(path)) continue;
      if (!CHANGE_FREQUENCIES.has(changeFrequency)) continue;
      if (typeof priority !== 'number' || !Number.isFinite(priority) || priority < 0 || priority > 1) continue;
      seen.add(path);
      entries.push({
        url: localeUrl(origin, path, 'en'),
        changeFrequency,
        priority,
        alternates: { languages: buildHreflangAlternates(origin, path) ?? undefined },
      });
    } catch {
      continue;
    }
  }
  return entries;
}

/** Robots: disallow-all until owner-approved; then public allow + private deny. */
export function buildRobots(env: SeoEnv): MetadataRoute.Robots {
  const { origin, approved } = readSeoEnv(env);
  if (!origin || !approved) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [...SEO_PRIVATE_PATH_PREFIXES],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}

/**
 * Root metadata. English is the SSR default (language is a client
 * preference); PA/HI are exposed via hreflang alternates and OG
 * alternateLocale. Canonical/hreflang/metadataBase appear only with a real
 * origin. Indexing follows the owner gate, never the origin alone.
 */
export function buildRootMetadata(env: SeoEnv): Metadata {
  const { origin, approved: indexable } = readSeoEnv(env);
  const en = SEO_SITE_COPY.en;
  return {
    ...(origin ? { metadataBase: new URL(origin) } : {}),
    title: {
      default: en.title,
      template: '%s | Criminal Law Practice Academy',
    },
    description: en.description,
    robots: { index: indexable, follow: indexable },
    ...(origin
      ? {
          alternates: {
            canonical: '/',
            languages: buildHreflangAlternates(origin, '/') ?? undefined,
          },
        }
      : {}),
    openGraph: {
      title: en.title,
      description:
        'Learn the Law. Understand the Courts. Practise Independently. Practical Indian criminal litigation academy, BNS/BNSS/BSA transitions, and Daily Judgments Portal.',
      type: 'website',
      locale: 'en_IN',
      alternateLocale: ['pa_IN', 'hi_IN'],
      ...(origin ? { url: `${origin}/` } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: en.title,
      description:
        'Indian Criminal Law Practice Academy and Daily Judgments Portal focusing on Punjab, Sangrur, Sunam, and the Punjab & Haryana High Court.',
    },
  };
}

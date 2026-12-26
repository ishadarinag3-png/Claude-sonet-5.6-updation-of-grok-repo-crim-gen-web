/**
 * `?lang=` locale parameter parsing. Kept in its own tiny module so client
 * components (AcademyProvider) do not pull the SEO copy tables in lib/seo.ts
 * into every route bundle.
 */
export type LangParamMode = 'en' | 'pa' | 'hi' | 'bilingual';

/**
 * Parse a supported `?lang=` mode from a query string; null otherwise.
 * Fail-closed: non-string/oversized input and duplicate `lang` parameters
 * (ambiguous across parsers — first-vs-last wins) never widen to a locale.
 */
export function parseLangParam(search: string): LangParamMode | null {
  try {
    if (typeof search !== 'string' || search.length > 4096) return null;
    const query = search.startsWith('?') ? search.slice(1) : search;
    if (query.startsWith('?') || query.includes('#')) return null;
    const values = new URLSearchParams(query).getAll('lang');
    if (values.length !== 1) return null;
    const value = values[0];
    return value === 'en' || value === 'pa' || value === 'hi' || value === 'bilingual'
      ? value
      : null;
  } catch {
    return null;
  }
}

/**
 * `?lang=` locale parameter parsing. Kept in its own tiny module so client
 * components (AcademyProvider) do not pull the SEO copy tables in lib/seo.ts
 * into every route bundle.
 */
export type LangParamMode = 'en' | 'pa' | 'hi' | 'bilingual';

/** Parse a supported `?lang=` mode from a query string; null otherwise. */
export function parseLangParam(search: string): LangParamMode | null {
  try {
    const value = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('lang');
    return value === 'en' || value === 'pa' || value === 'hi' || value === 'bilingual'
      ? value
      : null;
  } catch {
    return null;
  }
}

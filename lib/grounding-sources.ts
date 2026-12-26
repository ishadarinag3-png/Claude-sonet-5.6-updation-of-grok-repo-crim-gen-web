/**
 * Sanitisation of provider-returned grounding chunks (e.g. Gemini
 * googleSearch groundingMetadata.groundingChunks).
 *
 * These references come from the AI provider, not from any check this
 * platform performs: nothing here fetches the URL or verifies that the
 * source supports the report. Callers must describe them as
 * provider-returned references, never as verified sources.
 */

export interface GroundingSource {
  title: string;
  url: string;
}

export const MAX_GROUNDING_SOURCES = 50;
export const MAX_GROUNDING_TITLE_LENGTH = 300;
export const MAX_GROUNDING_URL_LENGTH = 2048;

function cleanTitle(raw: unknown, fallbackUrl: string): string {
  if (typeof raw === 'string') {
    const collapsed = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (collapsed) {
      return collapsed.slice(0, MAX_GROUNDING_TITLE_LENGTH);
    }
  }
  return fallbackUrl.slice(0, MAX_GROUNDING_TITLE_LENGTH);
}

/**
 * Turn raw provider grounding chunks into clean { title, url } sources.
 * Only http/https URLs survive; embedded credentials and fragments are
 * stripped, oversized/invalid entries dropped, duplicates removed by
 * normalised URL, and count/title length capped.
 */
export function extractGroundingSources(rawChunks: unknown): GroundingSource[] {
  if (!Array.isArray(rawChunks)) {
    return [];
  }

  const sources: GroundingSource[] = [];
  const seen = new Set<string>();

  for (const chunk of rawChunks) {
    if (sources.length >= MAX_GROUNDING_SOURCES) {
      break;
    }
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } } | null)?.web;
    const uri = web?.uri;
    if (typeof uri !== 'string' || uri.length === 0 || uri.length > MAX_GROUNDING_URL_LENGTH) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(uri);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      continue;
    }

    // Never echo credentials the provider embedded in the URI, and treat
    // fragment-only differences as the same source.
    parsed.username = '';
    parsed.password = '';
    parsed.hash = '';

    const url = parsed.href;
    if (url.length > MAX_GROUNDING_URL_LENGTH || seen.has(url)) {
      continue;
    }
    seen.add(url);
    sources.push({ title: cleanTitle(web?.title, url), url });
  }

  return sources;
}

/** Honest progress-step wording: received from the provider, not verified. */
export function groundingSourcesStep(count: number): string {
  const noun = count === 1 ? 'source reference' : 'source references';
  return `Received ${count} provider-returned ${noun} (not independently verified)`;
}

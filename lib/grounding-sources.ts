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
/** Provider chunks scanned at most; later entries are never chased. */
export const MAX_GROUNDING_CHUNKS_SCANNED = 1_000;

function cleanTitle(raw: unknown, fallbackUrl: string): string {
  if (typeof raw === 'string') {
    const collapsed = raw
      // Control chars, bidi overrides/isolates, zero-width space,
      // BOM and soft hyphen: title-spoofing characters a provider
      // must not smuggle into displayed source references. ZWJ/ZWNJ
      // are kept — they are significant in Gurmukhi/Devanagari.
      .replace(/[\u0000-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069\ufeff\u00ad]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (collapsed) {
      return truncate(collapsed, MAX_GROUNDING_TITLE_LENGTH);
    }
  }
  return truncate(fallbackUrl, MAX_GROUNDING_TITLE_LENGTH);
}

/** Truncate without leaving a lone high surrogate at the cut. */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Turn raw provider grounding chunks into clean { title, url } sources.
 * Only http/https URLs survive; embedded credentials and fragments are
 * stripped, oversized/invalid entries dropped, duplicates removed by
 * normalised URL, and count/title length capped. Malformed entries —
 * including throwing getters — are skipped, never thrown, and the
 * scan is bounded. Declared verified/grounded flags on a chunk are
 * never read: these remain provider-returned references.
 */
export function extractGroundingSources(rawChunks: unknown): GroundingSource[] {
  if (!Array.isArray(rawChunks)) {
    return [];
  }

  const sources: GroundingSource[] = [];
  const seen = new Set<string>();

  let scanned = 0;
  for (const chunk of rawChunks) {
    if (sources.length >= MAX_GROUNDING_SOURCES) {
      break;
    }
    scanned += 1;
    if (scanned > MAX_GROUNDING_CHUNKS_SCANNED) {
      break;
    }
    try {
      const web = isRecord(chunk) ? chunk.web : undefined;
      if (!isRecord(web)) continue;
      const uri = web.uri;
      const title = web.title;
      if (typeof uri !== 'string' || uri.length === 0 || uri.length > MAX_GROUNDING_URL_LENGTH) {
        continue;
      }
      // The URL parser silently strips whitespace/control characters;
      // a URI containing them is smuggled, not normalised.
      if (/[\u0000-\u0020\u007f]/.test(uri)) {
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
      sources.push(Object.freeze({ title: cleanTitle(title, url), url }));
    } catch {
      // Throwing getter / hostile chunk: skip it, keep the rest.
      continue;
    }
  }

  return Object.freeze(sources) as GroundingSource[];
}

/** Honest progress-step wording: received from the provider, not verified. */
export function groundingSourcesStep(count: number): string {
  // Bogus counts (NaN/Infinity/negative/fractional/non-number) are
  // reported as zero received, never printed as a received count.
  const safe =
    typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
      ? count
      : 0;
  const noun = safe === 1 ? 'source reference' : 'source references';
  return `Received ${safe} provider-returned ${noun} (not independently verified)`;
}

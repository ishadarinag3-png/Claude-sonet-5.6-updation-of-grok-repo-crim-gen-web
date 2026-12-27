/**
 * Safe URL-fragment decoding for in-page deep links.
 *
 * `window.location.hash` is attacker/typo-controlled input: a malformed
 * percent-escape ('#%', '#%zz', truncated UTF-8) makes decodeURIComponent
 * throw URIError. Callers resolving a hash to an element id must never
 * throw; on malformed encoding fall back to the raw fragment (matching
 * browser fragment matching, and inert because the result is only ever
 * passed to getElementById). Empty, non-string or oversized fragments
 * fail closed to null (no target).
 */

const MAX_HASH_LENGTH = 512;

export function decodeHashTargetId(hash: unknown): string | null {
  if (typeof hash !== 'string') return null;
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw.length === 0 || raw.length > MAX_HASH_LENGTH) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return raw;
  }
}

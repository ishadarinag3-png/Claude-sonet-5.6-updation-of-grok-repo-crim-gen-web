/**
 * Chunk offset conversion — pilot schema v2 invariant:
 *
 *   chunk.text === canonical_text[char_start:char_end]
 *
 * Offsets are Unicode CODE POINTS (Python str / SQLite substr semantics),
 * half-open [start, end). They are NOT UTF-8 bytes, NOT UTF-16 code units
 * (JavaScript String.length / slice indices) and NOT grapheme clusters.
 * BMP text (incl. Gurmukhi, Devanagari, combining marks, ZWJ/ZWNJ) is
 * 1 code point = 1 UTF-16 unit; astral characters (most emoji) are
 * 1 code point = 2 UTF-16 units (a surrogate pair), so JS consumers must
 * convert before slicing. Offsets are never snapped to grapheme
 * boundaries and text is never normalised here: either would break the
 * slice-equality invariant against the stored canonical text.
 *
 * Pure module: no Next/Firebase/env imports, safe for unit tests and
 * for client-side highlight rendering.
 */


// --- Fail-closed snapshot helpers (infra-searchidx2) ---
// Boundary inputs may be caller-/storage-controlled: read each field
// once, own properties only, and treat a throwing getter as invalid
// rather than crashing or trusting a second, flipped read.
function ownSnapshot(record: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return null;
  try {
    const source = record as Record<string, unknown>;
    const snapshot: Record<string, unknown> = {};
    for (const key of keys) {
      snapshot[key] = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
    }
    return snapshot;
  } catch {
    return null;
  }
}

const MAX_HIGHLIGHT_PASSAGE_CHARS = 200000;
const MAX_HIGHLIGHT_TERMS = 64;
const MAX_HIGHLIGHT_TERM_CHARS = 256;

export function codePointLength(text: string): number {
  if (typeof text !== 'string') return 0;
  let n = 0;
  for (const _ch of text) n += 1;
  return n;
}

/**
 * A lone surrogate cannot occur in canonical text extracted to UTF-8
 * (Python/SQLite); its presence means corruption or a wrong source.
 * Such text is rejected by chunk validation rather than highlighted.
 */
export function hasLoneSurrogate(text: string): boolean {
  if (typeof text !== 'string') return true;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0xd800 && cp <= 0xdfff) return true;
  }
  return false;
}

function isValidOffsetValue(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

/**
 * Convert a code-point offset into a JS UTF-16 index.
 * Returns null (never clamps/floors/coerces) for non-integer, negative
 * or out-of-range offsets. Offset === codePointLength is valid and
 * returns text.length (end position).
 */
export function codePointOffsetToUtf16Index(
  text: string,
  codePointOffset: number
): number | null {
  if (typeof text !== 'string') return null;
  if (!isValidOffsetValue(codePointOffset) || codePointOffset < 0) return null;
  if (codePointOffset === 0) return 0;
  let cp = 0;
  let utf16 = 0;
  for (const ch of text) {
    cp += 1;
    utf16 += ch.length; // 1 BMP/lone surrogate, 2 astral
    if (cp === codePointOffset) return utf16;
  }
  return null; // beyond end
}

/** Slice by code-point offsets; null on any invalid range. Empty range yields ''. */
export function sliceByCodePointOffsets(
  text: string,
  startCp: number,
  endCp: number
): string | null {
  if (typeof text !== 'string') return null;
  if (!isValidOffsetValue(startCp) || !isValidOffsetValue(endCp)) return null;
  if (startCp < 0 || endCp < startCp) return null;
  const start16 = codePointOffsetToUtf16Index(text, startCp);
  const end16 = codePointOffsetToUtf16Index(text, endCp);
  if (start16 === null || end16 === null) return null;
  return text.slice(start16, end16);
}

export type ChunkValidation =
  | { ok: true; utf16Start: number; utf16End: number }
  | {
      ok: false;
      code:
        | 'OFFSET_NOT_A_NUMBER'
        | 'NON_INTEGER_OFFSET'
        | 'NEGATIVE_OFFSET'
        | 'EMPTY_OR_REVERSED_RANGE'
        | 'OFFSET_OUT_OF_RANGE'
        | 'TEXT_NOT_A_STRING'
        | 'LONE_SURROGATE'
        | 'TEXT_MISMATCH';
    };

/**
 * Validate a stored chunk against its canonical text. Boundary data
 * (DB/JSON) is treated as unknown: no coercion, no repair. A stored
 * chunk must be non-empty. Error results carry no judgment text.
 * On success, utf16Start/utf16End index into the canonical string.
 */
export function verifyChunkAgainstCanonical(
  canonicalText: string,
  chunk: { text: unknown; char_start: unknown; char_end: unknown }
): ChunkValidation {
  const snap = ownSnapshot(chunk, ['text', 'char_start', 'char_end']);
  if (!snap || typeof canonicalText !== 'string') {
    return { ok: false, code: 'TEXT_NOT_A_STRING' };
  }
  const start = snap.char_start;
  const end = snap.char_end;
  const chunkText = snap.text;
  if (typeof start !== 'number' || typeof end !== 'number') {
    return { ok: false, code: 'OFFSET_NOT_A_NUMBER' };
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    return { ok: false, code: 'NON_INTEGER_OFFSET' };
  }
  if (start < 0 || end < 0) return { ok: false, code: 'NEGATIVE_OFFSET' };
  if (start >= end) return { ok: false, code: 'EMPTY_OR_REVERSED_RANGE' };
  if (typeof chunkText !== 'string') return { ok: false, code: 'TEXT_NOT_A_STRING' };
  if (hasLoneSurrogate(canonicalText) || hasLoneSurrogate(chunkText)) {
    return { ok: false, code: 'LONE_SURROGATE' };
  }
  const utf16Start = codePointOffsetToUtf16Index(canonicalText, start);
  const utf16End = codePointOffsetToUtf16Index(canonicalText, end);
  if (utf16Start === null || utf16End === null) {
    return { ok: false, code: 'OFFSET_OUT_OF_RANGE' };
  }
  if (canonicalText.slice(utf16Start, utf16End) !== chunkText) {
    return { ok: false, code: 'TEXT_MISMATCH' };
  }
  return { ok: true, utf16Start, utf16End };
}

export interface HighlightRangeUtf16 {
  start: number; // UTF-16 index into the passage string, inclusive
  end: number; // UTF-16 index, exclusive
}

/**
 * Find the first query-term occurrence in a chunk passage and return it
 * as UTF-16 indices for JS slicing. The search is done in code-point
 * space (case-folded per code point, so length-changing folds cannot
 * shift offsets) and converted at the end — the same conversion a
 * pilot-supplied code-point highlight range would need. Returns null
 * when no term occurs. Callers must only use this for chunks whose
 * offsets were verified against canonical text.
 */
export function findTermHighlightUtf16(
  passage: string,
  terms: string[]
): HighlightRangeUtf16 | null {
  if (typeof passage !== 'string' || passage.length > MAX_HIGHLIGHT_PASSAGE_CHARS) return null;
  if (!Array.isArray(terms) || terms.length > MAX_HIGHLIGHT_TERMS) return null;
  let termSnapshot: unknown[];
  try {
    termSnapshot = terms.slice();
  } catch {
    return null;
  }
  if (hasLoneSurrogate(passage)) return null;
  // Flatten case-folded code points, remembering the original cp index
  // each folded cp came from (e.g. 'İ'.toLowerCase() is 2 code points).
  const folded: string[] = [];
  const originCp: number[] = [];
  let cpIndex = 0;
  for (const ch of passage) {
    for (const f of ch.toLowerCase()) {
      folded.push(f);
      originCp.push(cpIndex);
    }
    cpIndex += 1;
  }
  const totalCp = cpIndex;

  let best: { startCp: number; endCp: number } | null = null;
  for (const term of termSnapshot) {
    if (typeof term !== 'string' || term.length > MAX_HIGHLIGHT_TERM_CHARS) continue;
    const needle = [...term.toLowerCase()];
    if (needle.length === 0) continue;
    // KMP scan: a repeated-prefix passage/term must not degrade to
    // O(passage * term) comparisons.
    const lps = new Array<number>(needle.length).fill(0);
    for (let i = 1, len = 0; i < needle.length;) {
      if (needle[i] === needle[len]) lps[i++] = ++len;
      else if (len > 0) len = lps[len - 1];
      else i += 1;
    }
    for (let i = 0, j = 0; i < folded.length;) {
      if (folded[i] === needle[j]) {
        i += 1; j += 1;
        if (j === needle.length) {
          const startCp = originCp[i - needle.length];
          const endCp = originCp[i - 1] + 1;
          if (!best || startCp < best.startCp) best = { startCp, endCp };
          break; // first occurrence of this term
        }
      } else if (j > 0) j = lps[j - 1];
      else i += 1;
    }
  }
  if (!best || best.endCp > totalCp) return null;
  const start = codePointOffsetToUtf16Index(passage, best.startCp);
  const end = codePointOffsetToUtf16Index(passage, best.endCp);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

/** Shape guard for highlight ranges arriving from the API before rendering. */
export function isValidHighlightRange(
  passage: string,
  range: unknown
): range is HighlightRangeUtf16 {
  if (typeof passage !== 'string') return false;
  const snap = ownSnapshot(range, ['start', 'end']);
  if (!snap) return false;
  const start = snap.start;
  const end = snap.end;
  return (
    isValidOffsetValue(start) &&
    isValidOffsetValue(end) &&
    start >= 0 &&
    end > start &&
    end <= passage.length &&
    // Never split a surrogate pair.
    !(start > 0 && isLowSurrogate(passage.charCodeAt(start))) &&
    !(end < passage.length && isLowSurrogate(passage.charCodeAt(end)))
  );
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  codePointLength,
  codePointOffsetToUtf16Index,
  findTermHighlightUtf16,
  hasLoneSurrogate,
  isValidHighlightRange,
  sliceByCodePointOffsets,
  verifyChunkAgainstCanonical,
} from '../../lib/chunk-offsets';

// All non-ASCII fixtures use escapes: combining marks / ZWJ / astral
// characters must not be silently altered by editors or formatters.

describe('codePointOffsetToUtf16Index', () => {
  it('astral emoji: 1 code point = 2 UTF-16 units', () => {
    const s = 'a\u{1F600}bail'; // cp len 6, utf16 len 7
    assert.equal(codePointLength(s), 6);
    assert.equal(s.length, 7);
    assert.equal(codePointOffsetToUtf16Index(s, 0), 0);
    assert.equal(codePointOffsetToUtf16Index(s, 1), 1);
    assert.equal(codePointOffsetToUtf16Index(s, 2), 3);
    assert.equal(codePointOffsetToUtf16Index(s, 6), 7);
    // "bail" is cp [2,6) -> utf16 [3,7); naive slice(2,6) would corrupt.
    assert.equal(s.slice(3, 7), 'bail');
    assert.notEqual(s.slice(2, 6), 'bail');
  });

  it('ZWJ family emoji counts code points, not graphemes', () => {
    const s = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467} bail'; // 5 cp grapheme + space + bail
    assert.equal(codePointLength(s), 10);
    assert.equal(codePointOffsetToUtf16Index(s, 6), 9);
    assert.equal(codePointOffsetToUtf16Index(s, 10), 13);
    assert.equal(sliceByCodePointOffsets(s, 6, 10), 'bail');
  });

  it('Gurmukhi combining marks: 1 cp = 1 UTF-16 unit, no grapheme snapping', () => {
    const punjabi = '\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40'; // ਪੰਜਾਬੀ, 6 cp / 3 graphemes
    assert.equal(codePointLength(punjabi), 6);
    for (let i = 0; i <= 6; i += 1) {
      assert.equal(codePointOffsetToUtf16Index(punjabi, i), i);
    }
    // Offset 1 splits base letter from tippi — allowed, never snapped.
    assert.equal(sliceByCodePointOffsets(punjabi, 0, 1), '\u0A2A');
    const s = `${punjabi} bail`;
    assert.equal(sliceByCodePointOffsets(s, 7, 11), 'bail');
  });

  it('Devanagari conjunct/nukta/matra and ZWJ/ZWNJ are BMP identity', () => {
    const ksha = '\u0915\u094D\u0937'; // क्ष
    assert.equal(codePointLength(ksha), 3);
    assert.equal(sliceByCodePointOffsets(ksha, 0, 2), '\u0915\u094D');
    assert.equal(sliceByCodePointOffsets(ksha, 2, 3), '\u0937');
    assert.equal(codePointLength('\u0915\u093C'), 2); // क़ nukta
    assert.equal(codePointLength('\u0915\u0940'), 2); // की matra
    assert.equal(codePointLength('\u0915\u094D\u200D\u0937'), 4); // ZWJ
    assert.equal(codePointLength('\u0915\u094D\u200C\u0937'), 4); // ZWNJ
    const s = '\u0928\u094D\u092F\u093E\u092F bail'; // न्याय bail
    assert.equal(sliceByCodePointOffsets(s, 6, 10), 'bail');
  });

  it('mixed Gurmukhi + astral + Devanagari', () => {
    const s = '\u0A05\u{1F600}\u0915\u094D\u0937'; // ਅ😀क्ष, cp 5, utf16 6
    assert.equal(codePointLength(s), 5);
    assert.equal(s.length, 6);
    assert.equal(codePointOffsetToUtf16Index(s, 2), 3);
    assert.equal(sliceByCodePointOffsets(s, 1, 4), '\u{1F600}\u0915\u094D');
  });

  it('rejects invalid offsets without clamping or coercion', () => {
    const s = 'abc';
    assert.equal(codePointOffsetToUtf16Index(s, -1), null);
    assert.equal(codePointOffsetToUtf16Index(s, 4), null);
    assert.equal(codePointOffsetToUtf16Index(s, 1.5), null);
    assert.equal(codePointOffsetToUtf16Index(s, NaN), null);
    assert.equal(codePointOffsetToUtf16Index(s, Infinity), null);
    assert.equal(codePointOffsetToUtf16Index(s, '1' as never), null);
    assert.equal(codePointOffsetToUtf16Index('', 0), 0);
    assert.equal(codePointOffsetToUtf16Index('', 1), null);
    assert.equal(sliceByCodePointOffsets(s, 2, 1), null);
    assert.equal(sliceByCodePointOffsets(s, 3, 3), '');
  });

  it('does not normalise: decomposed and precomposed stay distinct', () => {
    const decomposed = 'e\u0301 bail';
    assert.equal(sliceByCodePointOffsets(decomposed, 0, 2), 'e\u0301');
    assert.equal(sliceByCodePointOffsets(decomposed, 3, 7), 'bail');
  });
});

describe('verifyChunkAgainstCanonical', () => {
  const canonical = 'a\u{1F600}b'; // cp 3, utf16 4

  it('accepts exact code-point slice with UTF-16 indices', () => {
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: '\u{1F600}', char_start: 1, char_end: 2 }),
      { ok: true, utf16Start: 1, utf16End: 3 }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: canonical, char_start: 0, char_end: 3 }),
      { ok: true, utf16Start: 0, utf16End: 4 }
    );
  });

  it('rejects text mismatch, incl. UTF-16/byte offsets passed as code points', () => {
    // UTF-16 end (4) used as code-point end: out of range for cp len 3.
    assert.equal(
      verifyChunkAgainstCanonical(canonical, { text: canonical, char_start: 0, char_end: 4 }).ok,
      false
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 'a\u{1F600}', char_start: 0, char_end: 3 }),
      { ok: false, code: 'TEXT_MISMATCH' }
    );
    // Byte offsets for Gurmukhi (3 bytes/cp) exceed cp length.
    const g = '\u0A2A\u0A70\u0A1C\u0A3E\u0A2C bail'; // cp 10
    assert.equal(
      verifyChunkAgainstCanonical(g, { text: 'bail', char_start: 16, char_end: 20 }).ok,
      false
    );
  });

  it('rejects malformed ranges and types', () => {
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: '', char_start: 3, char_end: 3 }),
      { ok: false, code: 'EMPTY_OR_REVERSED_RANGE' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 'b', char_start: 2, char_end: 1 }),
      { ok: false, code: 'EMPTY_OR_REVERSED_RANGE' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 'b', char_start: -1, char_end: 2 }),
      { ok: false, code: 'NEGATIVE_OFFSET' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 'b', char_start: 0.5, char_end: 2 }),
      { ok: false, code: 'NON_INTEGER_OFFSET' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 'b', char_start: '1', char_end: 2 }),
      { ok: false, code: 'OFFSET_NOT_A_NUMBER' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: 42, char_start: 0, char_end: 1 }),
      { ok: false, code: 'TEXT_NOT_A_STRING' }
    );
  });

  it('rejects lone surrogates in canonical or chunk text', () => {
    assert.equal(hasLoneSurrogate('a\uD800b'), true);
    assert.equal(hasLoneSurrogate('\u{1F600}'), false);
    assert.deepEqual(
      verifyChunkAgainstCanonical(canonical, { text: '\uD83D', char_start: 1, char_end: 2 }),
      { ok: false, code: 'LONE_SURROGATE' }
    );
    assert.deepEqual(
      verifyChunkAgainstCanonical('a\uD800b', { text: 'a', char_start: 0, char_end: 1 }),
      { ok: false, code: 'LONE_SURROGATE' }
    );
  });
});

describe('findTermHighlightUtf16', () => {
  it('converts through astral characters before the term', () => {
    const passage = 'Fixture passage: \u{1F600} bail is the rule';
    const h = findTermHighlightUtf16(passage, ['bail']);
    assert.deepEqual(h, { start: 20, end: 24 }); // cp [19,23)
    assert.equal(passage.slice(h!.start, h!.end), 'bail');
  });

  it('Gurmukhi/Devanagari prefixes keep identity offsets', () => {
    const g = '\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40 bail';
    const hg = findTermHighlightUtf16(g, ['bail']);
    assert.equal(g.slice(hg!.start, hg!.end), 'bail');
    assert.equal(hg!.start, 7);
    const d = '\u0928\u094D\u092F\u093E\u092F bail';
    const hd = findTermHighlightUtf16(d, ['bail']);
    assert.equal(d.slice(hd!.start, hd!.end), 'bail');
    assert.equal(hd!.start, 6);
  });

  it('case-insensitive, earliest term wins, absent term is null', () => {
    const passage = 'Bail and anticipatory relief';
    const h = findTermHighlightUtf16(passage, ['anticipatory', 'bail']);
    assert.equal(passage.slice(h!.start, h!.end), 'Bail');
    assert.equal(findTermHighlightUtf16(passage, ['quashing']), null);
    assert.equal(findTermHighlightUtf16(passage, []), null);
  });
});

describe('isValidHighlightRange', () => {
  it('guards bounds and surrogate splits', () => {
    const s = 'a\u{1F600}bail';
    assert.equal(isValidHighlightRange(s, { start: 3, end: 7 }), true);
    assert.equal(isValidHighlightRange(s, { start: 2, end: 7 }), false); // splits pair
    assert.equal(isValidHighlightRange(s, { start: 0, end: 99 }), false);
    assert.equal(isValidHighlightRange(s, { start: 3, end: 3 }), false);
    assert.equal(isValidHighlightRange(s, null), false);
    assert.equal(isValidHighlightRange(s, { start: '3', end: 7 }), false);
  });
});

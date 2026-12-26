/**
 * Judgment search query infrastructure (synthetic/prototype only).
 * Boolean AND/OR/NOT, implicit AND, parentheses, "phrases",
 * term NEAR/n term proximity, prefix wildcard term*, and
 * citation:"..." exact-citation matching. No corpus is integrated
 * here and no verified/official claim is made by matching.
 *
 * Term normalisation mirrors document tokenisation (wordsOf), so a
 * punctuation-bearing term matches the words it contains in order:
 * "bail," is the term bail, "section-482" / "cr.p.c." are exact
 * adjacent-word phrases, and a trailing * prefixes the last word.
 * Words include combining marks, so Punjabi (Gurmukhi) and Hindi
 * (Devanagari) words tokenise whole on both sides. Citation
 * normalisation equates dotted and undotted letter abbreviations
 * ("S.C.R." = "SCR") but never merges digits ("1 2" is not "12").
 * A term, phrase or citation with no searchable word is a parse
 * error, never a silent empty result.
 */
export type JudgmentQueryNode =
  | { kind: 'term'; value: string; prefix: boolean }
  | { kind: 'phrase'; words: string[]; lastWordPrefix?: boolean }
  | { kind: 'proximity'; left: string; right: string; distance: number; leftPrefix?: boolean; rightPrefix?: boolean }
  | { kind: 'citation'; value: string }
  | { kind: 'and'; children: JudgmentQueryNode[] }
  | { kind: 'or'; children: JudgmentQueryNode[] }
  | { kind: 'not'; child: JudgmentQueryNode };

export interface JudgmentQueryDocument { title?: string; citation?: string; text: string }

type Tok =
  | { t: 'word'; v: string } | { t: 'phrase'; v: string } | { t: 'citation'; v: string }
  | { t: 'and' | 'or' | 'not' | 'lparen' | 'rparen' } | { t: 'near'; n: number };

const MAX_LEN = 500;
const MAX_TOKENS = 100;

function tokenize(input: string): Tok[] {
  if (typeof input !== 'string') throw new Error('INVALID_QUERY');
  // Control characters (other than whitespace) have no query meaning;
  // silently stripping them would merge terms the author separated.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input)) throw new Error('INVALID_CHARACTER');
  if (!input.trim()) throw new Error('EMPTY_QUERY');
  if (input.length > MAX_LEN) throw new Error('QUERY_TOO_LONG');
  const toks: Tok[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(') { toks.push({ t: 'lparen' }); i++; continue; }
    if (c === ')') { toks.push({ t: 'rparen' }); i++; continue; }
    if (input.slice(i, i + 9).toLowerCase() === 'citation:') {
      i += 9;
      if (input[i] !== '"') throw new Error('CITATION_MUST_BE_QUOTED');
      const end = input.indexOf('"', i + 1);
      if (end < 0) throw new Error('UNTERMINATED_QUOTE');
      const v = input.slice(i + 1, end).trim();
      if (!v) throw new Error('EMPTY_CITATION');
      if (v.includes('*')) throw new Error('INVALID_WILDCARD');
      toks.push({ t: 'citation', v }); i = end + 1; continue;
    }
    if (c === '"') {
      const end = input.indexOf('"', i + 1);
      if (end < 0) throw new Error('UNTERMINATED_QUOTE');
      const v = input.slice(i + 1, end).trim();
      if (!v) throw new Error('EMPTY_PHRASE');
      if (v.includes('*')) throw new Error('INVALID_WILDCARD');
      toks.push({ t: 'phrase', v }); i = end + 1; continue;
    }
    const m = /^[^\s()"]+/.exec(input.slice(i));
    if (!m) throw new Error('INVALID_CHARACTER');
    const raw = m[0]; i += raw.length;
    const up = raw.toUpperCase();
    if (up === 'AND') toks.push({ t: 'and' });
    else if (up === 'OR') toks.push({ t: 'or' });
    else if (up === 'NOT') toks.push({ t: 'not' });
    else if (up.startsWith('NEAR/')) {
      // Strict decimal only: NEAR/01, NEAR/+3, NEAR/3.0, NEAR/3e1 are
      // malformed, not alternate spellings of a distance.
      const nearMatch = /^NEAR\/([1-9][0-9]?)$/.exec(up);
      const n = nearMatch ? Number(nearMatch[1]) : Number.NaN;
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('INVALID_PROXIMITY');
      toks.push({ t: 'near', n });
    } else {
      // A wildcard is exactly one trailing '*'; anywhere else it was
      // previously stripped silently, widening/narrowing the term.
      if (raw.includes('*') && !/^[^*]+\*$/.test(raw)) throw new Error('INVALID_WILDCARD');
      toks.push({ t: 'word', v: raw.toLowerCase() });
    }
    if (toks.length > MAX_TOKENS) throw new Error('QUERY_TOO_COMPLEX');
  }
  if (toks.length > MAX_TOKENS) throw new Error('QUERY_TOO_COMPLEX');
  return toks;
}

export function parseJudgmentQuery(input: string): JudgmentQueryNode {
  const toks = tokenize(input);
  let pos = 0;
  const peek = () => toks[pos];

  function parseOr(): JudgmentQueryNode {
    const parts = [parseAnd()];
    while (peek()?.t === 'or') { pos++; parts.push(parseAnd()); }
    return parts.length === 1 ? parts[0] : { kind: 'or', children: parts };
  }
  function parseAnd(): JudgmentQueryNode {
    const parts = [parseUnary()];
    for (;;) {
      const t = peek()?.t;
      if (t === 'and') { pos++; parts.push(parseUnary()); }
      else if (t === 'word' || t === 'phrase' || t === 'citation' || t === 'lparen' || t === 'not') parts.push(parseUnary());
      else break;
    }
    return parts.length === 1 ? parts[0] : { kind: 'and', children: parts };
  }
  function parseUnary(): JudgmentQueryNode {
    if (peek()?.t === 'not') { pos++; return { kind: 'not', child: parseUnary() }; }
    return parsePrimary();
  }
  function parsePrimary(): JudgmentQueryNode {
    const tok = toks[pos++];
    if (!tok) throw new Error('DANGLING_OPERATOR');
    if (tok.t === 'lparen') {
      const node = parseOr();
      if (toks[pos++]?.t !== 'rparen') throw new Error('UNBALANCED_PAREN');
      return node;
    }
    if (tok.t === 'phrase') {
      const words = wordsOf(tok.v);
      if (!words.length) throw new Error('EMPTY_PHRASE');
      return { kind: 'phrase', words };
    }
    if (tok.t === 'citation') {
      const value = normalizeCitation(tok.v);
      if (!value) throw new Error('EMPTY_CITATION');
      return { kind: 'citation', value };
    }
    if (tok.t === 'word') {
      if (peek()?.t === 'near') {
        const near = toks[pos++] as { t: 'near'; n: number };
        const right = toks[pos++];
        if (!right || right.t !== 'word') throw new Error('PROXIMITY_NEEDS_TERM');
        const left = singleTerm(tok.v);
        const rightTerm = singleTerm(right.v);
        return {
          kind: 'proximity',
          left: left.value,
          right: rightTerm.value,
          distance: near.n,
          ...(left.prefix ? { leftPrefix: true } : {}),
          ...(rightTerm.prefix ? { rightPrefix: true } : {}),
        };
      }
      const prefix = tok.v.endsWith('*');
      const words = wordsOf(stripWildcard(tok.v));
      if (!words.length) throw new Error('EMPTY_TERM');
      if (words.length === 1) return { kind: 'term', value: words[0], prefix };
      // Punctuation-bearing term ("section-482", "cr.p.c."): the
      // document tokeniser splits it the same way, so match those
      // words adjacently and in order; * prefixes the last word.
      return { kind: 'phrase', words, ...(prefix ? { lastWordPrefix: true } : {}) };
    }
    throw new Error('UNEXPECTED_TOKEN');
  }
  const node = parseOr();
  if (pos !== toks.length) throw new Error('UNBALANCED_PAREN');
  return node;
}

function stripWildcard(v: string): string {
  const s = v.replace(/\*+$/, '');
  if (!s) throw new Error('EMPTY_TERM');
  return s;
}
/** A NEAR operand must be one searchable word; its * is honoured. */
function singleTerm(raw: string): { value: string; prefix: boolean } {
  const words = wordsOf(stripWildcard(raw));
  if (words.length !== 1) throw new Error('PROXIMITY_NEEDS_TERM');
  return { value: words[0], prefix: raw.endsWith('*') };
}
export function wordsOf(text: string): string[] {
  if (typeof text !== 'string') return [];
  // Combining marks (\p{M}) keep Gurmukhi/Devanagari vowel signs and
  // nukta inside the word; NFC makes composed/decomposed forms equal.
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}
export function normalizeCitation(v: string): string {
  if (typeof v !== 'string') return '';
  // Merge runs of single letters ("s c r" -> "scr") so dotted and
  // undotted abbreviations compare equal; digits and full words
  // never merge, so "1 2" is not "12" and a name stays intact.
  const merged: string[] = [];
  let letterRun = '';
  const flush = () => { if (letterRun) { merged.push(letterRun); letterRun = ''; } };
  for (const part of wordsOf(v)) {
    if (/^\p{L}$/u.test(part)) letterRun += part;
    else { flush(); merged.push(part); }
  }
  flush();
  return merged.join(' ');
}

/**
 * Fail-closed snapshot of a hand-built node/document. The parser only
 * ever produces plain own-data nodes, so anything else — prototype-
 * carried values, accessor (flipping/throwing) getters, truthy non-
 * boolean flags, empty AND children, out-of-range proximity, empty
 * terms/citations that would match everything — is malformed and
 * evaluates to false as a whole, including under NOT. Extra declared
 * fields (e.g. a bogus level/verified claim) are dropped, never read:
 * matching here confers no verified/official status.
 */
const MAX_NODE_DEPTH = 64;
const MAX_NODES = 200;

type OwnRead = { present: true; value: unknown } | { present: false } | null;

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  try {
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  } catch { return false; }
}

/** Reads an own data property once; accessors and inherited values fail. */
function ownData(obj: Record<string, unknown>, key: string): OwnRead {
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc) return { present: false };
    if (!('value' in desc)) return null;
    return { present: true, value: desc.value };
  } catch { return null; }
}

function isNormalizedWord(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && wordsOf(v).length === 1 && wordsOf(v)[0] === v;
}

function optionalFlag(obj: Record<string, unknown>, key: string): boolean | null {
  const read = ownData(obj, key);
  if (read === null) return null;
  if (!read.present || read.value === undefined) return false;
  return typeof read.value === 'boolean' ? read.value : null;
}

function sanitizeNode(v: unknown, depth: number, budget: { left: number }): JudgmentQueryNode | null {
  if (depth > MAX_NODE_DEPTH || budget.left-- <= 0 || !isPlainRecord(v)) return null;
  const kindRead = ownData(v, 'kind');
  if (!kindRead?.present || typeof kindRead.value !== 'string') return null;
  switch (kindRead.value) {
    case 'term': {
      const value = ownData(v, 'value');
      const prefix = ownData(v, 'prefix');
      if (!value?.present || !isNormalizedWord(value.value)) return null;
      if (!prefix?.present || typeof prefix.value !== 'boolean') return null;
      return { kind: 'term', value: value.value, prefix: prefix.value };
    }
    case 'phrase': {
      const wordsRead = ownData(v, 'words');
      const lastWordPrefix = optionalFlag(v, 'lastWordPrefix');
      if (!wordsRead?.present || lastWordPrefix === null) return null;
      const raw = wordsRead.value;
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) return null;
      const words: string[] = [];
      for (let i = 0; i < raw.length; i++) {
        let desc: PropertyDescriptor | undefined;
        try { desc = Object.getOwnPropertyDescriptor(raw, String(i)); } catch { return null; }
        if (!desc || !('value' in desc) || !isNormalizedWord(desc.value)) return null;
        words.push(desc.value);
      }
      return { kind: 'phrase', words, ...(lastWordPrefix ? { lastWordPrefix: true } : {}) };
    }
    case 'proximity': {
      const left = ownData(v, 'left');
      const right = ownData(v, 'right');
      const distance = ownData(v, 'distance');
      const leftPrefix = optionalFlag(v, 'leftPrefix');
      const rightPrefix = optionalFlag(v, 'rightPrefix');
      if (!left?.present || !isNormalizedWord(left.value)) return null;
      if (!right?.present || !isNormalizedWord(right.value)) return null;
      if (!distance?.present || typeof distance.value !== 'number' ||
          !Number.isInteger(distance.value) || distance.value < 1 || distance.value > 50) return null;
      if (leftPrefix === null || rightPrefix === null) return null;
      return {
        kind: 'proximity', left: left.value, right: right.value, distance: distance.value,
        ...(leftPrefix ? { leftPrefix: true } : {}),
        ...(rightPrefix ? { rightPrefix: true } : {}),
      };
    }
    case 'citation': {
      const value = ownData(v, 'value');
      if (!value?.present || typeof value.value !== 'string' || !value.value) return null;
      // Only the parser's normalized form is a citation node; an empty
      // or unnormalized value must not match an empty-normalized doc.
      if (normalizeCitation(value.value) !== value.value) return null;
      return { kind: 'citation', value: value.value };
    }
    case 'and':
    case 'or': {
      const childrenRead = ownData(v, 'children');
      if (!childrenRead?.present || !Array.isArray(childrenRead.value)) return null;
      const raw = childrenRead.value;
      // Empty AND previously evaluated true (match-all); both are malformed.
      if (raw.length < 1 || raw.length > MAX_NODES) return null;
      const children: JudgmentQueryNode[] = [];
      for (let i = 0; i < raw.length; i++) {
        let desc: PropertyDescriptor | undefined;
        try { desc = Object.getOwnPropertyDescriptor(raw, String(i)); } catch { return null; }
        if (!desc || !('value' in desc)) return null;
        const child = sanitizeNode(desc.value, depth + 1, budget);
        if (!child) return null;
        children.push(child);
      }
      return { kind: kindRead.value, children };
    }
    case 'not': {
      const childRead = ownData(v, 'child');
      if (!childRead?.present) return null;
      const child = sanitizeNode(childRead.value, depth + 1, budget);
      return child ? { kind: 'not', child } : null;
    }
    default:
      return null;
  }
}

function sanitizeDocument(v: unknown): JudgmentQueryDocument | null {
  if (!isPlainRecord(v)) return null;
  const text = ownData(v, 'text');
  if (!text?.present || typeof text.value !== 'string' || text.value.length > 2_000_000) return null;
  const out: JudgmentQueryDocument = { text: text.value };
  for (const key of ['title', 'citation'] as const) {
    const read = ownData(v, key);
    if (read === null) return null;
    if (!read.present || read.value === undefined) continue;
    if (typeof read.value !== 'string' || read.value.length > 10_000) return null;
    out[key] = read.value;
  }
  return out;
}

export function evaluateJudgmentQuery(node: JudgmentQueryNode, doc: JudgmentQueryDocument): boolean {
  const cleanNode = sanitizeNode(node, 0, { left: MAX_NODES });
  const cleanDoc = sanitizeDocument(doc);
  if (!cleanNode || !cleanDoc) return false;
  const words = wordsOf(`${cleanDoc.title ?? ''} ${cleanDoc.text}`);
  const positions = (term: string, prefix = false) =>
    words.flatMap((w, idx) => (prefix ? w.startsWith(term) : w === term) ? [idx] : []);
  const evalNode = (n: JudgmentQueryNode): boolean => {
    switch (n.kind) {
      case 'term': return positions(n.value, n.prefix).length > 0;
      case 'phrase': {
        if (!n.words.length) return false;
        // Only first-word occurrences can start a phrase; scanning every
        // position against every phrase word is quadratic on long docs.
        const starts = n.words.length === 1 && n.lastWordPrefix
          ? positions(n.words[0], true)
          : positions(n.words[0]);
        return starts.some((idx) =>
          n.words.every((w, j) =>
            n.lastWordPrefix && j === n.words.length - 1
              ? (words[idx + j] ?? '').startsWith(w)
              : words[idx + j] === w
          )
        );
      }
      case 'proximity': {
        // Two-pointer merge over sorted positions: repeated terms in a
        // long document must not degrade to O(a * b) pair checks.
        const a = positions(n.left, n.leftPrefix), b = positions(n.right, n.rightPrefix);
        let i = 0, j = 0;
        while (i < a.length && j < b.length) {
          const diff = a[i] - b[j];
          if (diff !== 0 && Math.abs(diff) <= n.distance) return true;
          if (diff < 0) i += 1;
          else if (diff > 0) j += 1;
          else {
            // Same position (same term both sides): a neighbouring
            // occurrence on either side may still be within distance.
            if (i + 1 < a.length && a[i + 1] - b[j] <= n.distance) return true;
            if (j + 1 < b.length && b[j + 1] - a[i] <= n.distance) return true;
            i += 1; j += 1;
          }
        }
        return false;
      }
      case 'citation': return !!cleanDoc.citation && normalizeCitation(cleanDoc.citation) === n.value;
      case 'and': return n.children.every(evalNode);
      case 'or': return n.children.some(evalNode);
      case 'not': return !evalNode(n.child);
    }
  };
  return evalNode(cleanNode);
}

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
      toks.push({ t: 'citation', v }); i = end + 1; continue;
    }
    if (c === '"') {
      const end = input.indexOf('"', i + 1);
      if (end < 0) throw new Error('UNTERMINATED_QUOTE');
      const v = input.slice(i + 1, end).trim();
      if (!v) throw new Error('EMPTY_PHRASE');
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
      const n = Number(raw.slice(5));
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('INVALID_PROXIMITY');
      toks.push({ t: 'near', n });
    } else toks.push({ t: 'word', v: raw.toLowerCase() });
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
  // Combining marks (\p{M}) keep Gurmukhi/Devanagari vowel signs and
  // nukta inside the word; NFC makes composed/decomposed forms equal.
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}
export function normalizeCitation(v: string): string {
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

export function evaluateJudgmentQuery(node: JudgmentQueryNode, doc: JudgmentQueryDocument): boolean {
  const words = wordsOf(`${doc.title ?? ''} ${doc.text}`);
  const positions = (term: string, prefix = false) =>
    words.flatMap((w, idx) => (prefix ? w.startsWith(term) : w === term) ? [idx] : []);
  const evalNode = (n: JudgmentQueryNode): boolean => {
    switch (n.kind) {
      case 'term': return positions(n.value, n.prefix).length > 0;
      case 'phrase': {
        if (!n.words.length) return false;
        return words.some((_, idx) =>
          n.words.every((w, j) =>
            n.lastWordPrefix && j === n.words.length - 1
              ? (words[idx + j] ?? '').startsWith(w)
              : words[idx + j] === w
          )
        );
      }
      case 'proximity': {
        const a = positions(n.left, n.leftPrefix), b = positions(n.right, n.rightPrefix);
        return a.some(x => b.some(y => x !== y && Math.abs(x - y) <= n.distance));
      }
      case 'citation': return !!doc.citation && normalizeCitation(doc.citation) === n.value;
      case 'and': return n.children.every(evalNode);
      case 'or': return n.children.some(evalNode);
      case 'not': return !evalNode(n.child);
    }
  };
  return evalNode(node);
}

/**
 * Judgment search query infrastructure (synthetic/prototype only).
 * Boolean AND/OR/NOT, implicit AND, parentheses, "phrases",
 * term NEAR/n term proximity, prefix wildcard term*, and
 * citation:"..." exact-citation matching. No corpus is integrated
 * here and no verified/official claim is made by matching.
 */
export type JudgmentQueryNode =
  | { kind: 'term'; value: string; prefix: boolean }
  | { kind: 'phrase'; words: string[] }
  | { kind: 'proximity'; left: string; right: string; distance: number }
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
    if (tok.t === 'phrase') return { kind: 'phrase', words: wordsOf(tok.v) };
    if (tok.t === 'citation') return { kind: 'citation', value: normalizeCitation(tok.v) };
    if (tok.t === 'word') {
      if (peek()?.t === 'near') {
        const near = toks[pos++] as { t: 'near'; n: number };
        const right = toks[pos++];
        if (!right || right.t !== 'word') throw new Error('PROXIMITY_NEEDS_TERM');
        return { kind: 'proximity', left: stripWildcard(tok.v), right: stripWildcard(right.v), distance: near.n };
      }
      const prefix = tok.v.endsWith('*');
      return { kind: 'term', value: stripWildcard(tok.v), prefix };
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
export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
export function normalizeCitation(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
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
        return words.some((_, idx) => n.words.every((w, j) => words[idx + j] === w));
      }
      case 'proximity': {
        const a = positions(n.left), b = positions(n.right);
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

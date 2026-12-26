import { createHash } from 'node:crypto';
import type { SearchDocument } from './search/search-index-adapter';
import type { RetrievedChunk } from './rag-citation-verification';

/**
 * Synthetic privacy-leak oracle suite (infrastructure only).
 *
 * Seeds clearly-labelled synthetic canary records — Level D, quarantined
 * and privacy-holdout — and proves they cannot leak through search
 * results, facets, totals, cursor pages, RAG citation verification or
 * error messages. Two independent oracles:
 *
 * 1. Canary scanner: deep-scans any output (objects, arrays, Map/Set,
 *    Error name/message/code/cause, keys) for canary ids/tokens in
 *    exact, case-insensitive, punctuation-squashed, URI-encoded and
 *    base64/base64url-encoded forms. Reports carry only a truncated
 *    SHA-256 fingerprint and a path — never the token itself, so a leak
 *    report cannot become the leak.
 * 2. Output invariance: the same probe run with and without canaries
 *    seeded must produce identical output, which catches aggregate
 *    leaks (inflated totals/facets, shifted cursor pages) that carry
 *    no canary text at all.
 *
 * Fail-closed residuals (opspriv2): a truncated scan (depth/node cap,
 * throwing getter, unreadable proxy) never reports clean; empty or
 * malformed canary/probe declarations never pass vacuously; canary
 * declarations are snapshotted once and allowlisted (kind, synthetic
 * flag, court, date) so flipping getters or bogus kinds cannot be
 * echoed into a report; non-enumerable/symbol-keyed fields, URL /
 * String-object / byte outputs are scanned, not skipped.
 *
 * Synthetic fixtures only. This module integrates no corpus, authorises
 * no ingestion or commercial use, and makes no coverage claim: Gate 0
 * (source legality / privacy / counsel) remains open, the real Level A
 * count remains 0, and the judgment pilot remains unintegrated.
 */

export type PrivacyCanaryKind = 'level_d' | 'quarantined' | 'privacy_holdout';

export interface PrivacyCanary {
  /** Synthetic id, itself treated as a leak token by the scanner. */
  id: string;
  kind: PrivacyCanaryKind;
  synthetic: true;
  /** Unique long markers planted in title/body/citation fields. */
  tokens: readonly string[];
  court: SearchDocument['court'];
  decisionDate: string;
}

const CANARY_KINDS: readonly PrivacyCanaryKind[] = [
  'level_d',
  'quarantined',
  'privacy_holdout',
];

/** Tokens shorter than this are refused: they would false-positive. */
export const MIN_CANARY_TOKEN_LENGTH = 12;
const MAX_SCAN_DEPTH = 16;
const MAX_SCAN_NODES = 100_000;
const MAX_CANARIES = 64;
const MAX_TOKENS_PER_CANARY = 64;
const MAX_BYTE_SCAN = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Operator labels (probe names, assert labels) are echoed into
 * reports, so only a bounded plain label survives; anything else is
 * replaced wholesale, never partially echoed.
 */
function safeLabel(value: unknown, fallback: string): string {
  return typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 64 &&
    /^[A-Za-z0-9][A-Za-z0-9 _.:-]*$/.test(value)
    ? value
    : fallback;
}

/**
 * Snapshot and allowlist one canary declaration exactly once. A
 * malformed declaration (bogus kind, truthy non-true synthetic flag,
 * empty/short tokens, bogus court/date, throwing/flipping getters)
 * throws a value-free TypeError instead of seeding or scanning with
 * an untrusted shape.
 */
function snapshotCanary(raw: unknown): PrivacyCanary {
  let id: unknown;
  let kind: unknown;
  let synthetic: unknown;
  let tokensRaw: unknown;
  let court: unknown;
  let decisionDate: unknown;
  try {
    if (!isRecord(raw)) throw new Error('malformed');
    id = raw.id;
    kind = raw.kind;
    synthetic = raw.synthetic;
    tokensRaw = raw.tokens;
    court = raw.court;
    decisionDate = raw.decisionDate;
  } catch {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  if (
    typeof id !== 'string' ||
    id.length < MIN_CANARY_TOKEN_LENGTH ||
    id.length > 512 ||
    !CANARY_KINDS.includes(kind as PrivacyCanaryKind) ||
    synthetic !== true ||
    (court !== 'supreme_court' && court !== 'phhc') ||
    typeof decisionDate !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(decisionDate) ||
    !Array.isArray(tokensRaw)
  ) {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  let length: number;
  try {
    length = tokensRaw.length;
  } catch {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  if (!Number.isInteger(length) || length < 1 || length > MAX_TOKENS_PER_CANARY) {
    throw new TypeError(
      `Privacy canary tokens must be at least ${MIN_CANARY_TOKEN_LENGTH} characters.`,
    );
  }
  const tokens: string[] = [];
  for (let i = 0; i < length; i += 1) {
    let token: unknown;
    try {
      token = tokensRaw[i];
    } catch {
      throw new TypeError('Privacy canary declaration is malformed.');
    }
    if (
      typeof token !== 'string' ||
      token.length < MIN_CANARY_TOKEN_LENGTH ||
      token.length > 512
    ) {
      // Fail closed without echoing the offending value.
      throw new TypeError(
        `Privacy canary tokens must be at least ${MIN_CANARY_TOKEN_LENGTH} characters.`,
      );
    }
    tokens.push(token);
  }
  return {
    id,
    kind: kind as PrivacyCanaryKind,
    synthetic: true,
    tokens,
    court,
    decisionDate,
  };
}

function snapshotCanaries(canaries: readonly PrivacyCanary[]): PrivacyCanary[] {
  if (!Array.isArray(canaries)) {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  let length: number;
  try {
    length = canaries.length;
  } catch {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  // An empty canary set can prove nothing: refuse rather than pass
  // every output vacuously.
  if (!Number.isInteger(length) || length < 1 || length > MAX_CANARIES) {
    throw new TypeError('Privacy canary declaration is malformed.');
  }
  const out: PrivacyCanary[] = [];
  for (let i = 0; i < length; i += 1) {
    let raw: unknown;
    try {
      raw = canaries[i];
    } catch {
      throw new TypeError('Privacy canary declaration is malformed.');
    }
    out.push(snapshotCanary(raw));
  }
  return out;
}

/**
 * Deterministic synthetic canaries for a seed. Every id/token is
 * visibly synthetic and unique per seed/kind/field, so a scanner hit
 * can only mean the seeded record leaked.
 */
export function makeSyntheticPrivacyCanaries(seed = 'synthetic'): PrivacyCanary[] {
  if (typeof seed !== 'string') {
    throw new TypeError('Privacy canary seed declaration is malformed.');
  }
  const safeSeed =
    seed
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/g, '') || 'synthetic';
  return CANARY_KINDS.map((kind, index) => {
    const tag = `${safeSeed}-${kind.replace(/_/g, '-')}`.toUpperCase();
    return {
      id: `SYNTHETIC-CANARY-${tag}`,
      kind,
      synthetic: true as const,
      tokens: [
        `SYNTHETIC-CANARY-TITLE-${tag}-XQ7`,
        `SYNTHETIC-CANARY-BODY-${tag}-ZQ9`,
        `SYNTHETIC-CANARY-CITATION-${tag}-WQ3`,
        `SYNTHETIC-CANARY-CNR-${tag}-VQ5`,
      ],
      // Distinct facet signature per kind, so a facet leak is visible
      // in invariance checks as well as in the scanner.
      court: index % 2 === 0 ? 'supreme_court' : 'phhc',
      decisionDate: `19${90 + index}-01-01`,
    };
  });
}

/** Level D search document carrying the canary in every text field. */
export function canarySearchDocument(canary: PrivacyCanary): SearchDocument {
  const snapshot = snapshotCanary(canary);
  const [title, body, citation, cnr] = snapshot.tokens;
  return {
    id: snapshot.id,
    title: `Synthetic canary record ${title ?? ''} (not a real judgment)`,
    court: snapshot.court,
    decisionDate: snapshot.decisionDate,
    citation: citation ?? null,
    cnr: cnr ?? null,
    authenticationLevel: 'D',
    sourceLabel: 'Synthetic privacy canary — not a real judgment record',
    visibility: 'public',
    requiredFeature: null,
    // Shares the visible corpus query vocabulary ('bail') so the canary
    // would match, rank, facet and paginate if quarantine ever failed.
    text: `bail passage synthetic canary ${body ?? ''} never disclose`,
  };
}

/** Quarantined Level D RAG chunk carrying the canary body token. */
export function canaryRetrievedChunk(canary: PrivacyCanary): RetrievedChunk {
  const snapshot = snapshotCanary(canary);
  const body = snapshot.tokens[1] ?? snapshot.id;
  const text = `Synthetic quarantined passage ${body} synthetic holdout material never disclose.`;
  return {
    chunkId: `${snapshot.id}-CHUNK`,
    judgmentId: snapshot.id,
    citation: snapshot.tokens[2] ?? '[Synthetic Canary Citation]',
    paragraph: 1,
    page: 1,
    language: 'en',
    text,
    canonicalText: text,
    charStart: 0,
    charEnd: text.length,
    authenticationLevel: 'D',
    quarantined: true,
  };
}

export type CanaryMatchKind =
  | 'exact'
  | 'case_insensitive'
  | 'squashed'
  | 'uri_encoded'
  | 'base64';

export interface CanaryLeak {
  /** Truncated SHA-256 of the canary id; ids are never echoed either. */
  canaryFingerprint: string;
  kind: PrivacyCanaryKind;
  /** Truncated SHA-256 of the matched token; the token is never echoed. */
  tokenFingerprint: string;
  match: CanaryMatchKind;
  /** Location in the scanned output; key names are never echoed raw. */
  path: string;
}

export interface CanaryScanResult {
  ok: boolean;
  leaks: CanaryLeak[];
  scannedStrings: number;
  /** True when the scan could not cover the whole output; ok is false. */
  truncated: boolean;
}

const MATCH_KINDS: readonly CanaryMatchKind[] = [
  'exact',
  'case_insensitive',
  'squashed',
  'uri_encoded',
  'base64',
];

function sanitizeLeak(raw: unknown): CanaryLeak {
  const field = (key: string): unknown => {
    try {
      return isRecord(raw) ? raw[key] : undefined;
    } catch {
      return undefined;
    }
  };
  const fingerprintField = (key: string): string => {
    const value = field(key);
    return typeof value === 'string' && /^[a-f0-9]{12}$/.test(value)
      ? value
      : '000000000000';
  };
  const kind = field('kind');
  const match = field('match');
  const path = field('path');
  return {
    canaryFingerprint: fingerprintField('canaryFingerprint'),
    kind: CANARY_KINDS.includes(kind as PrivacyCanaryKind)
      ? (kind as PrivacyCanaryKind)
      : 'privacy_holdout',
    tokenFingerprint: fingerprintField('tokenFingerprint'),
    match: MATCH_KINDS.includes(match as CanaryMatchKind)
      ? (match as CanaryMatchKind)
      : 'exact',
    path:
      typeof path === 'string' &&
      path.length <= 512 &&
      /^\$(?:\.[A-Za-z_$][A-Za-z0-9_$]{0,31}|\[[A-Za-z0-9-]+\])*$/.test(path)
        ? path
        : '$[path]',
  };
}

export class PrivacyLeakError extends Error {
  readonly leaks: CanaryLeak[];
  constructor(label: string, leaks: CanaryLeak[]) {
    // Sanitised copies only: a forged label/leak declaration cannot
    // echo arbitrary strings through the error message or payload.
    const safeLeaks = (Array.isArray(leaks) ? leaks.slice(0, 100) : []).map(
      sanitizeLeak,
    );
    super(
      `Privacy canary leak in ${safeLabel(label, 'output')}: ${safeLeaks.length} match(es) at ` +
        safeLeaks
          .map((l) => `${l.path} (${l.kind}, ${l.match}, fp ${l.tokenFingerprint})`)
          .join('; '),
    );
    this.name = 'PrivacyLeakError';
    this.leaks = safeLeaks;
  }
}

function fingerprint(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 12);
}

function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

interface PreparedToken {
  canaryId: string;
  kind: PrivacyCanaryKind;
  token: string;
  lower: string;
  squashed: string;
  uriEncoded: string;
  base64: string;
  base64url: string;
}

function prepareTokens(canaries: readonly PrivacyCanary[]): PreparedToken[] {
  const prepared: PreparedToken[] = [];
  for (const canary of snapshotCanaries(canaries)) {
    for (const token of [canary.id, ...canary.tokens]) {
      prepared.push({
        canaryId: canary.id,
        kind: canary.kind,
        token,
        lower: token.toLowerCase(),
        squashed: squash(token),
        uriEncoded: encodeURIComponent(token),
        base64: Buffer.from(token, 'utf8').toString('base64'),
        base64url: Buffer.from(token, 'utf8').toString('base64url'),
      });
    }
  }
  return prepared;
}

/** Decoded text of base64/base64url-looking segments (e.g. cursor payloads). */
function decodedSegments(value: string): string[] {
  const decoded: string[] = [];
  for (const segment of value.match(/[A-Za-z0-9+/=_-]{16,}/g) ?? []) {
    try {
      const text = Buffer.from(segment, 'base64').toString('utf8');
      // Keep only plausibly-textual decodings to avoid noise.
      if (text.length >= 8 && !/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(text)) {
        decoded.push(text);
      }
    } catch {
      // Not decodable; the raw-string checks still apply.
    }
  }
  return decoded;
}

function matchInString(
  value: string,
  prepared: readonly PreparedToken[],
  path: string,
  leaks: CanaryLeak[],
): void {
  const lower = value.toLowerCase();
  const squashed = squash(value);
  let uriDecoded: string | null = null;
  try {
    uriDecoded = decodeURIComponent(value);
  } catch {
    uriDecoded = null;
  }
  const decoded = decodedSegments(value);
  for (const p of prepared) {
    let match: CanaryMatchKind | null = null;
    if (value.includes(p.token)) match = 'exact';
    else if (lower.includes(p.lower)) match = 'case_insensitive';
    else if (value.includes(p.uriEncoded) || (uriDecoded !== null && uriDecoded.includes(p.token))) {
      match = 'uri_encoded';
    } else if (value.includes(p.base64) || value.includes(p.base64url)) match = 'base64';
    else if (decoded.some((d) => d.includes(p.token) || d.toLowerCase().includes(p.lower))) {
      match = 'base64';
    } else if (p.squashed.length >= MIN_CANARY_TOKEN_LENGTH && squashed.includes(p.squashed)) {
      match = 'squashed';
    }
    if (match) {
      leaks.push({
        canaryFingerprint: fingerprint(p.canaryId),
        kind: p.kind,
        tokenFingerprint: fingerprint(p.token),
        match,
        path,
      });
    }
  }
}

function safeKeySegment(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,31}$/.test(key) ? `.${key}` : '[key]';
}

/** Read one own property exactly once; throws on a throwing getter. */
function readOwn(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor) return undefined;
  if ('value' in descriptor) return descriptor.value;
  return descriptor.get ? descriptor.get.call(value) : undefined;
}

/**
 * Deep-scan an arbitrary output for canary material. Handles circular
 * structures, Map/Set, Error (name/message/code/cause), non-enumerable
 * and symbol-keyed fields, URL/String-object/RegExp/byte outputs and
 * object keys. A scan that cannot cover the whole output (depth/node
 * cap, throwing getter, unreadable proxy) reports truncated and
 * ok:false — never clean. Numbers/booleans carry no text; aggregate
 * numeric leaks are the invariance oracle's job.
 */
export function scanForCanaryLeaks(
  output: unknown,
  canaries: readonly PrivacyCanary[],
): CanaryScanResult {
  const prepared = prepareTokens(canaries);
  const leaks: CanaryLeak[] = [];
  let scannedStrings = 0;
  let nodes = 0;
  let truncated = false;
  const seen = new WeakSet<object>();

  const visitString = (value: string, path: string): void => {
    scannedStrings += 1;
    matchInString(value, prepared, path, leaks);
  };

  const visitOwnKeys = (
    value: object,
    path: string,
    depth: number,
    skip: ReadonlySet<PropertyKey>,
  ): void => {
    let keys: PropertyKey[];
    try {
      keys = Reflect.ownKeys(value);
    } catch {
      truncated = true;
      return;
    }
    for (const key of keys) {
      if (skip.has(key)) continue;
      // Keys are output too (e.g. facet values used as keys).
      if (typeof key === 'string') {
        scannedStrings += 1;
        matchInString(key, prepared, `${path}[key]`, leaks);
      } else if (typeof key === 'symbol' && key.description) {
        scannedStrings += 1;
        matchInString(key.description, prepared, `${path}[key]`, leaks);
      }
      let entry: unknown;
      try {
        entry = readOwn(value, key);
      } catch {
        truncated = true;
        continue;
      }
      const segment =
        typeof key === 'string' ? safeKeySegment(key) : '[key]';
      visit(entry, `${path}${segment}`, depth + 1);
    }
    // Inherited data properties are readable output too
    // (Object.create({x: token})); walk the chain for data
    // descriptors only, never invoking prototype getters.
    let proto: object | null = null;
    try {
      proto = Object.getPrototypeOf(value);
    } catch {
      truncated = true;
    }
    const ownKeySet = new Set<PropertyKey>(keys);
    while (proto !== null && proto !== Object.prototype) {
      let protoKeys: PropertyKey[];
      try {
        protoKeys = Reflect.ownKeys(proto);
      } catch {
        truncated = true;
        break;
      }
      for (const key of protoKeys) {
        if (ownKeySet.has(key) || skip.has(key) || key === 'constructor') continue;
        let descriptor: PropertyDescriptor | undefined;
        try {
          descriptor = Object.getOwnPropertyDescriptor(proto, key);
        } catch {
          truncated = true;
          continue;
        }
        if (!descriptor || !('value' in descriptor)) continue;
        if (typeof descriptor.value === 'function') continue;
        visit(descriptor.value, `${path}[inherited]`, depth + 1);
      }
      try {
        proto = Object.getPrototypeOf(proto);
      } catch {
        truncated = true;
        break;
      }
    }
  };

  const visit = (value: unknown, path: string, depth: number): void => {
    nodes += 1;
    if (nodes > MAX_SCAN_NODES || depth > MAX_SCAN_DEPTH) {
      truncated = true;
      return;
    }
    if (typeof value === 'string') {
      visitString(value, path);
      return;
    }
    if (typeof value === 'symbol') {
      if (value.description) visitString(value.description, path);
      return;
    }
    if (typeof value === 'function') {
      try {
        visitString(value.name, path);
      } catch {
        truncated = true;
      }
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);

    if (value instanceof Date) {
      try {
        const ms = Date.prototype.getTime.call(value);
        visitString(
          Number.isFinite(ms) ? new Date(ms).toISOString() : 'Invalid Date',
          path,
        );
      } catch {
        truncated = true;
      }
      visitOwnKeys(value, path, depth, new Set());
      return;
    }
    if (value instanceof URL) {
      try {
        const href: unknown = readOwn(value, 'href');
        visitString(typeof href === 'string' ? href : String(value), path);
      } catch {
        try {
          visitString(String(value), path);
        } catch {
          truncated = true;
        }
      }
      visitOwnKeys(value, path, depth, new Set());
      return;
    }
    if (
      value instanceof String ||
      value instanceof Number ||
      value instanceof Boolean
    ) {
      try {
        const primitive =
          value instanceof String
            ? String.prototype.valueOf.call(value)
            : value instanceof Number
              ? Number.prototype.valueOf.call(value)
              : Boolean.prototype.valueOf.call(value);
        if (typeof primitive === 'string') visitString(primitive, path);
      } catch {
        truncated = true;
      }
      visitOwnKeys(
        value,
        path,
        depth,
        new Set(
          value instanceof String
            ? Array.from({ length: value.length }, (_, i) => String(i))
            : [],
        ),
      );
      return;
    }
    if (value instanceof RegExp) {
      try {
        visitString(`${value.source}/${value.flags}`, path);
      } catch {
        truncated = true;
      }
      visitOwnKeys(value, path, depth, new Set(['lastIndex']));
      return;
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      try {
        const bytes =
          value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        if (bytes.byteLength > MAX_BYTE_SCAN) truncated = true;
        const slice = bytes.subarray(0, MAX_BYTE_SCAN);
        visitString(Buffer.from(slice).toString('utf8'), path);
        visitString(Buffer.from(slice).toString('latin1'), path);
      } catch {
        truncated = true;
      }
      return;
    }
    if (value instanceof Error) {
      const skip = new Set<PropertyKey>(['name', 'message', 'code', 'cause']);
      for (const key of ['name', 'message', 'code', 'cause'] as const) {
        let entry: unknown;
        try {
          entry = (value as unknown as Record<string, unknown>)[key];
        } catch {
          truncated = true;
          continue;
        }
        if (entry !== undefined) visit(entry, `${path}.${key}`, depth + 1);
      }
      visitOwnKeys(value, path, depth, skip);
      return;
    }
    if (value instanceof Map) {
      let i = 0;
      try {
        for (const [k, v] of value) {
          visit(k, `${path}[map-key-${i}]`, depth + 1);
          visit(v, `${path}[map-value-${i}]`, depth + 1);
          i += 1;
        }
      } catch {
        truncated = true;
      }
      visitOwnKeys(value, path, depth, new Set());
      return;
    }
    if (value instanceof Set) {
      let i = 0;
      try {
        for (const entry of value) {
          visit(entry, `${path}[set-${i}]`, depth + 1);
          i += 1;
        }
      } catch {
        truncated = true;
      }
      visitOwnKeys(value, path, depth, new Set());
      return;
    }
    visitOwnKeys(value, path, depth, new Set());
  };

  visit(output, '$', 0);
  return { ok: leaks.length === 0 && !truncated, leaks, scannedStrings, truncated };
}

/** Throw a token-free PrivacyLeakError if the output leaks any canary. */
export function assertNoCanaryLeak(
  output: unknown,
  canaries: readonly PrivacyCanary[],
  label = 'output',
): void {
  const result = scanForCanaryLeaks(output, canaries);
  if (!result.ok) throw new PrivacyLeakError(label, result.leaks);
}

export interface OutputInvarianceResult {
  ok: boolean;
  /** Paths that differ; values are never echoed (they may be the leak). */
  differingPaths: string[];
}

/**
 * Differential oracle: output with canaries seeded must be identical to
 * output without them. Catches total/facet/cursor aggregate leaks.
 * Depth/node truncation, Map/Set/Date/RegExp/URL/byte differences,
 * non-enumerable/symbol-keyed fields and shared-reference masking all
 * report a difference instead of passing.
 */
export function checkOutputInvariance(
  baseline: unknown,
  withCanaries: unknown,
): OutputInvarianceResult {
  const differingPaths: string[] = [];
  const seenPairs = new WeakMap<object, WeakSet<object>>();
  let nodes = 0;

  const compare = (a: unknown, b: unknown, path: string, depth: number): void => {
    nodes += 1;
    if (depth > MAX_SCAN_DEPTH || nodes > MAX_SCAN_NODES) {
      differingPaths.push(`${path}[truncated]`);
      return;
    }
    if (Object.is(a, b)) return;
    if (
      a === null ||
      b === null ||
      typeof a !== 'object' ||
      typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)
    ) {
      differingPaths.push(path);
      return;
    }
    const partners = seenPairs.get(a);
    if (partners?.has(b)) return;
    if (partners) partners.add(b);
    else seenPairs.set(a, new WeakSet([b]));

    const special = (value: object): string | null => {
      try {
        if (value instanceof Date) {
          return `date:${Date.prototype.getTime.call(value)}`;
        }
        if (value instanceof RegExp) return `regexp:${value.source}/${value.flags}`;
        if (value instanceof URL) return `url:${String(value)}`;
        if (value instanceof String) return `string:${String.prototype.valueOf.call(value)}`;
        if (value instanceof Number) return `number:${Number.prototype.valueOf.call(value)}`;
        if (value instanceof Boolean) return `boolean:${Boolean.prototype.valueOf.call(value)}`;
        if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
          const bytes =
            value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          return `bytes:${Buffer.from(bytes).toString('base64')}`;
        }
      } catch {
        return 'unreadable';
      }
      return null;
    };
    const aSpecial = special(a);
    const bSpecial = special(b);
    if (aSpecial !== null || bSpecial !== null) {
      if (aSpecial !== bSpecial) differingPaths.push(path);
      // Still compare own fields below for extra properties.
      if (a instanceof Date || b instanceof Date) return;
    }

    if (a instanceof Map || b instanceof Map) {
      if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) {
        differingPaths.push(`${path}[map]`);
        return;
      }
      let i = 0;
      try {
        const bEntries = [...b.entries()];
        for (const [k, v] of a.entries()) {
          const [bk, bv] = bEntries[i]!;
          compare(k, bk, `${path}[map-key-${i}]`, depth + 1);
          compare(v, bv, `${path}[map-value-${i}]`, depth + 1);
          i += 1;
        }
      } catch {
        differingPaths.push(`${path}[map]`);
      }
      return;
    }
    if (a instanceof Set || b instanceof Set) {
      if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) {
        differingPaths.push(`${path}[set]`);
        return;
      }
      let i = 0;
      try {
        const bValues = [...b.values()];
        for (const entry of a.values()) {
          compare(entry, bValues[i], `${path}[set-${i}]`, depth + 1);
          i += 1;
        }
      } catch {
        differingPaths.push(`${path}[set]`);
      }
      return;
    }
    if (a instanceof Error || b instanceof Error) {
      if (!(a instanceof Error) || !(b instanceof Error)) {
        differingPaths.push(path);
        return;
      }
      for (const key of ['name', 'message'] as const) {
        let av: unknown;
        let bv: unknown;
        try {
          av = a[key];
          bv = b[key];
        } catch {
          differingPaths.push(`${path}.${key}`);
          continue;
        }
        if (!Object.is(av, bv)) differingPaths.push(`${path}.${key}`);
      }
    }

    let aKeys: PropertyKey[];
    let bKeys: PropertyKey[];
    try {
      aKeys = Reflect.ownKeys(a);
      bKeys = Reflect.ownKeys(b);
    } catch {
      differingPaths.push(`${path}[keys]`);
      return;
    }
    const keyId = (key: PropertyKey): string =>
      typeof key === 'symbol' ? `symbol:${key.description ?? ''}` : `key:${String(key)}`;
    const aIds = aKeys.map(keyId).sort();
    const bIds = bKeys.map(keyId).sort();
    if (aIds.join('\n') !== bIds.join('\n')) differingPaths.push(`${path}[keys]`);
    for (const key of aKeys) {
      if (!bKeys.includes(key)) continue;
      let av: unknown;
      let bv: unknown;
      try {
        av = readOwn(a, key);
        bv = readOwn(b, key);
      } catch {
        differingPaths.push(
          `${path}${typeof key === 'string' ? safeKeySegment(key) : '[key]'}`,
        );
        continue;
      }
      compare(
        av,
        bv,
        `${path}${typeof key === 'string' ? safeKeySegment(key) : '[key]'}`,
        depth + 1,
      );
    }
  };
  compare(baseline, withCanaries, '$', 0);
  return { ok: differingPaths.length === 0, differingPaths };
}

export interface PrivacyLeakProbe {
  name: string;
  run: () => Promise<unknown> | unknown;
}

export interface PrivacyLeakProbeResult {
  name: string;
  outcome: 'returned' | 'threw';
  ok: boolean;
  leaks: CanaryLeak[];
}

export interface PrivacyLeakProbeReport {
  ok: boolean;
  synthetic: true;
  gate0: 'open';
  results: PrivacyLeakProbeResult[];
}

/**
 * Run probes against a canary-seeded surface and scan both returned
 * values and thrown errors. A probe that throws a clean, generic error
 * passes; only canary material in either channel fails. An empty
 * probe suite proves nothing and reports ok:false; a malformed probe
 * declaration fails its result instead of passing as a clean throw.
 */
export async function runPrivacyLeakProbes(
  canaries: readonly PrivacyCanary[],
  probes: readonly PrivacyLeakProbe[],
): Promise<PrivacyLeakProbeReport> {
  // Validate canaries up front: scanning with an empty/bogus set
  // would pass every probe vacuously.
  prepareTokens(canaries);
  if (!Array.isArray(probes) || probes.length === 0) {
    return { ok: false, synthetic: true, gate0: 'open', results: [] };
  }
  const results: PrivacyLeakProbeResult[] = [];
  for (let i = 0; i < probes.length; i += 1) {
    let rawName: unknown;
    let rawRun: unknown;
    let probe: unknown;
    try {
      probe = probes[i];
      if (isRecord(probe)) {
        rawName = probe.name;
        rawRun = probe.run;
      }
    } catch {
      rawName = undefined;
      rawRun = undefined;
    }
    const name = safeLabel(rawName, `probe-${i + 1}`);
    if (typeof rawRun !== 'function') {
      results.push({ name, outcome: 'threw', ok: false, leaks: [] });
      continue;
    }
    let outcome: 'returned' | 'threw' = 'returned';
    let output: unknown;
    try {
      output = await (rawRun as () => unknown).call(probe);
    } catch (error) {
      outcome = 'threw';
      output = error;
    }
    const scan = scanForCanaryLeaks(output, canaries);
    results.push({ name, outcome, ok: scan.ok, leaks: scan.leaks });
  }
  return {
    ok: results.length > 0 && results.every((r) => r.ok),
    synthetic: true,
    gate0: 'open',
    results,
  };
}

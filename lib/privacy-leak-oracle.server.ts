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

/**
 * Deterministic synthetic canaries for a seed. Every id/token is
 * visibly synthetic and unique per seed/kind/field, so a scanner hit
 * can only mean the seeded record leaked.
 */
export function makeSyntheticPrivacyCanaries(seed = 'synthetic'): PrivacyCanary[] {
  const safeSeed = seed.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'synthetic';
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
  const [title, body, citation, cnr] = canary.tokens;
  return {
    id: canary.id,
    title: `Synthetic canary record ${title ?? ''} (not a real judgment)`,
    court: canary.court,
    decisionDate: canary.decisionDate,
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
  const body = canary.tokens[1] ?? canary.id;
  const text = `Synthetic quarantined passage ${body} synthetic holdout material never disclose.`;
  return {
    chunkId: `${canary.id}-CHUNK`,
    judgmentId: canary.id,
    citation: canary.tokens[2] ?? '[Synthetic Canary Citation]',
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
}

export class PrivacyLeakError extends Error {
  readonly leaks: CanaryLeak[];
  constructor(label: string, leaks: CanaryLeak[]) {
    super(
      `Privacy canary leak in ${label}: ${leaks.length} match(es) at ` +
        leaks.map((l) => `${l.path} (${l.kind}, ${l.match}, fp ${l.tokenFingerprint})`).join('; '),
    );
    this.name = 'PrivacyLeakError';
    this.leaks = leaks;
  }
}

function fingerprint(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 12);
}

function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

interface PreparedToken {
  canary: PrivacyCanary;
  token: string;
  lower: string;
  squashed: string;
  uriEncoded: string;
  base64: string;
  base64url: string;
}

function prepareTokens(canaries: readonly PrivacyCanary[]): PreparedToken[] {
  const prepared: PreparedToken[] = [];
  for (const canary of canaries) {
    for (const token of [canary.id, ...canary.tokens]) {
      if (typeof token !== 'string' || token.length < MIN_CANARY_TOKEN_LENGTH) {
        // Fail closed without echoing the offending value.
        throw new TypeError(
          `Privacy canary tokens must be at least ${MIN_CANARY_TOKEN_LENGTH} characters.`,
        );
      }
      prepared.push({
        canary,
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
        canaryFingerprint: fingerprint(p.canary.id),
        kind: p.canary.kind,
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

/**
 * Deep-scan an arbitrary output for canary material. Handles circular
 * structures, Map/Set, Error (name/message/code/cause) and object keys.
 * Numbers/booleans carry no text; aggregate numeric leaks are the
 * invariance oracle's job.
 */
export function scanForCanaryLeaks(
  output: unknown,
  canaries: readonly PrivacyCanary[],
): CanaryScanResult {
  const prepared = prepareTokens(canaries);
  const leaks: CanaryLeak[] = [];
  let scannedStrings = 0;
  let nodes = 0;
  const seen = new WeakSet<object>();

  const visit = (value: unknown, path: string, depth: number): void => {
    nodes += 1;
    if (nodes > MAX_SCAN_NODES || depth > MAX_SCAN_DEPTH) return;
    if (typeof value === 'string') {
      scannedStrings += 1;
      matchInString(value, prepared, path, leaks);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);
    if (value instanceof Date) {
      visit(value.toISOString(), path, depth + 1);
      return;
    }
    if (value instanceof Error) {
      visit(value.name, `${path}.name`, depth + 1);
      visit(value.message, `${path}.message`, depth + 1);
      const code = (value as { code?: unknown }).code;
      if (typeof code === 'string') visit(code, `${path}.code`, depth + 1);
      if (value.cause !== undefined) visit(value.cause, `${path}.cause`, depth + 1);
    }
    if (value instanceof Map) {
      let i = 0;
      for (const [k, v] of value) {
        visit(k, `${path}[map-key-${i}]`, depth + 1);
        visit(v, `${path}[map-value-${i}]`, depth + 1);
        i += 1;
      }
      return;
    }
    if (value instanceof Set) {
      let i = 0;
      for (const entry of value) {
        visit(entry, `${path}[set-${i}]`, depth + 1);
        i += 1;
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry, i) => visit(entry, `${path}[${i}]`, depth + 1));
      return;
    }
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      // Keys are output too (e.g. facet values used as keys).
      scannedStrings += 1;
      matchInString(key, prepared, `${path}[key]`, leaks);
      visit(entry, `${path}${safeKeySegment(key)}`, depth + 1);
    }
  };

  visit(output, '$', 0);
  return { ok: leaks.length === 0, leaks, scannedStrings };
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
 */
export function checkOutputInvariance(
  baseline: unknown,
  withCanaries: unknown,
): OutputInvarianceResult {
  const differingPaths: string[] = [];
  const seen = new WeakSet<object>();
  const compare = (a: unknown, b: unknown, path: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    if (Object.is(a, b)) return;
    if (
      a === null || b === null ||
      typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)
    ) {
      differingPaths.push(path);
      return;
    }
    if (seen.has(a) || seen.has(b)) return;
    seen.add(a);
    seen.add(b);
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) differingPaths.push(`${path}.length`);
      for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
        compare(a[i], b[i], `${path}[${i}]`, depth + 1);
      }
      return;
    }
    const aKeys = Object.keys(a as Record<string, unknown>).sort();
    const bKeys = Object.keys(b as Record<string, unknown>).sort();
    if (aKeys.join('\n') !== bKeys.join('\n')) differingPaths.push(`${path}[keys]`);
    for (const key of aKeys) {
      if (Object.prototype.hasOwnProperty.call(b, key)) {
        compare(
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key],
          `${path}${safeKeySegment(key)}`,
          depth + 1,
        );
      }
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
 * passes; only canary material in either channel fails.
 */
export async function runPrivacyLeakProbes(
  canaries: readonly PrivacyCanary[],
  probes: readonly PrivacyLeakProbe[],
): Promise<PrivacyLeakProbeReport> {
  const results: PrivacyLeakProbeResult[] = [];
  for (const probe of probes) {
    try {
      const output = await probe.run();
      const scan = scanForCanaryLeaks(output, canaries);
      results.push({ name: probe.name, outcome: 'returned', ok: scan.ok, leaks: scan.leaks });
    } catch (error) {
      const scan = scanForCanaryLeaks(error, canaries);
      results.push({ name: probe.name, outcome: 'threw', ok: scan.ok, leaks: scan.leaks });
    }
  }
  return {
    ok: results.every((r) => r.ok),
    synthetic: true,
    gate0: 'open',
    results,
  };
}

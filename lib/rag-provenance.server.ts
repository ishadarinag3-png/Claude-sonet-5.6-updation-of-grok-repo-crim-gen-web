import { verifyChunkAgainstCanonical } from './chunk-offsets';
import {
  hashCorpusText,
  verifyCorpusFreeze,
  type CorpusFreezeManifest,
  type CorpusManifestEntry,
} from './corpus-freeze.server';
import type { AuthenticationLevel } from './judgment-search-contract';

/**
 * RAG provenance binding: retrieved chunks <-> corpus-freeze manifest.
 *
 * Infrastructure only, fail-closed, no route wiring and no live AI:
 * the provider must be declared OFF, Gate 0 remains open, the real
 * Level A count remains 0, and a synthetic manifest can never allow
 * an official-verified badge. This gate sits before citation
 * verification (lib/rag-citation-verification.ts) and grounding
 * (lib/rag-grounding.ts): a chunk may only be cited when it binds to
 * exactly one frozen manifest entry — same case id, same
 * authentication level, canonical text hashing to the frozen SHA-256,
 * and chunk text equal to the canonical slice at its code-point
 * offsets (lib/chunk-offsets.ts). Level D / quarantined material is
 * always rejected, and one rejected chunk rejects the whole set.
 *
 * The result carries counts, status and reason codes only: no
 * judgment text, case/chunk ids or hashes are echoed, so a rejected
 * quarantined record cannot leak through the error surface.
 *
 * Named `.server.ts` because canonical hashing uses node:crypto via
 * lib/corpus-freeze.server.ts; the function itself is pure (no I/O,
 * no environment, no clock).
 */

export type { AuthenticationLevel };

export interface ProvenanceChunkInput {
  chunkId: string;
  /** Manifest entry id this chunk claims to come from. */
  caseId: string;
  authenticationLevel: AuthenticationLevel;
  text: string;
  canonicalText: string;
  /** Code-point offsets into canonicalText, half-open [start, end). */
  charStart: number;
  charEnd: number;
  quarantined?: boolean;
  /** Optional caller-supplied SHA-256 of canonicalText; must match. */
  canonicalSha256?: string;
}

export type ProvenanceReasonCode =
  | 'INVALID_INPUT'
  | 'PROVIDER_NOT_OFF'
  | 'MANIFEST_INVALID'
  | 'DUPLICATE_MANIFEST_CASE_ID'
  | 'EMPTY_RETRIEVAL'
  | 'MALFORMED_CHUNK'
  | 'DUPLICATE_CHUNK_ID'
  | 'UNKNOWN_CASE_ID'
  | 'LEVEL_MISMATCH'
  | 'LEVEL_D_OR_QUARANTINED'
  | 'CANONICAL_HASH_MISMATCH'
  | 'CHUNK_OFFSET_MISMATCH'
  | 'CHUNK_COUNT_EXCEEDED';

export interface ProvenanceChunkResult {
  /** Position in the supplied chunks array; ids are never echoed. */
  index: number;
  status: 'bound' | 'rejected';
  level: AuthenticationLevel | null;
  /**
   * True only for a bound Level A chunk under a manifest that allows
   * the badge. Synthetic Gate-0-open manifests never allow it, so
   * this is always false until Level A exists for real.
   */
  officialVerifiedBadge: boolean;
  reasons: ProvenanceReasonCode[];
  /** Underlying chunk-offsets code when CHUNK_OFFSET_MISMATCH. */
  chunkOffsetCode?: string;
}

export interface ProvenanceCounts {
  totalChunks: number;
  boundChunks: number;
  rejectedChunks: number;
  distinctBoundCases: number;
  manifestEntries: number;
  boundLevelA: number;
  boundLevelB: number;
  boundLevelC: number;
  officialVerifiedBadgeCount: number;
}

export interface RagProvenanceResult {
  status: 'bound' | 'rejected';
  provider: 'off';
  gate0: 'open';
  commercialUse: false;
  /** Global (whole-set) reason codes; per-chunk codes are separate. */
  reasons: ProvenanceReasonCode[];
  counts: ProvenanceCounts;
  chunks: ProvenanceChunkResult[];
}

export const MAX_PROVENANCE_CHUNKS = 200;
export const MAX_PROVENANCE_CANONICAL_CHARS = 200_000;
export const MAX_PROVENANCE_CHUNK_CHARS = 50_000;

const LEVELS: ReadonlySet<string> = new Set(['A', 'B', 'C', 'D']);
const SHA256_HEX = /^[a-f0-9]{64}$/;
const MAX_ID_CHARS = 256;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Exact identifier: non-empty, no surrounding whitespace, bounded. */
function isExactId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_ID_CHARS &&
    v.trim() === v
  );
}

function zeroCounts(totalChunks: number, manifestEntries: number): ProvenanceCounts {
  return {
    totalChunks,
    boundChunks: 0,
    rejectedChunks: totalChunks,
    distinctBoundCases: 0,
    manifestEntries,
    boundLevelA: 0,
    boundLevelB: 0,
    boundLevelC: 0,
    officialVerifiedBadgeCount: 0,
  };
}

function rejectedGlobal(
  reasons: ProvenanceReasonCode[],
  totalChunks: number,
  manifestEntries = 0,
): RagProvenanceResult {
  return Object.freeze({
    status: 'rejected' as const,
    provider: 'off' as const,
    gate0: 'open' as const,
    commercialUse: false as const,
    reasons: Object.freeze([...reasons]) as ProvenanceReasonCode[],
    counts: Object.freeze(zeroCounts(totalChunks, manifestEntries)),
    chunks: Object.freeze([]) as unknown as ProvenanceChunkResult[],
  });
}

/**
 * Structural manifest validation beyond verifyCorpusFreeze (which
 * checks counts, manifest hash and the synthetic/Gate-0/commercial/
 * badge invariants): exact ids, levels, hashes, chunk counts and
 * quarantine flags, each case id present exactly once.
 */
function validateManifest(
  rawInput: unknown,
): { manifest: CorpusFreezeManifest; byCaseId: Map<string, CorpusManifestEntry> } | { reasons: ProvenanceReasonCode[] } {
  const reasons: ProvenanceReasonCode[] = [];
  if (!isRecord(rawInput)) return { reasons: ['MANIFEST_INVALID'] };
  // Snapshot manifest/entries/counts exactly once: validation, the
  // freeze check and later per-chunk binding all see the same values,
  // so flipping getters cannot swap level/hash/chunkCount mid-check.
  const snap: Record<string, unknown> = { ...rawInput };
  if (Array.isArray(snap.entries)) {
    snap.entries = snap.entries.slice().map((e) => (isRecord(e) ? { ...e } : e));
  }
  if (isRecord(snap.counts)) snap.counts = { ...snap.counts };
  const raw: Record<string, unknown> = snap;
  if (!Array.isArray(raw.entries)) {
    return { reasons: ['MANIFEST_INVALID'] };
  }
  const byCaseId = new Map<string, CorpusManifestEntry>();
  let structuralOk =
    raw.version === 1 &&
    isExactId(raw.corpusId) &&
    typeof raw.frozenAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(raw.frozenAt) &&
    !Number.isNaN(Date.parse(raw.frozenAt)) &&
    typeof raw.manifestHash === 'string' &&
    SHA256_HEX.test(raw.manifestHash) &&
    isRecord(raw.counts);
  for (const entry of raw.entries) {
    if (!isRecord(entry)) {
      structuralOk = false;
      continue;
    }
    const { id, level, sha256, chunkCount, quarantined } = entry;
    if (
      !isExactId(id) ||
      typeof level !== 'string' ||
      !LEVELS.has(level) ||
      typeof sha256 !== 'string' ||
      !SHA256_HEX.test(sha256) ||
      typeof chunkCount !== 'number' ||
      !Number.isSafeInteger(chunkCount) ||
      chunkCount < 0 ||
      typeof quarantined !== 'boolean' ||
      quarantined !== (level === 'D')
    ) {
      structuralOk = false;
      continue;
    }
    if (byCaseId.has(id)) {
      if (!reasons.includes('DUPLICATE_MANIFEST_CASE_ID')) {
        reasons.push('DUPLICATE_MANIFEST_CASE_ID');
      }
      structuralOk = false;
      continue;
    }
    byCaseId.set(id, entry as unknown as CorpusManifestEntry);
  }
  let freezeOk = false;
  try {
    freezeOk = verifyCorpusFreeze(raw as unknown as CorpusFreezeManifest).ok;
  } catch {
    freezeOk = false;
  }
  if (!structuralOk || !freezeOk) reasons.push('MANIFEST_INVALID');
  if (reasons.length > 0) return { reasons };
  return { manifest: raw as unknown as CorpusFreezeManifest, byCaseId };
}

interface ParsedChunk {
  chunkId: string;
  caseId: string;
  level: AuthenticationLevel;
  text: string;
  canonicalText: string;
  charStart: unknown;
  charEnd: unknown;
  quarantined: boolean;
  canonicalSha256?: string;
}

/**
 * Runtime-parse one untrusted chunk. `level`/`char_start`/`char_end`/
 * `sha256` aliases are accepted only when they agree with the
 * canonical field; any conflict or malformed field fails closed.
 */
function parseChunk(raw: unknown): ParsedChunk | null {
  if (!isRecord(raw)) return null;
  // Every field read exactly once into locals (flipping getters
  // cannot present one case/level/offset to validation and another
  // to binding). Overclaim declarations fail closed as malformed:
  // real Level A is 0 and no badge may be caller-declared.
  const {
    chunkId, caseId, text, canonicalText, quarantined,
    officialVerifiedBadge, verified,
  } = raw;
  const authenticationLevel = raw.authenticationLevel;
  const levelAlias = raw.level;
  const level = authenticationLevel ?? levelAlias;
  if (
    authenticationLevel !== undefined &&
    levelAlias !== undefined &&
    authenticationLevel !== levelAlias
  ) return null;
  const charStartRaw = raw.charStart;
  const charStartAlias = raw.char_start;
  const charEndRaw = raw.charEnd;
  const charEndAlias = raw.char_end;
  const charStart = charStartRaw ?? charStartAlias;
  const charEnd = charEndRaw ?? charEndAlias;
  if (
    (charStartRaw !== undefined && charStartAlias !== undefined && charStartRaw !== charStartAlias) ||
    (charEndRaw !== undefined && charEndAlias !== undefined && charEndRaw !== charEndAlias)
  ) return null;
  const canonicalSha256Raw = raw.canonicalSha256;
  const sha256Alias = raw.sha256;
  const canonicalSha256 = canonicalSha256Raw ?? sha256Alias;
  if (
    canonicalSha256Raw !== undefined &&
    sha256Alias !== undefined &&
    canonicalSha256Raw !== sha256Alias
  ) return null;
  if (
    (officialVerifiedBadge !== undefined && officialVerifiedBadge !== false) ||
    (verified !== undefined && verified !== false) ||
    !isExactId(chunkId) ||
    !isExactId(caseId) ||
    typeof level !== 'string' ||
    !LEVELS.has(level) ||
    typeof text !== 'string' ||
    text.length === 0 ||
    text.length > MAX_PROVENANCE_CHUNK_CHARS ||
    typeof canonicalText !== 'string' ||
    canonicalText.length === 0 ||
    canonicalText.length > MAX_PROVENANCE_CANONICAL_CHARS ||
    charStart === undefined ||
    charEnd === undefined ||
    (quarantined !== undefined && typeof quarantined !== 'boolean') ||
    (canonicalSha256 !== undefined &&
      (typeof canonicalSha256 !== 'string' || !SHA256_HEX.test(canonicalSha256)))
  ) return null;
  return {
    chunkId,
    caseId,
    level: level as AuthenticationLevel,
    text,
    canonicalText,
    charStart,
    charEnd,
    quarantined: quarantined === true,
    ...(canonicalSha256 !== undefined ? { canonicalSha256 } : {}),
  };
}

/**
 * Bind every retrieved chunk to the frozen manifest. Input is
 * untrusted (`unknown`): `{ provider: 'off', manifest, chunks }`.
 * The whole set is `bound` only when every chunk binds; otherwise
 * `rejected` with per-chunk reason codes and honest counts.
 */
export function verifyRagProvenance(input: unknown): RagProvenanceResult {
  try {
    return verifyRagProvenanceSnapshot(input);
  } catch {
    // Throwing getters / unreadable input fail closed as rejected.
    return rejectedGlobal(['INVALID_INPUT'], 0);
  }
}

function verifyRagProvenanceSnapshot(input: unknown): RagProvenanceResult {
  if (!isRecord(input)) return rejectedGlobal(['INVALID_INPUT'], 0);
  // Snapshot top-level fields exactly once; copy the chunks array so
  // a flipping getter cannot swap the retrieval set mid-check.
  const snap: Record<string, unknown> = { ...input };
  const chunks = Array.isArray(snap.chunks) ? snap.chunks.slice() : null;
  const totalChunks = chunks ? chunks.length : 0;
  // Bogus overclaim declarations fail closed; a caller-declared
  // outcome is never accepted as evidence.
  if (
    (snap.gate0 !== undefined && snap.gate0 !== 'open') ||
    (snap.commercialUse !== undefined && snap.commercialUse !== false) ||
    (snap.levelACount !== undefined && snap.levelACount !== 0) ||
    (snap.officialVerifiedBadgeAllowed !== undefined &&
      snap.officialVerifiedBadgeAllowed !== false) ||
    (snap.verified !== undefined && snap.verified !== false) ||
    snap.status !== undefined
  ) {
    return rejectedGlobal(['INVALID_INPUT'], totalChunks);
  }
  // External AI stays OFF: provenance is only ever checked for a
  // retrieval set whose generation path is declared off.
  if (snap.provider !== 'off') return rejectedGlobal(['PROVIDER_NOT_OFF'], totalChunks);
  if (!chunks) return rejectedGlobal(['INVALID_INPUT'], 0);
  if (chunks.length === 0) return rejectedGlobal(['EMPTY_RETRIEVAL'], 0);
  if (chunks.length > MAX_PROVENANCE_CHUNKS) {
    return rejectedGlobal(['INVALID_INPUT'], totalChunks);
  }

  const validated = validateManifest(snap.manifest);
  if ('reasons' in validated) return rejectedGlobal(validated.reasons, totalChunks);
  const { manifest, byCaseId } = validated;
  const badgeAllowed = (manifest.officialVerifiedBadgeAllowed as boolean) === true;

  const seenChunkIds = new Set<string>();
  const chunksPerCase = new Map<string, number>();
  const boundCases = new Set<string>();
  const counts = zeroCounts(totalChunks, manifest.entries.length);
  counts.rejectedChunks = 0;

  const chunkResults: ProvenanceChunkResult[] = chunks.map((raw, index) => {
    const parsed = parseChunk(raw);
    if (!parsed) {
      counts.rejectedChunks += 1;
      return Object.freeze({
        index,
        status: 'rejected' as const,
        level: null,
        officialVerifiedBadge: false,
        reasons: Object.freeze(['MALFORMED_CHUNK']) as unknown as ProvenanceReasonCode[],
      });
    }

    const reasons: ProvenanceReasonCode[] = [];
    let chunkOffsetCode: string | undefined;

    if (seenChunkIds.has(parsed.chunkId)) reasons.push('DUPLICATE_CHUNK_ID');
    seenChunkIds.add(parsed.chunkId);

    const entry = byCaseId.get(parsed.caseId);
    if (!entry) reasons.push('UNKNOWN_CASE_ID');

    if (
      parsed.level === 'D' ||
      parsed.quarantined ||
      entry?.level === 'D' ||
      entry?.quarantined === true
    ) {
      reasons.push('LEVEL_D_OR_QUARANTINED');
    }
    if (entry && parsed.level !== entry.level) reasons.push('LEVEL_MISMATCH');

    const computedHash = hashCorpusText(parsed.canonicalText);
    if (
      (entry && computedHash !== entry.sha256) ||
      (parsed.canonicalSha256 !== undefined &&
        (parsed.canonicalSha256 !== computedHash ||
          (entry !== undefined && parsed.canonicalSha256 !== entry.sha256)))
    ) {
      reasons.push('CANONICAL_HASH_MISMATCH');
    }

    const slice = verifyChunkAgainstCanonical(parsed.canonicalText, {
      text: parsed.text,
      char_start: parsed.charStart,
      char_end: parsed.charEnd,
    });
    if (!slice.ok) {
      reasons.push('CHUNK_OFFSET_MISMATCH');
      chunkOffsetCode = slice.code;
    }

    if (entry) {
      const seenForCase = (chunksPerCase.get(parsed.caseId) ?? 0) + 1;
      chunksPerCase.set(parsed.caseId, seenForCase);
      if (seenForCase > entry.chunkCount) reasons.push('CHUNK_COUNT_EXCEEDED');
    }

    const bound = reasons.length === 0;
    const officialVerifiedBadge =
      bound && parsed.level === 'A' && entry?.level === 'A' && badgeAllowed;
    if (bound) {
      counts.boundChunks += 1;
      boundCases.add(parsed.caseId);
      if (parsed.level === 'A') counts.boundLevelA += 1;
      else if (parsed.level === 'B') counts.boundLevelB += 1;
      else if (parsed.level === 'C') counts.boundLevelC += 1;
      if (officialVerifiedBadge) counts.officialVerifiedBadgeCount += 1;
    } else {
      counts.rejectedChunks += 1;
    }
    return Object.freeze({
      index,
      status: bound ? ('bound' as const) : ('rejected' as const),
      level: parsed.level,
      officialVerifiedBadge,
      reasons: Object.freeze(reasons) as unknown as ProvenanceReasonCode[],
      ...(chunkOffsetCode !== undefined ? { chunkOffsetCode } : {}),
    });
  });

  counts.distinctBoundCases = boundCases.size;
  return Object.freeze({
    status: counts.rejectedChunks === 0 ? ('bound' as const) : ('rejected' as const),
    provider: 'off' as const,
    gate0: 'open' as const,
    commercialUse: false as const,
    reasons: Object.freeze([]) as unknown as ProvenanceReasonCode[],
    counts: Object.freeze(counts),
    chunks: Object.freeze(chunkResults) as unknown as ProvenanceChunkResult[],
  });
}

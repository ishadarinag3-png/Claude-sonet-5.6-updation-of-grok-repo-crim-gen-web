/**
 * Corpus reconciliation manifest verifier — data-pipeline infrastructure.
 *
 * Deterministic, counts-only verification over INJECTED manifest records.
 * Complements lib/corpus-freeze.server.ts (freeze/reconcile/leak over a
 * frozen manifest), which does not check pipeline arithmetic, unique-
 * judgment counting, Level A evidence, or aggregate chunk offsets.
 *
 * Rules enforced (fail-closed; every breach is a coded failure):
 *  - fetched === extracted + rejected + quarantined
 *  - unique judgments dedupe by (caseId, canonicalTextHash) over extracted
 *    canonical records only; duplicates, translations and chunks never
 *    count as unique judgments or inflate level counts
 *  - one caseId with two different canonicalTextHash values among extracted
 *    canonical records (variant 'canonical' or omitted) is a conflict, not
 *    two judgments: CONFLICTING_CANONICAL_HASH_FOR_CASE, counted as excess
 *    distinct hashes per case; the ambiguous case contributes no unique
 *    judgment and no level count. Same caseId+hash repeats are duplicates.
 *    'translation'/'duplicate' variants, rejected and quarantined records
 *    are outside this check, so a translation's different hash never
 *    false-positives. The record model carries no court/date fields; the
 *    only per-pair metadata is level, checked by
 *    INCONSISTENT_LEVEL_FOR_JUDGMENT for a repeated (caseId, hash) pair.
 *  - Level A/B/C counted over unique judgments, Level D over unique
 *    quarantined judgments; Level A requires official-match evidence
 *  - quarantined id in the publishable set (or flagged publishable) = leak
 *  - chunk offsets: 0 <= start < end <= textLength (code points, matching
 *    lib/chunk-offsets.ts), optional non-overlap
 *  - malformed records / duplicate record ids fail closed
 *
 * Synthetic fixtures only: this integrates no corpus, publishes nothing,
 * and makes no coverage claim. Gate 0 remains open and the real Level A
 * count remains 0; a synthetic Level A fixture never earns a badge.
 * The report carries counts and failure codes only — no ids, case ids,
 * hashes or text.
 */
import type { AuthenticationLevel } from './judgment-search-contract';

export type CorpusDisposition = 'extracted' | 'rejected' | 'quarantined';
export type CorpusVariant = 'canonical' | 'duplicate' | 'translation';

export interface CorpusChunkRange {
  id?: string;
  /** Unicode code-point offsets, half-open [start, end). */
  start: number;
  end: number;
}

export interface CorpusManifestRecord {
  id: string;
  caseId: string;
  disposition: CorpusDisposition;
  level?: AuthenticationLevel;
  /** SHA-256 hex (64 lower-case chars) of canonical text. */
  canonicalTextHash?: string;
  /** Required non-empty for any record claiming Level A. */
  officialMatchEvidence?: string | null;
  variant?: CorpusVariant;
  publishable?: boolean;
  /** Canonical text length in Unicode code points. */
  textLength?: number;
  chunks?: CorpusChunkRange[];
}

export interface CorpusReconciliationInput {
  synthetic: true;
  fetchedCount: number;
  records: readonly CorpusManifestRecord[];
  publishableIds?: readonly string[];
  requireNonOverlappingChunks?: boolean;
}

export type CorpusReconciliationFailureCode =
  | 'MALFORMED_INPUT'
  | 'NOT_SYNTHETIC'
  | 'MALFORMED_RECORD'
  | 'DUPLICATE_RECORD_ID'
  | 'FETCHED_ARITHMETIC_MISMATCH'
  | 'EXTRACTED_LEVEL_D'
  | 'QUARANTINED_LEVEL_NOT_D'
  | 'LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE'
  | 'INCONSISTENT_LEVEL_FOR_JUDGMENT'
  | 'CONFLICTING_CANONICAL_HASH_FOR_CASE'
  | 'QUARANTINE_LEAK'
  | 'PUBLISHABLE_UNKNOWN_ID'
  | 'PUBLISHABLE_NOT_EXTRACTED'
  | 'CHUNK_TEXT_LENGTH_MISSING'
  | 'CHUNK_OFFSET_INVALID'
  | 'CHUNK_OVERLAP'
  | 'DUPLICATE_CHUNK_ID';

export interface CorpusReconciliationReport {
  ok: boolean;
  synthetic: true;
  commercialUse: false;
  gate0: 'open';
  officialVerifiedBadgeAllowed: false;
  counts: {
    fetched: number;
    records: number;
    extracted: number;
    rejected: number;
    quarantined: number;
    uniqueJudgments: number;
    duplicateOrTranslationRecords: number;
    duplicateCanonicalRecords: number;
    chunks: number;
    publishable: number;
    uniqueLevelCounts: { A: number; B: number; C: number; D: number };
  };
  failures: { code: CorpusReconciliationFailureCode; count: number }[];
}

const LEVELS: ReadonlySet<string> = new Set(['A', 'B', 'C', 'D']);
const DISPOSITIONS: ReadonlySet<string> = new Set(['extracted', 'rejected', 'quarantined']);
const VARIANTS: ReadonlySet<string> = new Set(['canonical', 'duplicate', 'translation']);
const SHA256_HEX = /^[a-f0-9]{64}$/;
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const MAX_ID_CHARS = 256;
const MAX_RECORDS = 100_000;
const INPUT_FIELDS: ReadonlySet<string> = new Set([
  'synthetic', 'fetchedCount', 'records', 'publishableIds', 'requireNonOverlappingChunks',
]);
const RECORD_FIELDS: ReadonlySet<string> = new Set([
  'id', 'caseId', 'disposition', 'level', 'canonicalTextHash',
  'officialMatchEvidence', 'variant', 'publishable', 'textLength', 'chunks',
]);
const CHUNK_FIELDS: ReadonlySet<string> = new Set(['id', 'start', 'end']);
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
/** Exact id: non-empty, unpadded, bounded, no control characters. */
function isExactId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_CHARS
    && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
}

export function verifyCorpusReconciliation(
  rawInput: CorpusReconciliationInput,
): CorpusReconciliationReport {
  // Snapshot input, records and chunks exactly once: flipping getters
  // cannot present one disposition/level to counting and another to the
  // publishable/leak checks. Throwing getters fail closed.
  let input: CorpusReconciliationInput;
  try {
    if (!isRecord(rawInput)) {
      const counts0: CorpusReconciliationReport['counts'] = {
        fetched: 0, records: 0, extracted: 0, rejected: 0, quarantined: 0,
        uniqueJudgments: 0, duplicateOrTranslationRecords: 0,
        duplicateCanonicalRecords: 0, chunks: 0, publishable: 0,
        uniqueLevelCounts: { A: 0, B: 0, C: 0, D: 0 },
      };
      return finish(counts0, new Map([['MALFORMED_INPUT', 1]]));
    }
    const snap: Record<string, unknown> = { ...rawInput };
    if (Array.isArray(snap.records)) {
      snap.records = (snap.records as unknown[]).map((r) => {
        if (!isRecord(r)) return r;
        const rec: Record<string, unknown> = { ...r };
        if (Array.isArray(rec.chunks)) {
          rec.chunks = (rec.chunks as unknown[]).map((c) => (isRecord(c) ? { ...c } : c));
        }
        return rec;
      });
    }
    if (Array.isArray(snap.publishableIds)) snap.publishableIds = [...snap.publishableIds];
    input = snap as unknown as CorpusReconciliationInput;
  } catch {
    const counts0: CorpusReconciliationReport['counts'] = {
      fetched: 0, records: 0, extracted: 0, rejected: 0, quarantined: 0,
      uniqueJudgments: 0, duplicateOrTranslationRecords: 0,
      duplicateCanonicalRecords: 0, chunks: 0, publishable: 0,
      uniqueLevelCounts: { A: 0, B: 0, C: 0, D: 0 },
    };
    return finish(counts0, new Map([['MALFORMED_INPUT', 1]]));
  }
  const failureCounts = new Map<CorpusReconciliationFailureCode, number>();
  const fail = (code: CorpusReconciliationFailureCode, n = 1) =>
    failureCounts.set(code, (failureCounts.get(code) ?? 0) + n);

  const counts: CorpusReconciliationReport['counts'] = {
    fetched: 0, records: 0, extracted: 0, rejected: 0, quarantined: 0,
    uniqueJudgments: 0, duplicateOrTranslationRecords: 0,
    duplicateCanonicalRecords: 0, chunks: 0, publishable: 0,
    uniqueLevelCounts: { A: 0, B: 0, C: 0, D: 0 },
  };

  if (!Array.isArray(input.records) || input.records.length > MAX_RECORDS) {
    fail('MALFORMED_INPUT');
    return finish(counts, failureCounts);
  }
  if (Object.keys(input).some((k) => !INPUT_FIELDS.has(k))) fail('MALFORMED_INPUT');
  if (input.requireNonOverlappingChunks !== undefined
    && typeof input.requireNonOverlappingChunks !== 'boolean') {
    fail('MALFORMED_INPUT');
  }
  if (input.synthetic !== true) fail('NOT_SYNTHETIC');
  if (!Number.isSafeInteger(input.fetchedCount) || input.fetchedCount < 0) {
    fail('MALFORMED_INPUT');
  } else {
    counts.fetched = input.fetchedCount;
  }
  counts.records = input.records.length;

  const seenIds = new Set<string>();
  const byId = new Map<string, CorpusManifestRecord>();
  // Unique judgment key -> level (extracted canonical / quarantined canonical).
  const uniqueExtracted = new Map<string, { caseId: string; level: AuthenticationLevel; evidenced: boolean }>();
  // caseId -> distinct canonical hashes among extracted canonical records.
  const canonicalHashesByCase = new Map<string, Set<string>>();
  const uniqueQuarantined = new Set<string>();
  let canonicalExtracted = 0;

  for (const rawRecord of input.records) {
    const record = rawRecord as CorpusManifestRecord;
    if (!isRecord(rawRecord) || !isExactId(record.id)
      || !isExactId(record.caseId) || !DISPOSITIONS.has(record.disposition)
      || (record.level !== undefined && !LEVELS.has(record.level))
      || (record.variant !== undefined && !VARIANTS.has(record.variant))
      || (record.publishable !== undefined && typeof record.publishable !== 'boolean')
      || (record.officialMatchEvidence !== undefined
        && record.officialMatchEvidence !== null
        && typeof record.officialMatchEvidence !== 'string')
      || (record.textLength !== undefined
        && !(Number.isSafeInteger(record.textLength) && (record.textLength as number) >= 0))
      || Object.keys(record).some((k) => !RECORD_FIELDS.has(k))) {
      fail('MALFORMED_RECORD');
      continue;
    }
    if (seenIds.has(record.id)) { fail('DUPLICATE_RECORD_ID'); continue; }
    seenIds.add(record.id);
    byId.set(record.id, record);
    if (record.disposition === 'extracted') counts.extracted += 1;
    else if (record.disposition === 'rejected') counts.rejected += 1;
    else counts.quarantined += 1;

    const variant = record.variant ?? 'canonical';
    const needsHash = record.disposition !== 'rejected';
    if (needsHash && !(typeof record.canonicalTextHash === 'string'
      && SHA256_HEX.test(record.canonicalTextHash))) {
      fail('MALFORMED_RECORD');
      continue;
    }
    if (record.level === 'A' && !nonEmpty(record.officialMatchEvidence)) {
      fail('LEVEL_A_WITHOUT_OFFICIAL_MATCH_EVIDENCE');
    }
    if (record.disposition === 'extracted' && record.level === 'D') fail('EXTRACTED_LEVEL_D');
    if (record.disposition === 'extracted' && record.level === undefined) fail('MALFORMED_RECORD');
    if (record.disposition === 'quarantined' && record.level !== undefined && record.level !== 'D') {
      fail('QUARANTINED_LEVEL_NOT_D');
    }
    if (record.disposition === 'quarantined' && record.publishable === true) fail('QUARANTINE_LEAK');
    if (record.disposition === 'rejected' && record.publishable === true) {
      fail('PUBLISHABLE_NOT_EXTRACTED');
    }

    if (variant !== 'canonical' && record.disposition === 'extracted') {
      counts.duplicateOrTranslationRecords += 1;
    }
    if (variant === 'canonical' && record.disposition === 'extracted') {
      const hashes = canonicalHashesByCase.get(record.caseId) ?? new Set<string>();
      hashes.add(record.canonicalTextHash as string);
      canonicalHashesByCase.set(record.caseId, hashes);
    }
    if (variant === 'canonical' && record.disposition === 'extracted'
      && record.level !== undefined && record.level !== 'D') {
      canonicalExtracted += 1;
      const key = JSON.stringify([record.caseId, record.canonicalTextHash]);
      const evidenced = record.level !== 'A' || nonEmpty(record.officialMatchEvidence);
      const prior = uniqueExtracted.get(key);
      if (prior === undefined) uniqueExtracted.set(key, { caseId: record.caseId, level: record.level, evidenced });
      else {
        if (prior.level !== record.level) fail('INCONSISTENT_LEVEL_FOR_JUDGMENT');
        prior.evidenced = prior.evidenced && evidenced;
      }
    }
    if (variant === 'canonical' && record.disposition === 'quarantined') {
      uniqueQuarantined.add(JSON.stringify([record.caseId, record.canonicalTextHash]));
    }

    if (record.chunks !== undefined) {
      if (!Array.isArray(record.chunks)) { fail('MALFORMED_RECORD'); continue; }
      counts.chunks += record.chunks.length;
      if (record.chunks.length > 0
        && !(Number.isSafeInteger(record.textLength) && (record.textLength as number) >= 0)) {
        fail('CHUNK_TEXT_LENGTH_MISSING');
        continue;
      }
      const chunkIds = new Set<string>();
      const ranges: CorpusChunkRange[] = [];
      for (const chunk of record.chunks) {
        if (isRecord(chunk) && Object.keys(chunk).some((k) => !CHUNK_FIELDS.has(k))) {
          fail('MALFORMED_RECORD');
        }
        if (chunk?.id !== undefined) {
          if (!isExactId(chunk.id)) fail('MALFORMED_RECORD');
          else {
            if (chunkIds.has(chunk.id)) fail('DUPLICATE_CHUNK_ID');
            chunkIds.add(chunk.id);
          }
        }
        const valid = chunk && Number.isSafeInteger(chunk.start)
          && Number.isSafeInteger(chunk.end)
          && chunk.start >= 0 && chunk.start < chunk.end
          && chunk.end <= (record.textLength as number);
        if (!valid) fail('CHUNK_OFFSET_INVALID');
        else ranges.push(chunk);
      }
      if (input.requireNonOverlappingChunks) {
        const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
        for (let i = 1; i < sorted.length; i += 1) {
          if (sorted[i].start < sorted[i - 1].end) fail('CHUNK_OVERLAP');
        }
      }
    }
  }

  if (!failureCounts.has('MALFORMED_INPUT')
    && counts.fetched !== counts.extracted + counts.rejected + counts.quarantined) {
    fail('FETCHED_ARITHMETIC_MISMATCH');
  }

  const conflictingCases = new Set<string>();
  for (const [caseId, hashes] of canonicalHashesByCase) {
    if (hashes.size > 1) {
      conflictingCases.add(caseId);
      fail('CONFLICTING_CANONICAL_HASH_FOR_CASE', hashes.size - 1);
    }
  }
  // Conflicting cases are ambiguous: excluded from unique/level counts.
  // Duplicate = extra record for an already-seen (caseId, hash) pair.
  counts.duplicateCanonicalRecords = canonicalExtracted - uniqueExtracted.size;
  for (const { caseId, level, evidenced } of uniqueExtracted.values()) {
    if (conflictingCases.has(caseId)) continue;
    counts.uniqueJudgments += 1;
    // Unevidenced Level A already failed above; never count it as A.
    if (level === 'A' && !evidenced) continue;
    counts.uniqueLevelCounts[level] += 1;
  }
  counts.uniqueLevelCounts.D = uniqueQuarantined.size;

  const publishableIds = input.publishableIds ?? [];
  if (!Array.isArray(publishableIds)) {
    fail('MALFORMED_INPUT');
  } else {
    const uniquePublishable = new Set(publishableIds);
    counts.publishable = uniquePublishable.size;
    for (const id of uniquePublishable) {
      const record = typeof id === 'string' ? byId.get(id) : undefined;
      if (!record) fail('PUBLISHABLE_UNKNOWN_ID');
      else if (record.disposition === 'quarantined') fail('QUARANTINE_LEAK');
      else if (record.disposition !== 'extracted') fail('PUBLISHABLE_NOT_EXTRACTED');
    }
  }

  return finish(counts, failureCounts);
}

function finish(
  counts: CorpusReconciliationReport['counts'],
  failureCounts: Map<CorpusReconciliationFailureCode, number>,
): CorpusReconciliationReport {
  const failures = [...failureCounts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => (a.code < b.code ? -1 : 1));
  return {
    ok: failures.length === 0,
    synthetic: true,
    commercialUse: false,
    gate0: 'open',
    officialVerifiedBadgeAllowed: false,
    counts,
    failures,
  };
}

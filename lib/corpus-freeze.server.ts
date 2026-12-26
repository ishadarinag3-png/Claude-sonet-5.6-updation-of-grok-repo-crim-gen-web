/**
 * Corpus freeze / reconciliation / read-only integration interface.
 *
 * Infrastructure only, synthetic fixtures only. This module does NOT
 * integrate the judgment pilot, does NOT authorise bulk ingestion or
 * commercial use, and makes no coverage or official-verified claim:
 * Gate 0 (source legality / privacy / counsel) remains open and the
 * real Level A count remains 0. A frozen manifest is evidence about
 * exactly the records handed to it — nothing more.
 *
 * Level semantics follow lib/judgment-search-contract.ts:
 * A official-matched, B reputable bulk, C secondary, D quarantined
 * (never searchable). Searchable = A+B+C; quarantined = D.
 */
import { createHash } from 'node:crypto';
import type { AuthenticationLevel } from './judgment-search-contract';

export class CorpusFreezeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorpusFreezeError';
  }
}

export interface CorpusRecordInput {
  id: string;
  level: AuthenticationLevel;
  /** Canonical text; hashed with SHA-256 (UTF-8) when present. */
  text?: string;
  /** Precomputed SHA-256 hex of canonical text; must match text if both given. */
  sha256?: string;
  chunkCount?: number;
  quarantineReason?: string;
}

export interface CorpusManifestEntry {
  id: string;
  level: AuthenticationLevel;
  sha256: string;
  chunkCount: number;
  quarantined: boolean;
}

export interface CorpusCounts {
  total: number;
  levelA: number;
  levelB: number;
  levelC: number;
  levelD: number;
  quarantined: number;
  searchable: number;
  chunks: number;
  searchableChunks: number;
  quarantinedChunks: number;
}

export interface CorpusFreezeManifest {
  version: 1;
  corpusId: string;
  frozenAt: string;
  synthetic: true;
  commercialUse: false;
  gate0: 'open';
  /** Synthetic fixtures can never carry an official-verified badge. */
  officialVerifiedBadgeAllowed: false;
  counts: CorpusCounts;
  entries: CorpusManifestEntry[];
  manifestHash: string;
}

const LEVELS: ReadonlySet<string> = new Set(['A', 'B', 'C', 'D']);
const SHA256_HEX = /^[a-f0-9]{64}$/;
const MAX_ID_CHARS = 256;
const MAX_RECORDS = 100_000;
const MAX_CHUNKS_PER_RECORD = 1_000_000;
const RECORD_FIELDS: ReadonlySet<string> = new Set([
  'id', 'level', 'text', 'sha256', 'chunkCount', 'quarantineReason',
]);
const ENTRY_FIELDS: ReadonlySet<string> = new Set([
  'id', 'level', 'sha256', 'chunkCount', 'quarantined',
]);
const MANIFEST_FIELDS: ReadonlySet<string> = new Set([
  'version', 'corpusId', 'frozenAt', 'synthetic', 'commercialUse', 'gate0',
  'officialVerifiedBadgeAllowed', 'counts', 'entries', 'manifestHash',
]);
const COUNT_FIELDS = [
  'total', 'levelA', 'levelB', 'levelC', 'levelD',
  'quarantined', 'searchable', 'chunks', 'searchableChunks', 'quarantinedChunks',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Exact id: non-empty, unpadded, bounded, no control characters. */
function isExactId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
    && value.length <= MAX_ID_CHARS && value.trim() === value
    && !/[\u0000-\u001f\u007f]/.test(value);
}

/** Strict ISO date-time string (a bare date or coerced number is refused). */
function isIsoDateTime(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && !Number.isNaN(Date.parse(value));
}

export function hashCorpusText(text: string): string {
  if (typeof text !== 'string') {
    throw new CorpusFreezeError('Corpus text must be a string.');
  }
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normalizeRecord(rawRecord: CorpusRecordInput): CorpusManifestEntry {
  // Snapshot once: a flipping getter cannot present one id/level/hash
  // to the checks and another to the manifest entry.
  if (!isRecord(rawRecord)) {
    throw new CorpusFreezeError('Corpus record must be an object.');
  }
  const record = { ...rawRecord } as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!RECORD_FIELDS.has(key)) {
      throw new CorpusFreezeError('Corpus record has unknown fields; refusing.');
    }
  }
  const { id, level, text, sha256: suppliedSha, quarantineReason } = record;
  if (!isExactId(id)) {
    throw new CorpusFreezeError('Corpus record id must be a non-empty exact string.');
  }
  if (typeof level !== 'string' || !LEVELS.has(level)) {
    throw new CorpusFreezeError(`Corpus record ${id} has invalid level.`);
  }
  const chunkCount = record.chunkCount ?? 0;
  if (!Number.isSafeInteger(chunkCount) || (chunkCount as number) < 0
    || (chunkCount as number) > MAX_CHUNKS_PER_RECORD) {
    throw new CorpusFreezeError(`Corpus record ${id} has invalid chunkCount.`);
  }
  if (quarantineReason !== undefined
    && (typeof quarantineReason !== 'string' || !quarantineReason.trim()
      || quarantineReason.length > MAX_ID_CHARS)) {
    throw new CorpusFreezeError(`Corpus record ${id} has invalid quarantineReason.`);
  }
  let sha256: string;
  if (text !== undefined) {
    if (typeof text !== 'string') {
      throw new CorpusFreezeError(`Corpus record ${id} text must be a string.`);
    }
    sha256 = hashCorpusText(text);
    if (suppliedSha !== undefined && suppliedSha !== sha256) {
      throw new CorpusFreezeError(`Corpus record ${id} hash mismatch: supplied sha256 does not match text.`);
    }
  } else if (typeof suppliedSha === 'string' && SHA256_HEX.test(suppliedSha)) {
    sha256 = suppliedSha;
  } else {
    throw new CorpusFreezeError(`Corpus record ${id} must supply text or sha256 (64-char hex).`);
  }
  return {
    id,
    level: level as AuthenticationLevel,
    sha256,
    chunkCount: chunkCount as number,
    quarantined: level === 'D',
  };
}

function normalizeAll(records: CorpusRecordInput[]): CorpusManifestEntry[] {
  if (!Array.isArray(records) || records.length > MAX_RECORDS) {
    throw new CorpusFreezeError('Corpus records must be an array within bounds.');
  }
  const seen = new Set<string>();
  const entries = records.map((record) => {
    const entry = normalizeRecord(record);
    if (seen.has(entry.id)) {
      throw new CorpusFreezeError(`Duplicate corpus record id: ${entry.id}`);
    }
    seen.add(entry.id);
    return entry;
  });
  return entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function countEntries(entries: CorpusManifestEntry[]): CorpusCounts {
  const counts: CorpusCounts = {
    total: entries.length, levelA: 0, levelB: 0, levelC: 0, levelD: 0,
    quarantined: 0, searchable: 0, chunks: 0, searchableChunks: 0, quarantinedChunks: 0,
  };
  for (const e of entries) {
    if (e.level === 'A') counts.levelA += 1;
    else if (e.level === 'B') counts.levelB += 1;
    else if (e.level === 'C') counts.levelC += 1;
    else counts.levelD += 1;
    counts.chunks += e.chunkCount;
    if (e.quarantined) {
      counts.quarantined += 1;
      counts.quarantinedChunks += e.chunkCount;
    } else {
      counts.searchable += 1;
      counts.searchableChunks += e.chunkCount;
    }
  }
  return counts;
}

function manifestHashFor(corpusId: string, frozenAt: string, entries: CorpusManifestEntry[], counts: CorpusCounts): string {
  // Stable serialisation: entries are id-sorted, keys written in fixed order.
  const payload = JSON.stringify({ version: 1, corpusId, frozenAt, counts, entries });
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function buildCorpusFreeze(input: {
  corpusId: string;
  frozenAt: string;
  records: CorpusRecordInput[];
}): CorpusFreezeManifest {
  if (!isRecord(input)) throw new CorpusFreezeError('Corpus freeze input must be an object.');
  const { corpusId, frozenAt, records } = { ...input };
  if (!isExactId(corpusId)) throw new CorpusFreezeError('corpusId must be a non-empty exact string.');
  if (!isIsoDateTime(frozenAt)) {
    throw new CorpusFreezeError('frozenAt must be a valid ISO date-time.');
  }
  const entries = normalizeAll(records);
  const counts = countEntries(entries);
  return {
    version: 1,
    corpusId,
    frozenAt,
    synthetic: true,
    commercialUse: false,
    gate0: 'open',
    officialVerifiedBadgeAllowed: false,
    counts,
    entries,
    manifestHash: manifestHashFor(corpusId, frozenAt, entries, counts),
  };
}

/**
 * Snapshot a manifest exactly once (entries and counts copied field by
 * field) so flipping getters cannot pass verification with one corpus
 * and serve another. Malformed shapes snapshot to null.
 */
function snapshotManifest(manifest: unknown): Record<string, unknown> | null {
  if (!isRecord(manifest)) return null;
  const snap: Record<string, unknown> = { ...manifest };
  if (Array.isArray(snap.entries)) {
    snap.entries = snap.entries.map((e) => (isRecord(e) ? { ...e } : e));
  }
  if (isRecord(snap.counts)) snap.counts = { ...snap.counts };
  return snap;
}

function verifySnapshot(snap: Record<string, unknown> | null): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (snap === null) return { ok: false, errors: ['manifest must be an object'] };
  for (const key of Object.keys(snap)) {
    if (!MANIFEST_FIELDS.has(key)) errors.push('manifest has unknown fields');
  }
  if (snap.version !== 1) errors.push('manifest version must be 1');
  if (!isExactId(snap.corpusId)) errors.push('manifest corpusId must be a non-empty exact string');
  if (!isIsoDateTime(snap.frozenAt)) errors.push('manifest frozenAt must be a valid ISO date-time');
  if (snap.synthetic !== true) errors.push('manifest must be labelled synthetic');
  if (snap.commercialUse !== false) errors.push('manifest must not claim commercial use');
  if (snap.gate0 !== 'open') errors.push('manifest must record Gate 0 open');
  if (snap.officialVerifiedBadgeAllowed !== false) errors.push('synthetic manifest must not allow official-verified badge');
  if (typeof snap.manifestHash !== 'string' || !SHA256_HEX.test(snap.manifestHash)) {
    errors.push('manifestHash must be 64-char lower-case hex');
  }
  if (!Array.isArray(snap.entries) || snap.entries.length > MAX_RECORDS) {
    errors.push('manifest entries must be an array within bounds');
    return { ok: false, errors };
  }
  const entries: CorpusManifestEntry[] = [];
  for (const raw of snap.entries as unknown[]) {
    if (!isRecord(raw)) { errors.push('manifest entry must be an object'); continue; }
    for (const key of Object.keys(raw)) {
      if (!ENTRY_FIELDS.has(key)) errors.push('manifest entry has unknown fields');
    }
    if (!isExactId(raw.id)) errors.push('manifest entry id must be a non-empty exact string');
    if (typeof raw.level !== 'string' || !LEVELS.has(raw.level)) errors.push('manifest entry invalid level');
    if (typeof raw.sha256 !== 'string' || !SHA256_HEX.test(raw.sha256)) errors.push('manifest entry invalid sha256');
    if (!Number.isSafeInteger(raw.chunkCount) || (raw.chunkCount as number) < 0
      || (raw.chunkCount as number) > MAX_CHUNKS_PER_RECORD) {
      errors.push('manifest entry invalid chunkCount');
    }
    if (typeof raw.quarantined !== 'boolean' || raw.quarantined !== (raw.level === 'D')) {
      errors.push('manifest entry quarantine flag inconsistent with level');
    }
    entries.push(raw as unknown as CorpusManifestEntry);
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = new Set(entries.map((e) => e.id));
  if (ids.size !== entries.length) errors.push('duplicate entry ids in manifest');
  if (!isRecord(snap.counts)) {
    errors.push('manifest counts must be an object');
    return { ok: false, errors };
  }
  for (const key of Object.keys(snap.counts)) {
    if (!(COUNT_FIELDS as readonly string[]).includes(key)) errors.push('manifest counts have unknown fields');
  }
  for (const field of COUNT_FIELDS) {
    if (!Number.isSafeInteger(snap.counts[field]) || (snap.counts[field] as number) < 0) {
      errors.push(`manifest count ${field} must be a non-negative integer`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  const counts = countEntries(entries);
  if (COUNT_FIELDS.some((f) => counts[f] !== (snap.counts as Record<string, unknown>)[f])) {
    errors.push('counts do not match entries');
  }
  const expected = manifestHashFor(
    snap.corpusId as string, snap.frozenAt as string, entries, counts,
  );
  if (expected !== snap.manifestHash) errors.push('manifestHash does not match manifest contents');
  return { ok: errors.length === 0, errors };
}

export function verifyCorpusFreeze(manifest: CorpusFreezeManifest): { ok: boolean; errors: string[] } {
  try {
    return verifySnapshot(snapshotManifest(manifest));
  } catch {
    return { ok: false, errors: ['manifest could not be read; failing closed'] };
  }
}

export interface CorpusReconciliation {
  ok: boolean;
  missingIds: string[];
  extraIds: string[];
  changedIds: string[];
  levelChanges: { id: string; expected: AuthenticationLevel; actual: AuthenticationLevel }[];
  expectedCounts: CorpusCounts;
  actualCounts: CorpusCounts;
}

export function reconcileCorpusFreeze(
  manifest: CorpusFreezeManifest,
  actualRecords: CorpusRecordInput[],
): CorpusReconciliation {
  const snap = snapshotManifest(manifest);
  const verification = verifySnapshot(snap);
  if (!verification.ok || snap === null) {
    throw new CorpusFreezeError(`Cannot reconcile against invalid manifest: ${verification.errors.join('; ')}`);
  }
  const expectedEntries = snap.entries as CorpusManifestEntry[];
  const actual = normalizeAll(actualRecords);
  const expectedById = new Map(expectedEntries.map((e) => [e.id, e]));
  const actualById = new Map(actual.map((e) => [e.id, e]));
  const missingIds = expectedEntries.filter((e) => !actualById.has(e.id)).map((e) => e.id);
  const extraIds = actual.filter((e) => !expectedById.has(e.id)).map((e) => e.id);
  const changedIds: string[] = [];
  const levelChanges: CorpusReconciliation['levelChanges'] = [];
  for (const e of expectedEntries) {
    const a = actualById.get(e.id);
    if (!a) continue;
    if (a.level !== e.level) levelChanges.push({ id: e.id, expected: e.level, actual: a.level });
    if (a.level !== e.level || a.sha256 !== e.sha256 || a.chunkCount !== e.chunkCount) changedIds.push(e.id);
  }
  return {
    ok: missingIds.length === 0 && extraIds.length === 0 && changedIds.length === 0,
    missingIds, extraIds, changedIds, levelChanges,
    expectedCounts: { ...(snap.counts as CorpusCounts) },
    actualCounts: countEntries(actual),
  };
}

/** Quarantine leak oracle: any Level D id in a searchable candidate set is a leak. */
export function checkQuarantineLeak(
  manifest: CorpusFreezeManifest,
  searchableCandidateIds: Iterable<string>,
): { ok: boolean; leakIds: string[]; quarantinedIds: string[] } {
  try {
    const snap = snapshotManifest(manifest);
    if (snap === null || !Array.isArray(snap.entries)) {
      return { ok: false, leakIds: [], quarantinedIds: [] };
    }
    // Level D is quarantined by definition, whatever a declared flag says;
    // a malformed entry fails the check rather than reading as no leak.
    const quarantinedIds: string[] = [];
    for (const raw of snap.entries as unknown[]) {
      if (!isRecord(raw) || !isExactId(raw.id)
        || typeof raw.level !== 'string' || !LEVELS.has(raw.level)) {
        return { ok: false, leakIds: [], quarantinedIds: [] };
      }
      if (raw.level === 'D' || raw.quarantined === true) quarantinedIds.push(raw.id);
    }
    if (typeof searchableCandidateIds === 'string'
      || !searchableCandidateIds
      || typeof (searchableCandidateIds as Iterable<string>)[Symbol.iterator] !== 'function') {
      return { ok: false, leakIds: [], quarantinedIds };
    }
    const candidates = [...searchableCandidateIds];
    if (candidates.some((id) => !isExactId(id))) {
      return { ok: false, leakIds: [], quarantinedIds };
    }
    const quarantined = new Set(quarantinedIds);
    const leakIds = [...new Set(candidates)].filter((id) => quarantined.has(id)).sort();
    return { ok: leakIds.length === 0, leakIds, quarantinedIds };
  } catch {
    return { ok: false, leakIds: [], quarantinedIds: [] };
  }
}

export interface ReadOnlyCorpusView {
  readonly corpusId: string;
  readonly manifestHash: string;
  readonly counts: CorpusCounts;
  readonly synthetic: true;
  readonly commercialUse: false;
  readonly gate0: 'open';
  readonly officialVerifiedBadgeAllowed: false;
  listSearchableIds(): string[];
  getSearchable(id: string): CorpusManifestEntry | null;
}

/**
 * Read-only integration view over a frozen manifest. Fails closed if the
 * supplied records do not reconcile exactly with the manifest, so a
 * tampered or drifted corpus can never be served as the frozen one.
 * Quarantined (Level D) records are structurally unservable.
 */
export function createReadOnlyCorpusView(
  manifest: CorpusFreezeManifest,
  records: CorpusRecordInput[],
): ReadOnlyCorpusView {
  const snap = snapshotManifest(manifest);
  const verification = verifySnapshot(snap);
  if (!verification.ok || snap === null) {
    throw new CorpusFreezeError(
      `Read-only corpus view refused: invalid manifest (${verification.errors.join('; ')}).`,
    );
  }
  const frozen = snap as unknown as CorpusFreezeManifest;
  const reconciliation = reconcileCorpusFreeze(frozen, records);
  if (!reconciliation.ok) {
    throw new CorpusFreezeError(
      `Read-only corpus view refused: reconciliation failed ` +
      `(missing=${reconciliation.missingIds.join(',') || 'none'} ` +
      `extra=${reconciliation.extraIds.join(',') || 'none'} ` +
      `changed=${reconciliation.changedIds.join(',') || 'none'}; hash mismatch or drift).`,
    );
  }
  const searchable = new Map(
    frozen.entries.filter((e) => !e.quarantined).map((e) => [e.id, Object.freeze({ ...e })]),
  );
  const leak = checkQuarantineLeak(frozen, searchable.keys());
  if (!leak.ok) {
    throw new CorpusFreezeError(`Quarantine leak in read-only view: ${leak.leakIds.join(',')}`);
  }
  return Object.freeze({
    corpusId: frozen.corpusId,
    manifestHash: frozen.manifestHash,
    counts: Object.freeze({ ...frozen.counts }),
    synthetic: true as const,
    commercialUse: false as const,
    gate0: 'open' as const,
    officialVerifiedBadgeAllowed: false as const,
    listSearchableIds: () => [...searchable.keys()].sort(),
    getSearchable: (id: string) => searchable.get(id) ?? null,
  });
}

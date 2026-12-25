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

export function hashCorpusText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normalizeRecord(record: CorpusRecordInput): CorpusManifestEntry {
  if (!record || typeof record.id !== 'string' || !record.id.trim()) {
    throw new CorpusFreezeError('Corpus record id must be a non-empty string.');
  }
  if (!LEVELS.has(record.level)) {
    throw new CorpusFreezeError(`Corpus record ${record.id} has invalid level: ${String(record.level)}`);
  }
  const chunkCount = record.chunkCount ?? 0;
  if (!Number.isInteger(chunkCount) || chunkCount < 0) {
    throw new CorpusFreezeError(`Corpus record ${record.id} has invalid chunkCount: ${String(record.chunkCount)}`);
  }
  let sha256: string;
  if (typeof record.text === 'string') {
    sha256 = hashCorpusText(record.text);
    if (record.sha256 !== undefined && record.sha256 !== sha256) {
      throw new CorpusFreezeError(`Corpus record ${record.id} hash mismatch: supplied sha256 does not match text.`);
    }
  } else if (typeof record.sha256 === 'string' && SHA256_HEX.test(record.sha256)) {
    sha256 = record.sha256;
  } else {
    throw new CorpusFreezeError(`Corpus record ${record.id} must supply text or sha256 (64-char hex).`);
  }
  return {
    id: record.id,
    level: record.level,
    sha256,
    chunkCount,
    quarantined: record.level === 'D',
  };
}

function normalizeAll(records: CorpusRecordInput[]): CorpusManifestEntry[] {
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
  if (!input.corpusId?.trim()) throw new CorpusFreezeError('corpusId must be non-empty.');
  if (!input.frozenAt || Number.isNaN(Date.parse(input.frozenAt))) {
    throw new CorpusFreezeError(`frozenAt must be a valid ISO date-time: ${String(input.frozenAt)}`);
  }
  const entries = normalizeAll(input.records ?? []);
  const counts = countEntries(entries);
  return {
    version: 1,
    corpusId: input.corpusId,
    frozenAt: input.frozenAt,
    synthetic: true,
    commercialUse: false,
    gate0: 'open',
    officialVerifiedBadgeAllowed: false,
    counts,
    entries,
    manifestHash: manifestHashFor(input.corpusId, input.frozenAt, entries, counts),
  };
}

export function verifyCorpusFreeze(manifest: CorpusFreezeManifest): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!manifest || manifest.version !== 1) errors.push('manifest version must be 1');
  if (manifest?.synthetic !== true) errors.push('manifest must be labelled synthetic');
  if (manifest?.commercialUse !== false) errors.push('manifest must not claim commercial use');
  if (manifest?.gate0 !== 'open') errors.push('manifest must record Gate 0 open');
  if (manifest?.officialVerifiedBadgeAllowed !== false) errors.push('synthetic manifest must not allow official-verified badge');
  const entries = [...(manifest?.entries ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = new Set(entries.map((e) => e.id));
  if (ids.size !== entries.length) errors.push('duplicate entry ids in manifest');
  for (const e of entries) {
    if (!LEVELS.has(e.level)) errors.push(`entry ${e.id} invalid level`);
    if (!SHA256_HEX.test(e.sha256 ?? '')) errors.push(`entry ${e.id} invalid sha256`);
    if (e.quarantined !== (e.level === 'D')) errors.push(`entry ${e.id} quarantine flag inconsistent with level`);
  }
  const counts = countEntries(entries);
  if (JSON.stringify(counts) !== JSON.stringify(manifest?.counts)) errors.push('counts do not match entries');
  const expected = manifestHashFor(manifest?.corpusId ?? '', manifest?.frozenAt ?? '', entries, counts);
  if (expected !== manifest?.manifestHash) errors.push('manifestHash does not match manifest contents');
  return { ok: errors.length === 0, errors };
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
  const verification = verifyCorpusFreeze(manifest);
  if (!verification.ok) {
    throw new CorpusFreezeError(`Cannot reconcile against invalid manifest: ${verification.errors.join('; ')}`);
  }
  const actual = normalizeAll(actualRecords);
  const expectedById = new Map(manifest.entries.map((e) => [e.id, e]));
  const actualById = new Map(actual.map((e) => [e.id, e]));
  const missingIds = manifest.entries.filter((e) => !actualById.has(e.id)).map((e) => e.id);
  const extraIds = actual.filter((e) => !expectedById.has(e.id)).map((e) => e.id);
  const changedIds: string[] = [];
  const levelChanges: CorpusReconciliation['levelChanges'] = [];
  for (const e of manifest.entries) {
    const a = actualById.get(e.id);
    if (!a) continue;
    if (a.level !== e.level) levelChanges.push({ id: e.id, expected: e.level, actual: a.level });
    if (a.level !== e.level || a.sha256 !== e.sha256 || a.chunkCount !== e.chunkCount) changedIds.push(e.id);
  }
  return {
    ok: missingIds.length === 0 && extraIds.length === 0 && changedIds.length === 0,
    missingIds, extraIds, changedIds, levelChanges,
    expectedCounts: manifest.counts,
    actualCounts: countEntries(actual),
  };
}

/** Quarantine leak oracle: any Level D id in a searchable candidate set is a leak. */
export function checkQuarantineLeak(
  manifest: CorpusFreezeManifest,
  searchableCandidateIds: Iterable<string>,
): { ok: boolean; leakIds: string[]; quarantinedIds: string[] } {
  const quarantinedIds = manifest.entries.filter((e) => e.quarantined).map((e) => e.id);
  const quarantined = new Set(quarantinedIds);
  const leakIds = [...new Set(searchableCandidateIds)].filter((id) => quarantined.has(id)).sort();
  return { ok: leakIds.length === 0, leakIds, quarantinedIds };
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
  const reconciliation = reconcileCorpusFreeze(manifest, records);
  if (!reconciliation.ok) {
    throw new CorpusFreezeError(
      `Read-only corpus view refused: reconciliation failed ` +
      `(missing=${reconciliation.missingIds.join(',') || 'none'} ` +
      `extra=${reconciliation.extraIds.join(',') || 'none'} ` +
      `changed=${reconciliation.changedIds.join(',') || 'none'}; hash mismatch or drift).`,
    );
  }
  const searchable = new Map(
    manifest.entries.filter((e) => !e.quarantined).map((e) => [e.id, Object.freeze({ ...e })]),
  );
  const leak = checkQuarantineLeak(manifest, searchable.keys());
  if (!leak.ok) {
    throw new CorpusFreezeError(`Quarantine leak in read-only view: ${leak.leakIds.join(',')}`);
  }
  return Object.freeze({
    corpusId: manifest.corpusId,
    manifestHash: manifest.manifestHash,
    counts: Object.freeze({ ...manifest.counts }),
    synthetic: true as const,
    commercialUse: false as const,
    gate0: 'open' as const,
    officialVerifiedBadgeAllowed: false as const,
    listSearchableIds: () => [...searchable.keys()].sort(),
    getSearchable: (id: string) => searchable.get(id) ?? null,
  });
}

import { createHash, randomUUID } from 'node:crypto';
import { redactForLogging } from './observability.server';

/**
 * Tamper-evident audit log infrastructure (hash chain).
 *
 * Each entry commits to the previous entry's hash, so editing,
 * reordering, deleting or inserting history breaks verification.
 * Privacy-safe by construction: the raw actor identifier is never
 * stored (only a domain-separated SHA-256 fingerprint, stable enough
 * to correlate one actor's entries), and summary/metadata pass through
 * the observability redactor before they are hashed or stored.
 *
 * Honest limits: a hash chain alone cannot detect truncation of the
 * tail or a full rewrite by someone who controls the store. That
 * needs an externally anchored checkpoint (createAuditCheckpoint)
 * published somewhere the store operator cannot rewrite. External
 * anchoring is OFF and no durable store is wired: production
 * resolution fails closed (503) without an injected durable adapter,
 * mirroring the shared-quota/durable-store contract. Wired into the
 * admin/governance server paths via lib/audit-wire.server.ts; it does
 * not replace the existing Firestore auditEvents governance writes,
 * and no
 * retention, anchoring cadence or legal-hold policy is owner-approved
 * yet (AUDIT_LOG_POLICY is preview only).
 */

export const AUDIT_LOG_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  externalAnchoringEnabled: false,
  algorithm: 'sha256',
  version: 1,
} as const;

export const AUDIT_LOG_GENESIS_HASH = '0'.repeat(64);

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const ACTION_PATTERN = /^[a-z][a-z0-9._-]{0,79}$/i;
const ENTITY_TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const ENTITY_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_SUMMARY = 500;
const MAX_METADATA_BYTES = 4096;

export type AuditOutcome = 'success' | 'denied' | 'failure';

export interface AuditLogEntryInput {
  eventId?: string;
  occurredAt?: string | Date;
  /** Raw actor identifier (uid/email). Hashed, never stored. */
  actorRef: string;
  action: string;
  entityType: string;
  entityId: string;
  outcome?: AuditOutcome;
  summary?: string;
  metadata?: unknown;
}

export interface AuditLogEntry {
  version: 1;
  seq: number;
  eventId: string;
  occurredAt: string;
  actorFingerprint: string;
  action: string;
  entityType: string;
  entityId: string;
  outcome: AuditOutcome;
  summary: string;
  metadata: unknown;
  prevHash: string;
  entryHash: string;
}

export interface AuditChainVerification {
  ok: boolean;
  failures: string[];
  length: number;
  headHash: string;
}

export interface AuditCheckpoint {
  version: 1;
  length: number;
  headHash: string;
  createdAt: string;
  checkpointHash: string;
}

export interface AuditLogStore {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  append(input: AuditLogEntryInput): Promise<AuditLogEntry>;
  list(): Promise<AuditLogEntry[]>;
  headHash(): Promise<string>;
}

export class AuditLogUnavailableError extends Error {
  readonly status = 503;
  readonly code = 'AUDIT_LOG_STORE_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'AuditLogUnavailableError';
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Bounded echo of a caller value into a failure message. */
function boundedEcho(value: unknown): string {
  try {
    return String(value).slice(0, 128);
  } catch {
    return '<unprintable>';
  }
}

/**
 * Deterministic JSON: object keys sorted at every depth. Depth and
 * node count are bounded: a caller-supplied entry with deeply nested
 * metadata must fail verification, not stack-overflow the verifier.
 */
const CANONICAL_MAX_DEPTH = 32;
const CANONICAL_MAX_NODES = 10_000;
function canonicalJson(
  value: unknown,
  depth = 0,
  budget = { nodes: CANONICAL_MAX_NODES },
): string {
  if (--budget.nodes < 0 || depth > CANONICAL_MAX_DEPTH) {
    throw new Error('canonical value too large');
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item, depth + 1, budget)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry, depth + 1, budget)}`)
    .join(',')}}`;
}

function actorFingerprint(actorRef: string): string {
  return sha256(`clpa-audit-actor-v1\n${actorRef.trim()}`);
}

function entryHashOf(entry: Omit<AuditLogEntry, 'entryHash'>): string {
  return sha256(`clpa-audit-entry-v1\n${canonicalJson(entry)}`);
}

function normalizeInput(
  input: AuditLogEntryInput,
  chain: readonly AuditLogEntry[],
): Omit<AuditLogEntry, 'entryHash'> {
  const eventId = input.eventId ?? randomUUID();
  if (!EVENT_ID_PATTERN.test(eventId)) {
    throw new Error('Audit eventId is invalid.');
  }
  if (chain.some((entry) => entry.eventId === eventId)) {
    throw new Error(`Duplicate audit eventId: ${eventId}`);
  }
  const occurred =
    input.occurredAt instanceof Date
      ? input.occurredAt
      : new Date(input.occurredAt ?? Date.now());
  if (Number.isNaN(occurred.getTime())) {
    throw new Error('Audit occurredAt is not a valid date.');
  }
  const occurredAt = occurred.toISOString();
  const previous = chain[chain.length - 1];
  if (previous && occurredAt < previous.occurredAt) {
    throw new Error('Audit entry would be backdated before the chain head (monotonic time required).');
  }
  if (typeof input.actorRef !== 'string' || input.actorRef.trim() === '') {
    throw new Error('Audit actorRef is required.');
  }
  const action = typeof input.action === 'string' ? input.action.trim() : '';
  if (!ACTION_PATTERN.test(action)) {
    throw new Error('Audit action is invalid.');
  }
  const entityType =
    typeof input.entityType === 'string' ? input.entityType.trim() : '';
  if (!ENTITY_TYPE_PATTERN.test(entityType)) {
    throw new Error('Audit entityType is invalid.');
  }
  const entityId = typeof input.entityId === 'string' ? input.entityId.trim() : '';
  if (!ENTITY_ID_PATTERN.test(entityId) || entityId.includes('@')) {
    throw new Error('Audit entityId is invalid (identifiers only, never email/PII).');
  }
  const outcome = input.outcome ?? 'success';
  if (outcome !== 'success' && outcome !== 'denied' && outcome !== 'failure') {
    throw new Error('Audit outcome is invalid.');
  }
  const summary = String(redactForLogging(input.summary ?? '')).slice(0, MAX_SUMMARY);
  let metadata: unknown = input.metadata === undefined ? null : redactForLogging(input.metadata);
  if (canonicalJson(metadata).length > MAX_METADATA_BYTES) {
    metadata = '[truncated: metadata too large]';
  }
  return {
    version: 1,
    seq: chain.length,
    eventId,
    occurredAt,
    actorFingerprint: actorFingerprint(input.actorRef),
    action,
    entityType,
    entityId,
    outcome,
    summary,
    metadata,
    prevHash: previous ? previous.entryHash : AUDIT_LOG_GENESIS_HASH,
  };
}

export function appendAuditEntry(
  chain: readonly AuditLogEntry[],
  input: AuditLogEntryInput,
): AuditLogEntry {
  const verification = verifyAuditChain(chain);
  if (!verification.ok) {
    throw new Error(
      `Refusing to extend an invalid audit chain (possible tampering): ${verification.failures.join('; ')}`,
    );
  }
  const unsigned = normalizeInput(input, chain);
  return { ...unsigned, entryHash: entryHashOf(unsigned) };
}

export function createAuditChain(
  inputs: readonly AuditLogEntryInput[],
): AuditLogEntry[] {
  const chain: AuditLogEntry[] = [];
  for (const input of inputs) {
    chain.push(appendAuditEntry(chain, input));
  }
  return chain;
}

export function verifyAuditChain(
  entries: readonly AuditLogEntry[],
  options?: { expectedHeadHash?: string; expectedLength?: number },
): AuditChainVerification {
  const failures: string[] = [];
  const seenIds = new Set<string>();
  let prevHash = AUDIT_LOG_GENESIS_HASH;
  let prevOccurredAt: string | null = null;

  if (!Array.isArray(entries)) {
    return {
      ok: false,
      failures: ['entries malformed: not an array'],
      length: 0,
      headHash: AUDIT_LOG_GENESIS_HASH,
    };
  }

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      failures.push(`entry ${index}: malformed`);
      return;
    }
    if (entry.seq !== index) {
      failures.push(`entry ${index}: seq ${boundedEcho(entry.seq)} out of order (deletion/reorder/insertion)`);
    }
    if (seenIds.has(entry.eventId)) {
      failures.push(`entry ${index}: duplicate eventId ${boundedEcho(entry.eventId)}`);
    }
    seenIds.add(entry.eventId);
    if (entry.prevHash !== prevHash) {
      failures.push(`entry ${index}: prevHash does not match previous entry hash`);
    }
    if (!HASH_PATTERN.test(entry.entryHash) || !HASH_PATTERN.test(entry.prevHash)) {
      failures.push(`entry ${index}: malformed hash`);
    } else {
      const { entryHash, ...unsigned } = entry;
      let recomputed: string | null = null;
      try {
        recomputed = entryHashOf(unsigned);
      } catch {
        recomputed = null;
      }
      if (recomputed !== entryHash) {
        failures.push(`entry ${index}: entry hash mismatch (contents tampered or too large)`);
      }
    }
    if (prevOccurredAt !== null && entry.occurredAt < prevOccurredAt) {
      failures.push(`entry ${index}: occurredAt goes backwards (backdating)`);
    }
    prevOccurredAt = entry.occurredAt;
    prevHash = entry.entryHash;
  });

  const lastEntry: unknown = entries.length ? entries[entries.length - 1] : null;
  const headHash =
    lastEntry && typeof lastEntry === 'object' &&
    typeof (lastEntry as AuditLogEntry).entryHash === 'string'
      ? (lastEntry as AuditLogEntry).entryHash
      : AUDIT_LOG_GENESIS_HASH;
  if (options?.expectedHeadHash !== undefined && options.expectedHeadHash !== headHash) {
    failures.push('head hash does not match expected head (tail truncation or rewrite)');
  }
  if (options?.expectedLength !== undefined && options.expectedLength !== entries.length) {
    failures.push(
      `length ${entries.length} does not match expected length ${options.expectedLength}`,
    );
  }
  return { ok: failures.length === 0, failures, length: entries.length, headHash };
}

export function createAuditCheckpoint(
  entries: readonly AuditLogEntry[],
  options?: { createdAt?: string | Date },
): AuditCheckpoint {
  const verification = verifyAuditChain(entries);
  if (!verification.ok) {
    throw new Error(
      `Refusing to checkpoint an invalid audit chain: ${verification.failures.join('; ')}`,
    );
  }
  const created =
    options?.createdAt instanceof Date
      ? options.createdAt
      : new Date(options?.createdAt ?? Date.now());
  if (Number.isNaN(created.getTime())) {
    throw new Error('Checkpoint createdAt is not a valid date.');
  }
  const unsigned = {
    version: 1 as const,
    length: verification.length,
    headHash: verification.headHash,
    createdAt: created.toISOString(),
  };
  return {
    ...unsigned,
    checkpointHash: sha256(`clpa-audit-checkpoint-v1\n${canonicalJson(unsigned)}`),
  };
}

export function verifyAuditCheckpoint(
  entries: readonly AuditLogEntry[],
  checkpoint: AuditCheckpoint,
): AuditChainVerification {
  if (!checkpoint || typeof checkpoint !== 'object') {
    const result = verifyAuditChain(entries);
    result.failures.push('checkpoint malformed');
    result.ok = false;
    return result;
  }
  const { checkpointHash, ...unsigned } = checkpoint;
  let checkpointValid = false;
  try {
    checkpointValid =
      typeof checkpointHash === 'string' &&
      HASH_PATTERN.test(checkpointHash) &&
      sha256(`clpa-audit-checkpoint-v1\n${canonicalJson(unsigned)}`) === checkpointHash;
  } catch {
    checkpointValid = false;
  }
  const result = verifyAuditChain(entries, {
    expectedHeadHash: checkpoint.headHash,
    expectedLength: checkpoint.length,
  });
  if (!checkpointValid) {
    result.failures.push('checkpoint hash mismatch (checkpoint tampered)');
    result.ok = false;
  }
  return result;
}

/**
 * Dev/test store. Appends are serialized through a promise queue so
 * concurrent callers extend one chain instead of forking it. A durable
 * adapter must provide the same guarantee transactionally (compare the
 * head hash it read before committing the append).
 */
export function createInMemoryAuditLogStore(): AuditLogStore {
  const chain: AuditLogEntry[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  const copy = (entry: AuditLogEntry): AuditLogEntry =>
    JSON.parse(JSON.stringify(entry)) as AuditLogEntry;
  return {
    kind: 'in-memory',
    durable: false,
    append(input) {
      const run = queue.then(() => {
        const entry = appendAuditEntry(chain, input);
        chain.push(entry);
        return copy(entry);
      });
      queue = run.catch(() => undefined);
      return run;
    },
    async list() {
      await queue;
      return chain.map(copy);
    },
    async headHash() {
      await queue;
      return chain.length ? chain[chain.length - 1].entryHash : AUDIT_LOG_GENESIS_HASH;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveAuditLogStore(options?: {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Injected durable adapter. Must declare durable: true. */
  durableStore?: AuditLogStore;
}): AuditLogStore {
  if (
    options?.env !== undefined &&
    (!isRecord(options.env) ||
      (options.env.NODE_ENV !== undefined &&
        typeof options.env.NODE_ENV !== 'string'))
  ) {
    throw new AuditLogUnavailableError(
      'Audit log store unavailable: env declaration is malformed; failing closed.',
    );
  }
  const nodeEnv = options?.env?.NODE_ENV ?? process.env.NODE_ENV;
  if (options?.durableStore) {
    const store = options.durableStore;
    if (
      typeof store.append !== 'function' ||
      typeof store.list !== 'function' ||
      typeof store.headHash !== 'function' ||
      store.kind !== 'durable' ||
      store.durable !== true
    ) {
      throw new AuditLogUnavailableError(
        'Injected audit log store is not a durable store; refusing it.',
      );
    }
    return store;
  }
  if (nodeEnv === 'production') {
    throw new AuditLogUnavailableError(
      'No durable audit log store is wired; refusing in-memory audit log in production.',
    );
  }
  return createInMemoryAuditLogStore();
}

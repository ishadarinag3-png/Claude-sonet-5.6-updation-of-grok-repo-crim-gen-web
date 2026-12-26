import { createHash } from 'node:crypto';
import {
  CONSENT_LEDGER_GENESIS_HASH,
  CONSENT_RETENTION_POLICY,
  ConsentRetentionUnavailableError,
  createInMemoryConsentRetentionLedger,
  currentConsent,
  evaluateDeletionEligibility,
  isLedgerConsentPurpose,
  verifyConsentChain,
  type ConsentChainVerification,
  type ConsentLedgerEvent,
  type ConsentLedgerEventInput,
  type CurrentConsent,
  type DeletionEligibility,
  type DeletionEligibilityInput,
} from './consent-retention.server';

/**
 * Durable CAS persistence for the consent/retention ledger
 * (lib/consent-retention.server.ts), following the injected-store
 * pattern of audit-log-persistence: an injected backend exposes `read`
 * (raw unknown, never trusted) and `compareAndSwap` (atomically write
 * only if the current record version equals `expectedVersion`, null =
 * no record yet). A future owner-approved durable adapter (e.g. a
 * Firestore transaction) plugs in by implementing ConsentCasBackend
 * with kind 'durable' / durable: true and is then accepted in
 * production. No live backend, credential, rules deployment, payment
 * or external AI here; Gate 0 / retention-policy approval unchanged.
 *
 * One envelope record per ledger: { schemaVersion, version (CAS
 * revision, == events.length), ledgerId, headHash, events, checksum }.
 * A single record makes append atomic under one CAS — concurrent
 * writers cannot fork the hash chain: the loser gets a conflict,
 * re-reads, verifies and re-appends on the new head (bounded
 * retries). Trade-off: the whole chain is rewritten per append, so
 * maxEvents caps a ledger (default = CONSENT_RETENTION_POLICY.maxEvents)
 * and appends fail closed at the cap rather than truncating history;
 * segmenting/checkpoint rotation is a later owner-policy decision.
 *
 * Append-only by construction: there is no delete/remove/truncate
 * method, and deletion-eligibility evaluation stays dry-run with
 * `deletionPerformed: false`. Stored events carry only the existing
 * ledger shape (opaque uid, allowlisted purpose, action, timestamps,
 * notice version, hashes) — unknown fields anywhere fail closed, so
 * no extra PII/secret field can be smuggled into the record.
 *
 * Backend injection is required in every environment: the resolver
 * mints no in-memory fallback, because a silently minted backend
 * would fork consent history across instances; the in-memory backend
 * below exists only for explicit injection in dev/test. Production
 * and `requireDurable` callers refuse volatile state with 503.
 *
 * Fail closed: missing/malformed backend, kind/durable mismatch
 * (including non-boolean `durable`), malformed env declarations (an
 * env object without NODE_ENV resolves against process.env, never as
 * non-production), non-boolean `requireDurable`, production or
 * requireDurable with a non-durable backend, corrupt records (unknown
 * fields, bad checksum, version/headHash/length mismatch, events
 * failing verifyConsentChain or strict shape checks on load), backend
 * errors and persistent CAS contention all throw
 * ConsentRetentionUnavailableError (503). Checksum is SHA-256 over
 * canonical JSON of every other field — corruption detection, not a
 * signature; it carries no secret. Error messages never echo stored
 * values, uids or backend error text. Invalid caller input (unknown
 * purpose, PII-shaped uid, duplicate eventId) throws
 * ConsentRetentionRequestError from the ledger module, as in-memory.
 */

export const CONSENT_PERSISTENCE_SCHEMA_VERSION = 1;
export const CONSENT_CAS_DEFAULT_MAX_ATTEMPTS = 32;
const MAX_ATTEMPTS_LIMIT = 1_000;
const LEDGER_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
/** Mirrors the ledger module's opaque-uid / id / notice-version shapes. */
const UID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const NOTICE_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export interface ConsentLedgerEnvelope {
  schemaVersion: typeof CONSENT_PERSISTENCE_SCHEMA_VERSION;
  /** CAS revision: 1 for the first append, +1 per append (== events.length). */
  version: number;
  ledgerId: string;
  headHash: string;
  events: ConsentLedgerEvent[];
  /** SHA-256 hex over canonical JSON of every other field. */
  checksum: string;
}

export interface ConsentCasBackend {
  readonly kind: 'durable' | 'in-memory';
  /** True only for a shared, persistent, transactional backend. */
  readonly durable: boolean;
  read(key: string): Promise<unknown | null>;
  compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: ConsentLedgerEnvelope,
  ): Promise<boolean>;
}

function unavailable(message: string): never {
  throw new ConsentRetentionUnavailableError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Canonical JSON: object keys sorted recursively, so checksums are stable. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function envelopeChecksum(fields: Omit<ConsentLedgerEnvelope, 'checksum'>): string {
  return createHash('sha256')
    .update(`clpa-consent-envelope-v1\n${canonicalJson(fields)}`, 'utf8')
    .digest('hex');
}

export function consentLedgerKey(ledgerId = 'default'): string {
  if (!LEDGER_ID_PATTERN.test(ledgerId)) {
    unavailable('Consent ledger ledgerId is invalid; refusing configuration.');
  }
  return `consent-ledger:v${CONSENT_PERSISTENCE_SCHEMA_VERSION}:ledger:${ledgerId}`;
}

export function buildConsentLedgerEnvelope(
  ledgerId: string,
  events: ConsentLedgerEvent[],
): ConsentLedgerEnvelope {
  const fields: Omit<ConsentLedgerEnvelope, 'checksum'> = {
    schemaVersion: CONSENT_PERSISTENCE_SCHEMA_VERSION,
    version: events.length,
    ledgerId,
    headHash: events.length ? events[events.length - 1].eventHash : CONSENT_LEDGER_GENESIS_HASH,
    events,
  };
  return { ...fields, checksum: envelopeChecksum(fields) };
}

const ENVELOPE_FIELDS: ReadonlySet<string> = new Set([
  'schemaVersion', 'version', 'ledgerId', 'headHash', 'events', 'checksum',
]);
const EVENT_FIELDS: ReadonlySet<string> = new Set([
  'version', 'seq', 'eventId', 'uid', 'purpose', 'action',
  'occurredAt', 'noticeVersion', 'prevHash', 'eventHash',
]);

function parseEvent(raw: unknown): ConsentLedgerEvent {
  if (!isRecord(raw)) unavailable('Stored consent event is corrupt; failing closed.');
  for (const field of Object.keys(raw)) {
    if (!EVENT_FIELDS.has(field)) {
      unavailable('Stored consent event has unknown fields; failing closed.');
    }
  }
  const occurredMs =
    typeof raw.occurredAt === 'string' ? Date.parse(raw.occurredAt) : Number.NaN;
  if (
    raw.version !== 1 ||
    !Number.isSafeInteger(raw.seq) ||
    typeof raw.eventId !== 'string' ||
    !EVENT_ID_PATTERN.test(raw.eventId) ||
    typeof raw.uid !== 'string' ||
    !UID_PATTERN.test(raw.uid) ||
    !isLedgerConsentPurpose(raw.purpose) ||
    (raw.action !== 'grant' && raw.action !== 'withdraw') ||
    Number.isNaN(occurredMs) ||
    // Stored timestamps are canonical ISO (as buildEvent writes them).
    new Date(occurredMs).toISOString() !== raw.occurredAt ||
    (raw.noticeVersion !== null &&
      (typeof raw.noticeVersion !== 'string' ||
        !NOTICE_VERSION_PATTERN.test(raw.noticeVersion))) ||
    typeof raw.prevHash !== 'string' ||
    !HASH_PATTERN.test(raw.prevHash) ||
    typeof raw.eventHash !== 'string' ||
    !HASH_PATTERN.test(raw.eventHash)
  ) {
    unavailable('Stored consent event is malformed; failing closed.');
  }
  return raw as unknown as ConsentLedgerEvent;
}

/**
 * Validate an untrusted stored value into an envelope, fail-closed,
 * including full hash-chain verification. Messages name only the
 * fault — never stored values.
 */
export function parseConsentLedgerEnvelope(
  raw: unknown,
  expectedLedgerId?: string,
): ConsentLedgerEnvelope {
  if (!isRecord(raw)) unavailable('Stored consent ledger record is corrupt; failing closed.');
  for (const field of Object.keys(raw)) {
    if (!ENVELOPE_FIELDS.has(field)) {
      unavailable('Stored consent ledger record has unknown fields; failing closed.');
    }
  }
  if (raw.schemaVersion !== CONSENT_PERSISTENCE_SCHEMA_VERSION) {
    unavailable('Stored consent ledger record has an unsupported schema version; failing closed.');
  }
  if (typeof raw.ledgerId !== 'string' || !LEDGER_ID_PATTERN.test(raw.ledgerId)) {
    unavailable('Stored consent ledger record identity is invalid; failing closed.');
  }
  if (expectedLedgerId !== undefined && raw.ledgerId !== expectedLedgerId) {
    unavailable('Stored consent ledger record does not match its key; failing closed.');
  }
  if (!Array.isArray(raw.events)) {
    unavailable('Stored consent ledger record events are corrupt; failing closed.');
  }
  if (!Number.isSafeInteger(raw.version) || raw.version !== raw.events.length || raw.version < 1) {
    unavailable('Stored consent ledger record version does not match its length; failing closed.');
  }
  if (typeof raw.headHash !== 'string' || !HASH_PATTERN.test(raw.headHash)) {
    unavailable('Stored consent ledger record head hash is invalid; failing closed.');
  }
  if (typeof raw.checksum !== 'string' || !HASH_PATTERN.test(raw.checksum)) {
    unavailable('Stored consent ledger record checksum is invalid; failing closed.');
  }
  const events = raw.events.map(parseEvent);
  const fields: Omit<ConsentLedgerEnvelope, 'checksum'> = {
    schemaVersion: CONSENT_PERSISTENCE_SCHEMA_VERSION,
    version: raw.version,
    ledgerId: raw.ledgerId,
    headHash: raw.headHash,
    events,
  };
  if (envelopeChecksum(fields) !== raw.checksum) {
    unavailable('Stored consent ledger record checksum does not match; failing closed.');
  }
  const verification = verifyConsentChain(events);
  if (!verification.ok || verification.headHash !== raw.headHash) {
    unavailable('Stored consent chain verification failed (possible tampering); failing closed.');
  }
  return { ...fields, checksum: raw.checksum };
}

/**
 * Development/test backend. CAS check-and-set is synchronous inside the
 * async method (atomic in-process). NOT durable, NOT shared, refused in
 * production by CasConsentRetentionLedger.
 */
export class InMemoryConsentCasBackend implements ConsentCasBackend {
  readonly kind = 'in-memory' as const;
  readonly durable = false;
  private readonly records = new Map<string, unknown>();

  /** Dev/test seeding of a raw stored value (including corrupt fixtures). */
  seedRawForTests(key: string, raw: unknown): void {
    this.records.set(key, structuredClone(raw));
  }

  async read(key: string): Promise<unknown | null> {
    const raw = this.records.get(key);
    return raw === undefined ? null : structuredClone(raw);
  }

  async compareAndSwap(
    key: string,
    expectedVersion: number | null,
    next: ConsentLedgerEnvelope,
  ): Promise<boolean> {
    const current = this.records.get(key);
    const currentVersion =
      isRecord(current) && Number.isSafeInteger(current.version)
        ? (current.version as number)
        : null;
    if (current === undefined ? expectedVersion !== null : currentVersion !== expectedVersion) {
      return false;
    }
    this.records.set(key, structuredClone(next));
    return true;
  }
}

export interface CasConsentRetentionLedgerOptions {
  /** Bounded CAS retries per append. Default 32, range 1..1000. */
  maxAttempts?: number;
  /** Ledger length cap; appends fail closed at the cap. Default policy maxEvents. */
  maxEvents?: number;
  /** Record identity for separate ledgers. Default 'default'. */
  ledgerId?: string;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Refuse a non-durable backend even outside production. */
  requireDurable?: boolean;
}

/**
 * Async consent/retention ledger over an injected CAS backend.
 * kind/durable delegate to the backend; only a genuinely
 * durable-declaring adapter is accepted in production. There is no
 * delete path: retention evaluation is dry-run only.
 */
export class CasConsentRetentionLedger {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly backend: ConsentCasBackend;
  private readonly maxAttempts: number;
  private readonly maxEvents: number;
  private readonly ledgerId: string;
  private readonly key: string;

  constructor(backend: ConsentCasBackend, options: CasConsentRetentionLedgerOptions = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      unavailable('A consent ledger CAS backend must be injected; no local fallback exists. Failing closed.');
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      unavailable('Consent ledger store unavailable: requireDurable must be a boolean; failing closed.');
    }
    if (
      options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      unavailable(
        'Consent ledger store unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    if (!backend || typeof backend.read !== 'function' || typeof backend.compareAndSwap !== 'function') {
      unavailable('A consent ledger CAS backend must be injected; no local fallback exists. Failing closed.');
    }
    if (
      (backend.kind !== 'durable' && backend.kind !== 'in-memory') ||
      typeof backend.durable !== 'boolean' ||
      (backend.kind === 'durable') !== backend.durable
    ) {
      unavailable('Consent ledger backend kind/durable declaration is inconsistent; refusing it.');
    }
    if (nodeEnv === 'production' && !backend.durable) {
      unavailable(
        'Durable consent ledger store is not configured; consent decisions fail closed in production rather than falling back to in-memory state.',
      );
    }
    if (options.requireDurable === true && !backend.durable) {
      unavailable(
        'Durable consent ledger store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    const maxAttempts = options.maxAttempts ?? CONSENT_CAS_DEFAULT_MAX_ATTEMPTS;
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS_LIMIT) {
      unavailable('Consent ledger CAS maxAttempts is out of bounds; refusing configuration.');
    }
    const maxEvents = options.maxEvents ?? CONSENT_RETENTION_POLICY.maxEvents;
    if (
      !Number.isSafeInteger(maxEvents) ||
      maxEvents < 1 ||
      maxEvents > CONSENT_RETENTION_POLICY.maxEvents
    ) {
      unavailable('Consent ledger maxEvents is out of bounds; refusing configuration.');
    }
    this.ledgerId = options.ledgerId ?? 'default';
    this.key = consentLedgerKey(this.ledgerId); // validates ledgerId
    this.backend = backend;
    this.kind = backend.kind;
    this.durable = backend.durable;
    this.maxAttempts = maxAttempts;
    this.maxEvents = maxEvents;
  }

  /** Load + verify the stored chain; null when no record exists yet. */
  private async load(): Promise<ConsentLedgerEnvelope | null> {
    let raw: unknown | null;
    try {
      raw = await this.backend.read(this.key);
    } catch {
      unavailable('Consent ledger store read failed; failing closed.');
    }
    if (raw === null || raw === undefined) return null;
    const envelope = parseConsentLedgerEnvelope(raw, this.ledgerId);
    if (envelope.events.length > this.maxEvents) {
      unavailable('Stored consent ledger exceeds the configured cap; failing closed.');
    }
    return envelope;
  }

  async append(input: ConsentLedgerEventInput): Promise<ConsentLedgerEvent> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const existing = await this.load();
      const events = existing?.events ?? [];
      if (events.length >= this.maxEvents) {
        unavailable('Consent ledger is at its configured cap; refusing append rather than truncating history.');
      }
      // Rebuild through the ledger module's own append path (replay is
      // deterministic: eventId/occurredAt/noticeVersion are preserved),
      // so validation, opaque-uid and hash rules are never duplicated
      // here. A replay/head mismatch means the stored record cannot be
      // reproduced by the ledger rules — fail closed.
      const replay = createInMemoryConsentRetentionLedger();
      try {
        for (const event of events) {
          replay.append({
            eventId: event.eventId,
            uid: event.uid,
            purpose: event.purpose,
            action: event.action,
            occurredAt: event.occurredAt,
            noticeVersion: event.noticeVersion ?? undefined,
          });
        }
      } catch {
        unavailable('Stored consent ledger cannot be replayed under ledger rules; failing closed.');
      }
      if (replay.verifyChain().headHash !== (existing?.headHash ?? CONSENT_LEDGER_GENESIS_HASH)) {
        unavailable('Stored consent ledger replay head mismatch; failing closed.');
      }
      // Caller-input errors (unknown purpose, PII-shaped uid, duplicate
      // eventId) propagate as ConsentRetentionRequestError, unwritten.
      const appended = replay.append(input);
      const next = buildConsentLedgerEnvelope(this.ledgerId, replay.list());
      let swapped: boolean;
      try {
        swapped = await this.backend.compareAndSwap(
          this.key,
          existing === null ? null : existing.version,
          structuredClone(next),
        );
      } catch {
        unavailable('Consent ledger store write failed; failing closed.');
      }
      if (swapped === true) return structuredClone(appended);
      // CAS head conflict: a concurrent writer appended first. Re-read,
      // re-verify and re-append on the new head; never fork or overwrite.
    }
    unavailable('Consent ledger store contention persisted; failing closed without writing.');
  }

  async list(): Promise<ConsentLedgerEvent[]> {
    const envelope = await this.load();
    return envelope ? structuredClone(envelope.events) : [];
  }

  async headHash(): Promise<string> {
    const envelope = await this.load();
    return envelope ? envelope.headHash : CONSENT_LEDGER_GENESIS_HASH;
  }

  async verifyChain(): Promise<ConsentChainVerification> {
    return verifyConsentChain(await this.list());
  }

  async currentConsent(uid: string, purpose: string): Promise<CurrentConsent> {
    return currentConsent(await this.list(), uid, purpose);
  }

  async canProcess(uid: string, purpose: string): Promise<boolean> {
    return (await this.currentConsent(uid, purpose)).allowed;
  }

  /** Dry-run only: `deletionPerformed` is always the literal false. */
  evaluateDeletionEligibility(input: DeletionEligibilityInput): DeletionEligibility {
    return evaluateDeletionEligibility(input);
  }
}

export interface ResolveCasConsentRetentionLedgerOptions
  extends CasConsentRetentionLedgerOptions {
  /** Injected backend. Required: no live/default fallback exists. */
  backend?: ConsentCasBackend;
}

/**
 * An injected backend is required in every environment; naming one in
 * env text never enables it and no in-memory fallback is minted.
 * Production / `requireDurable` additionally require the injected
 * backend to declare durable (enforced by the constructor, together
 * with malformed-backend and non-boolean `requireDurable` refusal).
 */
export function resolveCasConsentRetentionLedger(
  options: ResolveCasConsentRetentionLedgerOptions = {},
): CasConsentRetentionLedger {
  if (!options || typeof options !== 'object' || !options.backend) {
    unavailable(
      'A consent ledger CAS backend must be injected; no live or preview fallback exists. Failing closed.',
    );
  }
  return new CasConsentRetentionLedger(options.backend, options);
}

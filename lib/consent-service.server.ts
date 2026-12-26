import {
  ConsentRetentionUnavailableError,
  RETENTION_POLICIES,
  currentConsent,
  isLedgerConsentPurpose,
  verifyConsentChain,
  type ConsentAction,
  type ConsentChainVerification,
  type ConsentLedgerEvent,
  type ConsentLedgerEventInput,
  type CurrentConsentStatus,
  type DeletionEligibilityInput,
  type LedgerConsentPurpose,
} from './consent-retention.server';
import {
  CasConsentRetentionLedger,
  type ConsentCasBackend,
} from './consent-retention-persistence.server';
import {
  CONSENT_VOCABULARY_MAPPING,
  CONSENT_VOCABULARY_MAPPING_VERSION,
  evaluateMappedDeletionEligibility,
  mapConsentPurpose,
  validateConsentVocabularyMapping,
  type ConsentMappingReason,
  type ConsentMappingStatus,
  type ConsentVocabulary,
  type ConsentVocabularyMappingEntry,
  type MappedDeletionEligibility,
} from './consent-vocabulary.server';

/**
 * Async consent service (interface grade, fail-closed): composes the
 * vocabulary mapping (lib/consent-vocabulary.server.ts), the retention
 * ledger (lib/consent-retention.server.ts) and CAS persistence
 * (lib/consent-retention-persistence.server.ts) behind an injected
 * store. No route/UI wiring and no live backend: a future
 * owner-approved durable adapter plugs in as a ConsentCasBackend with
 * kind 'durable'. Injection is required in every environment — there
 * is no default/fallback store, because a silently minted in-memory
 * ledger would fork the consent record (grants recorded on one
 * instance invisible to every other) — and production /
 * `requireDurable` callers refuse volatile state with 503, matching
 * the audit-log / owner-decisions / Gate 0 / privacy services.
 *
 * Vocabulary rules (owner vocabulary decision still owed):
 *   - The ledger is the system of record. Ledger-native purposes
 *     record/withdraw/resolve directly; no translation is needed and
 *     none is invented.
 *   - A user_rights purpose reaches the ledger only through a mapping
 *     usable for consent processing. The default table has ZERO exact
 *     mappings and every candidate is pendingOwnerDecision, broader or
 *     unmapped, so every user_rights purpose is currently blocked and
 *     nothing is written. An owner-approved table can be injected
 *     (validated at construction); the default is never widened here.
 *   - Retention/deletion eligibility always goes through the mapped
 *     eligibility gate, which requires an exact owner-approved
 *     mapping in either direction, so with the default table nothing
 *     is deletion-eligible. Eligibility is dry-run only:
 *     `deletionPerformed: false` (literal) on every result; there is
 *     no delete path in this service.
 *
 * CAS conflicts are surfaced, never swallowed: the persistence layer
 * retries bounded times and then throws
 * ConsentRetentionUnavailableError, which propagates unchanged, as do
 * corrupt-record and caller-input errors from the ledger modules.
 *
 * Summaries carry counts/status only: no uid, eventId or hash is ever
 * returned, and unknown purposes/categories are never echoed back
 * (they may carry personal data).
 */

export const CONSENT_SERVICE_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  deletionEnabled: false,
  dryRunOnly: true,
  routeWired: false,
  liveBackendWired: false,
  requiresInjectedBackend: true,
  fallbackStore: false,
  mappingVersion: CONSENT_VOCABULARY_MAPPING_VERSION,
  /** Computed from the default table: currently zero, by design. */
  exactMappingCount: CONSENT_VOCABULARY_MAPPING.filter((e) => e.status === 'exact').length,
} as const);

/** Minimal async store the service composes; CasConsentRetentionLedger satisfies it. */
export interface ConsentServiceLedger {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;
  append(input: ConsentLedgerEventInput): Promise<ConsentLedgerEvent>;
  list(): Promise<ConsentLedgerEvent[]>;
  verifyChain(): Promise<ConsentChainVerification>;
}

export interface ConsentServiceOptions {
  /** Injected CAS backend (wrapped in CasConsentRetentionLedger). */
  backend?: ConsentCasBackend;
  /** Injected pre-built ledger; takes precedence over `backend`. */
  ledger?: ConsentServiceLedger;
  /**
   * Owner-approved mapping table. Defaults to the pinned preview table
   * (zero exact mappings, everything pending). Validated fail-closed.
   */
  mappingTable?: readonly ConsentVocabularyMappingEntry[];
  maxAttempts?: number;
  maxEvents?: number;
  ledgerId?: string;
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check. */
  env?: Record<string, string | undefined>;
  /** Refuse a non-durable backend/ledger even outside production. */
  requireDurable?: boolean;
}

export interface ConsentRecordRequest {
  uid: string;
  /** Vocabulary `purpose` is expressed in. Default 'ledger'. */
  vocabulary?: ConsentVocabulary;
  purpose: string;
  eventId?: string;
  occurredAt?: string | Date;
  noticeVersion?: string;
}

export interface ConsentRecordSummary {
  outcome: 'recorded' | 'blocked';
  action: ConsentAction;
  vocabulary: ConsentVocabulary;
  /** Resolved ledger purpose, or null when blocked/unknown (never echoed). */
  purpose: LedgerConsentPurpose | null;
  mappingStatus: ConsentMappingStatus | null;
  reasons: ConsentMappingReason[];
  status: CurrentConsentStatus | 'blocked';
  allowed: boolean;
  /** Ledger sequence of the appended event; null when blocked. */
  seq: number | null;
  eventCount: number;
  deletionPerformed: false;
}

export interface ConsentStatusSummary {
  status: CurrentConsentStatus | 'blocked';
  allowed: boolean;
  vocabulary: ConsentVocabulary;
  purpose: LedgerConsentPurpose | null;
  mappingStatus: ConsentMappingStatus | null;
  reasons: ConsentMappingReason[];
  /** Events for this (uid, purpose); counts only, uid never returned. */
  purposeEventCount: number;
  eventCount: number;
  deletionPerformed: false;
}

export interface ConsentEligibilityRequest extends DeletionEligibilityInput {
  vocabulary?: ConsentVocabulary;
  purpose: string;
}

export interface ConsentEligibilitySummary {
  eligible: boolean;
  dryRun: true;
  deletionPerformed: false;
  vocabulary: ConsentVocabulary;
  /** Allowlisted source purpose, or null for unknown input (never echoed). */
  purpose: string | null;
  mappingStatus: ConsentMappingStatus;
  pendingOwnerDecision: boolean;
  /** Allowlisted retention category, or null for unknown input. */
  category: string | null;
  retentionDays: number | null;
  expiresAt: string | null;
  reasons: MappedDeletionEligibility['reasons'];
  eventCount: number;
  chainOk: boolean;
}

const KNOWN_CATEGORIES: ReadonlySet<string> = new Set(RETENTION_POLICIES.map((p) => p.category));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unavailable(message: string): never {
  throw new ConsentRetentionUnavailableError(message);
}

interface ResolvedPurpose {
  ledgerPurpose: LedgerConsentPurpose | null;
  mappingStatus: ConsentMappingStatus | null;
  reasons: ConsentMappingReason[];
}

export class ConsentService {
  readonly kind: 'durable' | 'in-memory';
  readonly durable: boolean;

  private readonly ledger: ConsentServiceLedger;
  private readonly mappingTable: readonly ConsentVocabularyMappingEntry[];

  constructor(options: ConsentServiceOptions = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      unavailable(
        'Consent service options are malformed; failing closed rather than falling back to in-memory state.',
      );
    }
    if (
      options.requireDurable !== undefined &&
      typeof options.requireDurable !== 'boolean'
    ) {
      unavailable(
        'Consent service unavailable: requireDurable must be a boolean; failing closed.',
      );
    }
    if (
      options.env !== undefined &&
      (!isRecord(options.env) ||
        (options.env.NODE_ENV !== undefined &&
          typeof options.env.NODE_ENV !== 'string'))
    ) {
      unavailable(
        'Consent service unavailable: env declaration is malformed; failing closed.',
      );
    }
    const nodeEnv = options.env?.NODE_ENV ?? process.env.NODE_ENV;
    const table = options.mappingTable ?? CONSENT_VOCABULARY_MAPPING;
    if (!validateConsentVocabularyMapping(table).ok) {
      throw new ConsentRetentionUnavailableError(
        'Consent vocabulary mapping table is invalid; refusing configuration.',
      );
    }
    this.mappingTable = table;
    if (options.backend && options.ledger) {
      throw new ConsentRetentionUnavailableError(
        'Ambiguous consent configuration: inject backend or ledger, not both.',
      );
    }
    const tuning =
      options.maxAttempts !== undefined ||
      options.maxEvents !== undefined ||
      options.ledgerId !== undefined;
    if (tuning && !options.backend) {
      throw new ConsentRetentionUnavailableError(
        'Consent CAS tuning without a backend is not a configuration; refusing it.',
      );
    }
    if (options.ledger) {
      const ledger = options.ledger;
      if (
        typeof ledger.append !== 'function' ||
        typeof ledger.list !== 'function' ||
        typeof ledger.verifyChain !== 'function' ||
        (ledger.kind !== 'durable' && ledger.kind !== 'in-memory') ||
        typeof ledger.durable !== 'boolean' ||
        (ledger.kind === 'durable') !== ledger.durable
      ) {
        throw new ConsentRetentionUnavailableError(
          'Injected consent ledger is malformed; failing closed.',
        );
      }
      if (nodeEnv === 'production' && !ledger.durable) {
        throw new ConsentRetentionUnavailableError(
          'Durable consent ledger store is not configured; consent decisions fail closed in production rather than falling back to in-memory state.',
        );
      }
      this.ledger = ledger;
    } else if (options.backend) {
      // Pass the resolved NODE_ENV through so an env object without
      // NODE_ENV cannot bypass the CAS ledger's production check.
      this.ledger = new CasConsentRetentionLedger(options.backend, {
        ...options,
        env: { NODE_ENV: nodeEnv },
      });
    } else {
      throw new ConsentRetentionUnavailableError(
        'A consent backend or ledger must be injected; no live or preview fallback exists. Failing closed.',
      );
    }
    if (options.requireDurable === true && !this.ledger.durable) {
      throw new ConsentRetentionUnavailableError(
        'Durable consent ledger store is required but not configured; failing closed rather than falling back to in-memory state.',
      );
    }
    this.kind = this.ledger.kind;
    this.durable = this.ledger.durable;
  }

  /**
   * Resolve a caller purpose to a ledger purpose. Ledger-native needs
   * no translation; anything else must pass the vocabulary gate for
   * consent processing (never usable with the default table).
   */
  private resolvePurpose(vocabulary: ConsentVocabulary, purpose: string): ResolvedPurpose {
    if (vocabulary === 'ledger' && isLedgerConsentPurpose(purpose)) {
      return { ledgerPurpose: purpose, mappingStatus: null, reasons: [] };
    }
    const mapping = mapConsentPurpose(
      { from: vocabulary, purpose, use: 'consent_processing' },
      { table: this.mappingTable },
    );
    if (mapping.usable && isLedgerConsentPurpose(mapping.mappedPurpose)) {
      return {
        ledgerPurpose: mapping.mappedPurpose,
        mappingStatus: mapping.status,
        reasons: mapping.reasons,
      };
    }
    return { ledgerPurpose: null, mappingStatus: mapping.status, reasons: mapping.reasons };
  }

  private async record(
    action: ConsentAction,
    request: ConsentRecordRequest,
  ): Promise<ConsentRecordSummary> {
    const vocabulary = request.vocabulary ?? 'ledger';
    const resolved = this.resolvePurpose(vocabulary, request.purpose);
    if (!resolved.ledgerPurpose) {
      // Fail closed before any write; count read also surfaces a
      // corrupt/unavailable store instead of masking it as a block.
      const events = await this.ledger.list();
      return {
        outcome: 'blocked',
        action,
        vocabulary,
        purpose: null,
        mappingStatus: resolved.mappingStatus,
        reasons: resolved.reasons,
        status: 'blocked',
        allowed: false,
        seq: null,
        eventCount: events.length,
        deletionPerformed: false,
      };
    }
    // CAS conflict / corrupt store / invalid caller input propagate.
    const appended = await this.ledger.append({
      eventId: request.eventId,
      uid: request.uid,
      purpose: resolved.ledgerPurpose,
      action,
      occurredAt: request.occurredAt,
      noticeVersion: request.noticeVersion,
    });
    const events = await this.ledger.list();
    return {
      outcome: 'recorded',
      action,
      vocabulary,
      purpose: resolved.ledgerPurpose,
      mappingStatus: resolved.mappingStatus,
      reasons: resolved.reasons,
      status: action === 'grant' ? 'granted' : 'withdrawn',
      allowed: action === 'grant',
      seq: appended.seq,
      eventCount: events.length,
      deletionPerformed: false,
    };
  }

  recordConsent(request: ConsentRecordRequest): Promise<ConsentRecordSummary> {
    return this.record('grant', request);
  }

  withdrawConsent(request: ConsentRecordRequest): Promise<ConsentRecordSummary> {
    return this.record('withdraw', request);
  }

  async getConsentStatus(request: {
    uid: string;
    vocabulary?: ConsentVocabulary;
    purpose: string;
  }): Promise<ConsentStatusSummary> {
    const vocabulary = request.vocabulary ?? 'ledger';
    const resolved = this.resolvePurpose(vocabulary, request.purpose);
    const events = await this.ledger.list();
    if (!resolved.ledgerPurpose) {
      return {
        status: 'blocked',
        allowed: false,
        vocabulary,
        purpose: null,
        mappingStatus: resolved.mappingStatus,
        reasons: resolved.reasons,
        purposeEventCount: 0,
        eventCount: events.length,
        deletionPerformed: false,
      };
    }
    const current = currentConsent(events, request.uid, resolved.ledgerPurpose);
    return {
      status: current.status,
      allowed: current.allowed,
      vocabulary,
      purpose: resolved.ledgerPurpose,
      mappingStatus: resolved.mappingStatus,
      reasons: resolved.reasons,
      purposeEventCount: events.filter(
        (e) => e.uid === request.uid && e.purpose === resolved.ledgerPurpose,
      ).length,
      eventCount: events.length,
      deletionPerformed: false,
    };
  }

  /**
   * Dry-run retention/deletion eligibility through the mapped gate.
   * The stored chain is loaded and verified first: eligibility is
   * never evaluated over a corrupt or tampered ledger. Never deletes.
   */
  async evaluateRetentionEligibility(
    request: ConsentEligibilityRequest,
  ): Promise<ConsentEligibilitySummary> {
    const vocabulary = request.vocabulary ?? 'ledger';
    const events = await this.ledger.list();
    const chain = verifyConsentChain(events);
    if (!chain.ok) {
      throw new ConsentRetentionUnavailableError(
        'Stored consent chain verification failed (possible tampering); failing closed.',
      );
    }
    const { vocabulary: _vocabulary, purpose, ...eligibilityInput } = request;
    const result = evaluateMappedDeletionEligibility(
      { from: vocabulary, purpose, ...eligibilityInput },
      { table: this.mappingTable },
    );
    return {
      eligible: result.eligible,
      dryRun: true,
      deletionPerformed: false,
      vocabulary,
      purpose: result.mapping.sourcePurpose,
      mappingStatus: result.mapping.status,
      pendingOwnerDecision: result.mapping.pendingOwnerDecision,
      category: KNOWN_CATEGORIES.has(result.category) ? result.category : null,
      retentionDays: result.retentionDays,
      expiresAt: result.expiresAt,
      reasons: result.reasons,
      eventCount: events.length,
      chainOk: chain.ok,
    };
  }
}

export function createConsentService(options: ConsentServiceOptions = {}): ConsentService {
  return new ConsentService(options);
}

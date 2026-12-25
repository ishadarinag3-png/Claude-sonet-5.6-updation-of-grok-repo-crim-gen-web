import { createHash } from 'node:crypto';
import {
  LEDGER_CONSENT_PURPOSES,
  evaluateDeletionEligibility,
  type DeletionEligibilityInput,
  type DeletionEligibilityReason,
} from './consent-retention.server';
import { CONSENT_PURPOSES } from './user-rights.server';

/**
 * Consent purpose vocabulary mapping (interface grade, fail-closed).
 *
 * Two consent vocabularies exist and they do NOT align:
 *   ledger      (lib/consent-retention.server.ts LEDGER_CONSENT_PURPOSES):
 *     'account', 'analytics', 'marketing', 'ai-processing'
 *   user_rights (lib/user-rights.server.ts CONSENT_PURPOSES):
 *     'account_service', 'learning_progress',
 *     'external_ai_processing', 'marketing_communications'
 * No purpose string is shared. This module is the explicit mapping table
 * between them so the two are never silently conflated.
 *
 * Honesty rules:
 *   - No entry is 'exact': lexical similarity is not equivalence. Every
 *     entry is pendingOwnerDecision until the owner/counsel signs off.
 *   - 'analytics' (ledger) and 'learning_progress' (user_rights) have no
 *     counterpart at all and are 'unmapped' with a null target; they are
 *     NOT mapped onto each other.
 *   - Candidate pairs read as narrower ledger->user_rights (e.g. ledger
 *     'marketing' is wider than 'marketing_communications') and therefore
 *     broader in reverse. That scope reading is a candidate for owner
 *     review, not an approved equivalence.
 *
 * Fail-closed rules (mapping must never widen consent or retention):
 *   - 'broader' and 'unmapped' mappings are never usable, for any use.
 *   - Retention/deletion-eligibility use requires an 'exact', owner-
 *     approved mapping; 'narrower' never drives eligibility either.
 *   - A 'narrower' mapping may only narrow consent processing, and only
 *     once owner-approved (pending entries are unusable everywhere).
 *   - Unknown / cross-vocabulary purposes fail closed and are never
 *     echoed back (they may carry personal data).
 *
 * Dry-run only: there is no deletion or retention enforcement here;
 * every result carries `dryRun: true` and `deletionPerformed: false`
 * typed as the literal `false`. The table is version-pinned with a
 * SHA-256 fingerprint: changing any entry changes the fingerprint, so a
 * change cannot land under the pinned version without a version bump
 * (and a new fingerprint) reviewed together.
 */

export const CONSENT_VOCABULARY_MAPPING_VERSION = 1;

/** Pinned fingerprint of (version, table); see computeMappingFingerprint. */
export const CONSENT_VOCABULARY_MAPPING_FINGERPRINT =
  'c2ad907feb7d26dbe9f9b00059e5aa51fd8ae344ebb8b8ca57e7b220dacfb484';

export const CONSENT_VOCABULARY_POLICY = {
  mode: 'preview',
  ownerApproved: false,
  deletionEnabled: false,
  dryRunOnly: true,
  version: CONSENT_VOCABULARY_MAPPING_VERSION,
} as const;

export type ConsentVocabulary = 'ledger' | 'user_rights';

/**
 * Scope of the TARGET relative to the source purpose:
 * exact = same scope; narrower = target covers less than source;
 * broader = target covers more than source (widens: never usable);
 * unmapped = no counterpart exists.
 */
export type ConsentMappingStatus = 'exact' | 'narrower' | 'broader' | 'unmapped';

export interface ConsentVocabularyMappingEntry {
  from: ConsentVocabulary;
  sourcePurpose: string;
  /** Null iff status is 'unmapped'. */
  targetPurpose: string | null;
  status: ConsentMappingStatus;
  /** True for every non-exact entry until owner/counsel sign-off. */
  pendingOwnerDecision: boolean;
  rationale: string;
}

export const CONSENT_VOCABULARY_MAPPING: readonly ConsentVocabularyMappingEntry[] = [
  {
    from: 'ledger',
    sourcePurpose: 'account',
    targetPurpose: 'account_service',
    status: 'narrower',
    pendingOwnerDecision: true,
    rationale:
      "Candidate only: ledger 'account' reads wider than 'account_service'; equivalence is an owner/counsel decision.",
  },
  {
    from: 'ledger',
    sourcePurpose: 'analytics',
    targetPurpose: null,
    status: 'unmapped',
    pendingOwnerDecision: true,
    rationale:
      "No user-rights purpose covers analytics; 'learning_progress' is a different purpose and must not be substituted.",
  },
  {
    from: 'ledger',
    sourcePurpose: 'marketing',
    targetPurpose: 'marketing_communications',
    status: 'narrower',
    pendingOwnerDecision: true,
    rationale:
      "Candidate only: ledger 'marketing' reads wider than 'marketing_communications'; equivalence is an owner/counsel decision.",
  },
  {
    from: 'ledger',
    sourcePurpose: 'ai-processing',
    targetPurpose: 'external_ai_processing',
    status: 'narrower',
    pendingOwnerDecision: true,
    rationale:
      "Candidate only: ledger 'ai-processing' reads wider than 'external_ai_processing' (internal processing included); equivalence is an owner/counsel decision.",
  },
  {
    from: 'user_rights',
    sourcePurpose: 'account_service',
    targetPurpose: 'account',
    status: 'broader',
    pendingOwnerDecision: true,
    rationale:
      "Reverse of the account candidate: target 'account' reads wider than source, so this direction widens and fails closed.",
  },
  {
    from: 'user_rights',
    sourcePurpose: 'learning_progress',
    targetPurpose: null,
    status: 'unmapped',
    pendingOwnerDecision: true,
    rationale:
      "No ledger purpose covers learning progress; 'analytics' is a different purpose and must not be substituted.",
  },
  {
    from: 'user_rights',
    sourcePurpose: 'external_ai_processing',
    targetPurpose: 'ai-processing',
    status: 'broader',
    pendingOwnerDecision: true,
    rationale:
      "Reverse of the AI candidate: target 'ai-processing' reads wider than source, so this direction widens and fails closed.",
  },
  {
    from: 'user_rights',
    sourcePurpose: 'marketing_communications',
    targetPurpose: 'marketing',
    status: 'broader',
    pendingOwnerDecision: true,
    rationale:
      "Reverse of the marketing candidate: target 'marketing' reads wider than source, so this direction widens and fails closed.",
  },
] as const;

const VOCABULARY_PURPOSES: Record<ConsentVocabulary, readonly string[]> = {
  ledger: LEDGER_CONSENT_PURPOSES,
  user_rights: CONSENT_PURPOSES,
};

const OTHER_VOCABULARY: Record<ConsentVocabulary, ConsentVocabulary> = {
  ledger: 'user_rights',
  user_rights: 'ledger',
};

/* ------------------------------------------------------------------ */
/* Fingerprint + table validation                                      */
/* ------------------------------------------------------------------ */

/** Deterministic JSON: object keys sorted at every depth. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
  return `{${entries.join(',')}}`;
}

/**
 * SHA-256 over the version and the order-independent table contents.
 * Any entry change (status, target, pending flag, rationale) or a
 * version bump produces a different fingerprint.
 */
export function computeMappingFingerprint(
  version: number,
  table: readonly ConsentVocabularyMappingEntry[],
): string {
  const sorted = [...table].sort((a, b) =>
    `${a.from}:${a.sourcePurpose}`.localeCompare(`${b.from}:${b.sourcePurpose}`),
  );
  return createHash('sha256')
    .update(canonicalJson({ version, entries: sorted }), 'utf8')
    .digest('hex');
}

export interface ConsentVocabularyValidation {
  ok: boolean;
  failures: string[];
}

/**
 * Structural validation: every purpose in both vocabularies covered
 * exactly once, targets drawn from the opposite vocabulary, unmapped
 * iff null target, and every non-exact entry flagged pending owner
 * decision. Does not judge semantic equivalence (owner/counsel).
 */
export function validateConsentVocabularyMapping(
  table: readonly ConsentVocabularyMappingEntry[],
): ConsentVocabularyValidation {
  const failures: string[] = [];
  const seen = new Set<string>();
  for (const entry of table) {
    const key = `${entry.from}:${entry.sourcePurpose}`;
    if (seen.has(key)) failures.push(`duplicate entry ${key}`);
    seen.add(key);
    if (entry.from !== 'ledger' && entry.from !== 'user_rights') {
      failures.push(`unknown vocabulary in entry ${key}`);
      continue;
    }
    if (!VOCABULARY_PURPOSES[entry.from].includes(entry.sourcePurpose)) {
      failures.push(`source purpose not in ${entry.from} vocabulary: ${key}`);
    }
    if (!['exact', 'narrower', 'broader', 'unmapped'].includes(entry.status)) {
      failures.push(`unknown status in entry ${key}`);
    }
    if (entry.status === 'unmapped' && entry.targetPurpose !== null) {
      failures.push(`unmapped entry must have null target: ${key}`);
    }
    if (entry.status !== 'unmapped') {
      if (
        entry.targetPurpose === null ||
        !VOCABULARY_PURPOSES[OTHER_VOCABULARY[entry.from]].includes(entry.targetPurpose)
      ) {
        failures.push(`target purpose not in opposite vocabulary: ${key}`);
      }
    }
    if (entry.status !== 'exact' && entry.pendingOwnerDecision !== true) {
      failures.push(`non-exact entry must be pendingOwnerDecision: ${key}`);
    }
    if (!entry.rationale || !entry.rationale.trim()) {
      failures.push(`entry missing rationale: ${key}`);
    }
  }
  for (const from of ['ledger', 'user_rights'] as const) {
    for (const purpose of VOCABULARY_PURPOSES[from]) {
      if (!seen.has(`${from}:${purpose}`)) failures.push(`missing entry ${from}:${purpose}`);
    }
  }
  return { ok: failures.length === 0, failures };
}

/* ------------------------------------------------------------------ */
/* Mapping decision (fail-closed, dry-run)                             */
/* ------------------------------------------------------------------ */

export type ConsentMappingUse = 'retention_deletion_eligibility' | 'consent_processing';

export type ConsentMappingReason =
  | 'exact_mapping'
  | 'narrower_mapping_approved'
  | 'narrower_mapping_not_for_eligibility'
  | 'broader_mapping_fails_closed'
  | 'unmapped_purpose'
  | 'unknown_source_purpose'
  | 'pending_owner_decision';

export interface ConsentMappingDecision {
  from: ConsentVocabulary;
  /** Allowlisted source purpose, or null for unknown input (never echoed). */
  sourcePurpose: string | null;
  /** Candidate target for review; non-null does NOT mean usable. */
  mappedPurpose: string | null;
  status: ConsentMappingStatus;
  pendingOwnerDecision: boolean;
  use: ConsentMappingUse;
  /** True only when this mapping may actually drive the requested use. */
  usable: boolean;
  reasons: ConsentMappingReason[];
  mappingVersion: number;
  dryRun: true;
  deletionPerformed: false;
}

export function mapConsentPurpose(
  input: { from: ConsentVocabulary; purpose: string; use: ConsentMappingUse },
  options: { table?: readonly ConsentVocabularyMappingEntry[] } = {},
): ConsentMappingDecision {
  const base = {
    from: input.from,
    use: input.use,
    mappingVersion: CONSENT_VOCABULARY_MAPPING_VERSION,
    dryRun: true as const,
    deletionPerformed: false as const,
  };
  const known =
    (input.from === 'ledger' || input.from === 'user_rights') &&
    typeof input.purpose === 'string' &&
    VOCABULARY_PURPOSES[input.from].includes(input.purpose);
  if (!known) {
    return {
      ...base,
      sourcePurpose: null,
      mappedPurpose: null,
      status: 'unmapped',
      pendingOwnerDecision: true,
      usable: false,
      reasons: ['unknown_source_purpose', 'unmapped_purpose'],
    };
  }
  const table = options.table ?? CONSENT_VOCABULARY_MAPPING;
  const entry = table.find(
    (e) => e.from === input.from && e.sourcePurpose === input.purpose,
  );
  if (!entry) {
    return {
      ...base,
      sourcePurpose: input.purpose,
      mappedPurpose: null,
      status: 'unmapped',
      pendingOwnerDecision: true,
      usable: false,
      reasons: ['unmapped_purpose'],
    };
  }
  const decision = {
    ...base,
    sourcePurpose: entry.sourcePurpose,
    mappedPurpose: entry.targetPurpose,
    status: entry.status,
    pendingOwnerDecision: entry.pendingOwnerDecision,
  };
  if (entry.status === 'unmapped') {
    return { ...decision, usable: false, reasons: ['unmapped_purpose'] };
  }
  if (entry.status === 'broader') {
    return {
      ...decision,
      usable: false,
      reasons: [
        'broader_mapping_fails_closed',
        ...(entry.pendingOwnerDecision ? ['pending_owner_decision' as const] : []),
      ],
    };
  }
  if (entry.pendingOwnerDecision) {
    return {
      ...decision,
      usable: false,
      reasons: [
        'pending_owner_decision',
        ...(entry.status === 'narrower' && input.use === 'retention_deletion_eligibility'
          ? ['narrower_mapping_not_for_eligibility' as const]
          : []),
      ],
    };
  }
  if (entry.status === 'narrower') {
    // Approved narrowing may narrow consent processing, but eligibility
    // (retention/deletion) requires exact scope in both directions.
    return input.use === 'consent_processing'
      ? { ...decision, usable: true, reasons: ['narrower_mapping_approved'] }
      : { ...decision, usable: false, reasons: ['narrower_mapping_not_for_eligibility'] };
  }
  return { ...decision, usable: true, reasons: ['exact_mapping'] };
}

/* ------------------------------------------------------------------ */
/* Mapped deletion eligibility (dry-run gate over retention policy)    */
/* ------------------------------------------------------------------ */

export interface MappedDeletionEligibility {
  eligible: boolean;
  dryRun: true;
  deletionPerformed: false;
  category: string;
  retentionDays: number | null;
  expiresAt: string | null;
  reasons: Array<DeletionEligibilityReason | 'mapping_not_usable_for_eligibility'>;
  mapping: ConsentMappingDecision;
}

/**
 * Retention/deletion eligibility reached through a purpose mapping.
 * Unless the mapping is exact and owner-approved, eligibility is
 * blocked before the retention policy is even consulted, so a
 * candidate/broader/unmapped mapping can never make a record
 * deletion-eligible. Never deletes.
 */
export function evaluateMappedDeletionEligibility(
  input: { from: ConsentVocabulary; purpose: string } & DeletionEligibilityInput,
  options: { table?: readonly ConsentVocabularyMappingEntry[] } = {},
): MappedDeletionEligibility {
  const mapping = mapConsentPurpose(
    { from: input.from, purpose: input.purpose, use: 'retention_deletion_eligibility' },
    options,
  );
  if (!mapping.usable) {
    return {
      eligible: false,
      dryRun: true,
      deletionPerformed: false,
      category: String(input.category ?? ''),
      retentionDays: null,
      expiresAt: null,
      reasons: ['mapping_not_usable_for_eligibility'],
      mapping,
    };
  }
  const { from: _from, purpose: _purpose, ...eligibilityInput } = input;
  const result = evaluateDeletionEligibility(eligibilityInput);
  return { ...result, mapping };
}

/* ------------------------------------------------------------------ */
/* Audit record (no personal data: no uid is ever accepted)            */
/* ------------------------------------------------------------------ */

export interface ConsentMappingAuditRecord {
  mappingVersion: number;
  mappingFingerprint: string;
  from: ConsentVocabulary;
  sourcePurpose: string | null;
  targetPurpose: string | null;
  status: ConsentMappingStatus;
  pendingOwnerDecision: boolean;
  use: ConsentMappingUse;
  usable: boolean;
  reasons: ConsentMappingReason[];
  recordedAt: string;
  dryRun: true;
  deletionPerformed: false;
}

export function buildMappingAuditRecord(
  decision: ConsentMappingDecision,
  recordedAt: string,
): ConsentMappingAuditRecord {
  const ms = Date.parse(recordedAt);
  if (Number.isNaN(ms)) {
    throw new Error('mapping audit record requires a valid recordedAt');
  }
  return {
    mappingVersion: decision.mappingVersion,
    mappingFingerprint: CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
    from: decision.from,
    sourcePurpose: decision.sourcePurpose,
    targetPurpose: decision.mappedPurpose,
    status: decision.status,
    pendingOwnerDecision: decision.pendingOwnerDecision,
    use: decision.use,
    usable: decision.usable,
    reasons: [...decision.reasons],
    recordedAt: new Date(ms).toISOString(),
    dryRun: true,
    deletionPerformed: false,
  };
}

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

export const CONSENT_VOCABULARY_POLICY = Object.freeze({
  mode: 'preview',
  ownerApproved: false,
  deletionEnabled: false,
  dryRunOnly: true,
  version: CONSENT_VOCABULARY_MAPPING_VERSION,
} as const);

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

export const CONSENT_VOCABULARY_MAPPING: readonly ConsentVocabularyMappingEntry[] =
  Object.freeze(([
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
] as ConsentVocabularyMappingEntry[]).map((entry) => Object.freeze(entry)));

const VOCABULARY_PURPOSES: Record<ConsentVocabulary, readonly string[]> = {
  ledger: LEDGER_CONSENT_PURPOSES,
  user_rights: CONSENT_PURPOSES,
};

const OTHER_VOCABULARY: Record<ConsentVocabulary, ConsentVocabulary> = {
  ledger: 'user_rights',
  user_rights: 'ledger',
};

const STATUSES: ReadonlySet<string> = new Set(['exact', 'narrower', 'broader', 'unmapped']);
const USES: ReadonlySet<string> = new Set([
  'retention_deletion_eligibility', 'consent_processing',
]);
const ENTRY_FIELDS: ReadonlySet<string> = new Set([
  'from', 'sourcePurpose', 'targetPurpose', 'status', 'pendingOwnerDecision', 'rationale',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Snapshot table entries exactly once; malformed shapes become nulls. */
function snapshotTable(table: unknown): (Record<string, unknown> | null)[] | null {
  try {
    if (!Array.isArray(table) || table.length > 64) return null;
    return table.map((e) => (isRecord(e) ? { ...e } : null));
  } catch {
    return null;
  }
}

/** Strict entry shape: bogus status/target/pending can never be usable. */
function isValidEntry(e: Record<string, unknown> | null): e is Record<string, unknown> {
  if (e === null) return false;
  if (Object.keys(e).some((k) => !ENTRY_FIELDS.has(k))) return false;
  if (e.from !== 'ledger' && e.from !== 'user_rights') return false;
  const from = e.from as ConsentVocabulary;
  if (typeof e.sourcePurpose !== 'string'
    || !VOCABULARY_PURPOSES[from].includes(e.sourcePurpose)) return false;
  if (typeof e.status !== 'string' || !STATUSES.has(e.status)) return false;
  if (typeof e.pendingOwnerDecision !== 'boolean') return false;
  if (typeof e.rationale !== 'string' || !e.rationale.trim()) return false;
  if (e.status === 'unmapped') return e.targetPurpose === null;
  return typeof e.targetPurpose === 'string'
    && VOCABULARY_PURPOSES[OTHER_VOCABULARY[from]].includes(e.targetPurpose);
}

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
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error('mapping fingerprint requires a positive integer version');
  }
  const entries = snapshotTable(table);
  if (entries === null || entries.some((e) => !isValidEntry(e))) {
    throw new Error('mapping fingerprint requires a well-formed mapping table');
  }
  const sorted = (entries as Record<string, unknown>[]).sort((a, b) =>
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
  const entries = snapshotTable(table);
  if (entries === null) {
    return { ok: false, failures: ['mapping table must be an array within bounds'] };
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry === null) { failures.push('mapping entry must be an object'); continue; }
    const key = `${String(entry.from)}:${String(entry.sourcePurpose)}`;
    if (seen.has(key)) failures.push(`duplicate entry ${key}`);
    seen.add(key);
    if (!isValidEntry(entry)) failures.push(`malformed entry ${key}`);
    else if (entry.status !== 'exact' && entry.pendingOwnerDecision !== true) {
      failures.push(`non-exact entry must be pendingOwnerDecision: ${key}`);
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
  let from: unknown; let purpose: unknown; let use: unknown; let tableRaw: unknown;
  let optionsOk = true;
  try {
    const snap: Record<string, unknown> = isRecord(input) ? { ...input } : {};
    from = snap.from; purpose = snap.purpose; use = snap.use;
    if (options === undefined) tableRaw = undefined;
    else if (!isRecord(options)) optionsOk = false;
    else {
      const opts = { ...options };
      if (Object.keys(opts).some((k) => k !== 'table')) optionsOk = false;
      tableRaw = opts.table;
    }
  } catch {
    optionsOk = false;
  }
  const validFrom = from === 'ledger' || from === 'user_rights'
    ? (from as ConsentVocabulary) : null;
  const validUse = typeof use === 'string' && USES.has(use)
    ? (use as ConsentMappingUse) : null;
  const base = {
    from: validFrom ?? ('ledger' as const),
    use: validUse ?? ('retention_deletion_eligibility' as const),
    mappingVersion: CONSENT_VOCABULARY_MAPPING_VERSION,
    dryRun: true as const,
    deletionPerformed: false as const,
  };
  const known = validFrom !== null && typeof purpose === 'string'
    && VOCABULARY_PURPOSES[validFrom].includes(purpose);
  if (!known || validUse === null || !optionsOk) {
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
  const entries = snapshotTable(tableRaw ?? CONSENT_VOCABULARY_MAPPING);
  const matches = entries === null ? [] : entries.filter(
    (e) => e !== null && e.from === validFrom && e.sourcePurpose === purpose,
  );
  const entry = matches.length === 1 ? matches[0] : null;
  if (entry === null || !isValidEntry(entry)) {
    return {
      ...base,
      sourcePurpose: purpose as string,
      mappedPurpose: null,
      status: 'unmapped',
      pendingOwnerDecision: true,
      usable: false,
      reasons: ['unmapped_purpose'],
    };
  }
  const status = entry.status as ConsentMappingStatus;
  const pending = entry.pendingOwnerDecision as boolean;
  const decision = {
    ...base,
    sourcePurpose: entry.sourcePurpose as string,
    mappedPurpose: entry.targetPurpose as string | null,
    status,
    pendingOwnerDecision: pending,
  };
  if (status === 'unmapped') {
    return { ...decision, usable: false, reasons: ['unmapped_purpose'] };
  }
  if (status === 'broader') {
    return {
      ...decision,
      usable: false,
      reasons: [
        'broader_mapping_fails_closed',
        ...(pending ? ['pending_owner_decision' as const] : []),
      ],
    };
  }
  if (pending) {
    return {
      ...decision,
      usable: false,
      reasons: [
        'pending_owner_decision',
        ...(status === 'narrower' && validUse === 'retention_deletion_eligibility'
          ? ['narrower_mapping_not_for_eligibility' as const]
          : []),
      ],
    };
  }
  if (status === 'narrower') {
    return validUse === 'consent_processing'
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
  const snap: Record<string, unknown> = isRecord(input) ? { ...input } : {};
  const mapping = mapConsentPurpose(
    {
      from: snap.from as ConsentVocabulary,
      purpose: snap.purpose as string,
      use: 'retention_deletion_eligibility',
    },
    options,
  );
  if (!mapping.usable) {
    return {
      eligible: false,
      dryRun: true,
      deletionPerformed: false,
      category: typeof snap.category === 'string' ? snap.category : '',
      retentionDays: null,
      expiresAt: null,
      reasons: ['mapping_not_usable_for_eligibility'],
      mapping,
    };
  }
  const { from: _from, purpose: _purpose, ...eligibilityInput } = snap;
  const result = evaluateDeletionEligibility(
    eligibilityInput as unknown as DeletionEligibilityInput,
  );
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

const REASONS: ReadonlySet<string> = new Set([
  'exact_mapping', 'narrower_mapping_approved',
  'narrower_mapping_not_for_eligibility', 'broader_mapping_fails_closed',
  'unmapped_purpose', 'unknown_source_purpose', 'pending_owner_decision',
]);

export function buildMappingAuditRecord(
  decision: ConsentMappingDecision,
  recordedAt: string,
): ConsentMappingAuditRecord {
  if (typeof recordedAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(recordedAt)) {
    throw new Error('mapping audit record requires a valid recordedAt');
  }
  const ms = Date.parse(recordedAt);
  if (Number.isNaN(ms)) {
    throw new Error('mapping audit record requires a valid recordedAt');
  }
  let snap: Record<string, unknown>;
  try {
    if (!isRecord(decision)) throw new Error('malformed');
    snap = { ...decision };
    if (Array.isArray(snap.reasons)) snap.reasons = [...snap.reasons];
  } catch {
    throw new Error('mapping audit record requires a well-formed decision');
  }
  const from = snap.from;
  const sourceOk = snap.sourcePurpose === null
    || (typeof snap.sourcePurpose === 'string'
      && (from === 'ledger' || from === 'user_rights')
      && VOCABULARY_PURPOSES[from as ConsentVocabulary].includes(snap.sourcePurpose));
  const targetOk = snap.mappedPurpose === null
    || (typeof snap.mappedPurpose === 'string'
      && (from === 'ledger' || from === 'user_rights')
      && VOCABULARY_PURPOSES[OTHER_VOCABULARY[from as ConsentVocabulary]]
        .includes(snap.mappedPurpose));
  const DECISION_FIELDS = new Set([
    'from', 'sourcePurpose', 'mappedPurpose', 'status', 'pendingOwnerDecision',
    'use', 'usable', 'reasons', 'mappingVersion', 'dryRun', 'deletionPerformed',
  ]);
  if (Object.keys(snap).some((k) => !DECISION_FIELDS.has(k))
    || (from !== 'ledger' && from !== 'user_rights')
    || typeof snap.use !== 'string' || !USES.has(snap.use)
    || typeof snap.status !== 'string' || !STATUSES.has(snap.status)
    || typeof snap.pendingOwnerDecision !== 'boolean'
    || typeof snap.usable !== 'boolean'
    || !Number.isSafeInteger(snap.mappingVersion)
    || (snap.mappingVersion as number) < 1
    || snap.dryRun !== true || snap.deletionPerformed !== false
    || !sourceOk || !targetOk
    || !Array.isArray(snap.reasons) || snap.reasons.length === 0
    || snap.reasons.some((r) => typeof r !== 'string' || !REASONS.has(r))
    // A usable claim must be internally consistent: exact/narrower,
    // approved, with a real target. Anything else is malformed.
    || (snap.usable === true && (snap.pendingOwnerDecision !== false
      || snap.mappedPurpose === null
      || (snap.status !== 'exact' && snap.status !== 'narrower')))) {
    throw new Error('mapping audit record requires a well-formed decision');
  }
  return {
    mappingVersion: snap.mappingVersion as number,
    mappingFingerprint: CONSENT_VOCABULARY_MAPPING_FINGERPRINT,
    from: from as ConsentVocabulary,
    sourcePurpose: snap.sourcePurpose as string | null,
    targetPurpose: snap.mappedPurpose as string | null,
    status: snap.status as ConsentMappingStatus,
    pendingOwnerDecision: snap.pendingOwnerDecision as boolean,
    use: snap.use as ConsentMappingUse,
    usable: snap.usable as boolean,
    reasons: [...(snap.reasons as ConsentMappingReason[])],
    recordedAt: new Date(ms).toISOString(),
    dryRun: true,
    deletionPerformed: false,
  };
}

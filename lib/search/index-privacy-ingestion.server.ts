import {
  dispositionEligibility,
  validatePrivacyDisposition,
  type PrivacyDispositionState,
} from '../privacy-disposition.server';
import {
  IndexIngestionError,
  planIndexIngestion,
  type IndexIngestionChunkRecord,
  type IndexIngestionPlan,
  type IndexManifestEntry,
} from './index-ingestion.server';

/**
 * Privacy-disposition-aware index ingestion planning (server-only,
 * DRY-RUN ONLY, indexing OFF).
 *
 * Composition, not a second planner: this module checks each record
 * that carries an opaque `privacyItemId` against the privacy
 * disposition register (lib/privacy-disposition.server.ts), rewrites
 * the record, and hands the batch to the existing dry-run planner
 * (planIndexIngestion), which owns exclusion/tombstone/stale/no-op
 * semantics, idempotency keys and deterministic ordering. Nothing is
 * duplicated and nothing is written: the disposition lookup is
 * read-only, no index/provider/network is touched, and the result
 * plan is exactly the IndexIngestionPlan the pipeline already
 * consumes.
 *
 * Fail-closed contract:
 * - A record carrying a privacyItemId is planned only when its
 *   disposition is cleared-for-level-b (four-eyes, per the register).
 *   Quarantined, under-review, permanently-excluded,
 *   escalated-to-counsel, unknown (no record), corrupt/forged,
 *   mismatched-id, lookup-throwing and lookup-unavailable items are
 *   all rewritten as privacy holdouts, so the planner rejects them —
 *   or tombstones them when the manifest already holds the chunk
 *   (eviction wins over staleness). The plan reason stays the
 *   existing `privacy_holdout` code the applier allowlists; the
 *   specific disposition reason is reported counts-only in
 *   `privacy.reasons` (no privacy ids, chunk ids or error text).
 * - A non-opaque privacyItemId (personal-data-shaped, empty,
 *   non-string) is rejected the same way WITHOUT calling the lookup,
 *   so such a value never reaches a store or a log.
 * - Eligible (cleared) items are capped at Level B: a Level A claim
 *   is downgraded to B, B stays B, C is never upgraded, D stays
 *   excluded by the planner, and no privacy-checked upsert can carry
 *   an official-verified badge. Clearance does NOT override the
 *   record's own quarantine/privacyHoldout flags — those bars still
 *   exclude, exactly as the planner already treats them.
 * - Records WITHOUT a privacyItemId follow existing planner
 *   behaviour unchanged (including a Level A claim planning as A
 *   with the badge still false while the Level A count is 0).
 *   Absence of an id is not a clearance and grants nothing new; such
 *   records are counted in `privacy.withoutPrivacyId` so the legacy
 *   path stays visible. Callers handling hold-out corpus must attach
 *   the opaque id — that wiring decision is not made here.
 * - Duplicate chunkIds and malformed/duplicate manifests fail closed
 *   in the planner BEFORE any disposition lookup runs, so no partial
 *   plan and no lookup side effect (there are none) can occur.
 * - One lookup per distinct privacyItemId per call: every chunk of
 *   the same item is judged against the same disposition snapshot.
 *
 * Gate 0 (source legality / privacy register + counsel review)
 * remains open, the real Level A count remains 0, the judgment pilot
 * remains unintegrated, and payments/external AI remain OFF. This
 * module authorises no ingestion, indexing, publication or coverage
 * claim; lifting any of that is a separate owner decision.
 */

export interface PrivacyAwareIndexIngestionRecord
  extends IndexIngestionChunkRecord {
  /**
   * Opaque privacy disposition item id (register vocabulary: letters,
   * digits, dot, dash, underscore; max 128 chars). Stripped before
   * planning: it never appears in the plan or the summary.
   */
  privacyItemId?: string;
}

/**
 * Read-only disposition lookup. May return the raw stored record
 * (never trusted — it is re-validated here), a validated entry, or
 * null/undefined for unknown. Throwing fails the item closed.
 */
export type PrivacyDispositionLookup = (
  privacyItemId: string,
) => Promise<unknown> | unknown;

export interface PrivacyIngestionDeps {
  /** Takes precedence over `register` when both are supplied. */
  lookup?: PrivacyDispositionLookup;
  /** Register-shaped read seam; only `get` is ever called. */
  register?: { get(privacyItemId: string): Promise<unknown> };
}

/** Counts-only disposition breakdown; no ids of any kind. */
export interface PrivacyIngestionSummary {
  /** Records carrying a privacyItemId that were disposition-checked. */
  checked: number;
  eligible: number;
  ineligible: number;
  /** Records with no privacyItemId (existing planner behaviour). */
  withoutPrivacyId: number;
  /** Eligible records whose Level A claim was downgraded to B. */
  cappedToLevelB: number;
  /** Ineligible records the planner rejected as privacy_holdout. */
  rejectedByPrivacy: number;
  /** Ineligible records the planner tombstoned as privacy_holdout. */
  tombstonedByPrivacy: number;
  reasons: {
    unknown: number;
    quarantined: number;
    underReview: number;
    permanentlyExcluded: number;
    escalatedToCounsel: number;
    corruptOrLookupFailed: number;
    invalidPrivacyId: number;
    lookupUnavailable: number;
  };
}

export interface PrivacyAwareIndexIngestionResult {
  /** Always true: planning only, nothing is applied. */
  dryRun: true;
  /** Always false while Gate 0 is open. */
  indexingEnabled: false;
  gate0: 'open';
  /** Always 0: this composition performs no writes anywhere. */
  writes: 0;
  /** The existing planner's plan, ready for the dry-run pipeline. */
  plan: IndexIngestionPlan;
  privacy: PrivacyIngestionSummary;
}

/** Same opaque-id shape the disposition register enforces. */
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

type DispositionOutcome =
  | { eligible: true }
  | { eligible: false; reason: keyof PrivacyIngestionSummary['reasons'] };

const STATE_REASONS: Record<
  Exclude<PrivacyDispositionState, 'cleared-for-level-b'>,
  keyof PrivacyIngestionSummary['reasons']
> = {
  quarantined: 'quarantined',
  'under-review': 'underReview',
  'permanently-excluded': 'permanentlyExcluded',
  'escalated-to-counsel': 'escalatedToCounsel',
};

async function checkDisposition(
  privacyItemId: string,
  lookup: PrivacyDispositionLookup | null,
): Promise<DispositionOutcome> {
  if (!lookup) return { eligible: false, reason: 'lookupUnavailable' };
  let raw: unknown;
  try {
    raw = await lookup(privacyItemId);
  } catch {
    // Lookup/store failure fails closed; error text is never echoed.
    return { eligible: false, reason: 'corruptOrLookupFailed' };
  }
  if (raw === null || raw === undefined) {
    return { eligible: false, reason: 'unknown' };
  }
  try {
    const entry = validatePrivacyDisposition(raw);
    // Snapshot the validated fields once; eligibility and the reason
    // code must judge the same state.
    const itemId = entry.itemId;
    const state = entry.state;
    if (itemId !== privacyItemId) {
      return { eligible: false, reason: 'corruptOrLookupFailed' };
    }
    if (dispositionEligibility(entry).eligible) return { eligible: true };
    const reason = STATE_REASONS[state as keyof typeof STATE_REASONS];
    if (!reason) return { eligible: false, reason: 'corruptOrLookupFailed' };
    return { eligible: false, reason };
  } catch {
    // Corrupt/forged stored record fails closed.
    return { eligible: false, reason: 'corruptOrLookupFailed' };
  }
}

/**
 * Plan (never apply) ingestion of one batch, gating every record
 * that carries a privacyItemId on its disposition eligibility.
 * See the module contract. Throws only the planner's typed
 * IndexIngestionError for duplicate chunkIds / unusable manifests.
 */
export async function planIndexIngestionWithPrivacyDisposition(
  records: readonly PrivacyAwareIndexIngestionRecord[],
  manifest: readonly IndexManifestEntry[] = [],
  deps: PrivacyIngestionDeps = {},
): Promise<PrivacyAwareIndexIngestionResult> {
  if (!Array.isArray(records) || !Array.isArray(manifest)) {
    throw new IndexIngestionError(
      'INVALID_INPUT',
      'Ingestion records and manifest must be arrays; refusing to plan.',
    );
  }
  // Snapshot deps once: a flipping getter must not swap the lookup
  // (or register) between the shape check and its use.
  const declaredLookup = deps?.lookup;
  const declaredRegister = deps?.register;
  const registerGet =
    declaredRegister && typeof declaredRegister === 'object'
      ? declaredRegister.get
      : undefined;
  const lookup: PrivacyDispositionLookup | null =
    typeof declaredLookup === 'function'
      ? declaredLookup
      : typeof registerGet === 'function'
        ? (id) => registerGet.call(declaredRegister, id)
        : null;

  // Snapshot each record's known fields AND its privacyItemId exactly
  // once. Previously the id was read during stripping and again in
  // the disposition loop, so a flipping getter could present an id
  // to the strip and none to the check, bypassing disposition
  // entirely. Unknown fields (e.g. a forged badge claim) are dropped.
  const snapshots = records.map((record) => {
    if (!record || typeof record !== 'object') {
      return {
        base: {} as IndexIngestionChunkRecord,
        privacyItemId: undefined as unknown,
      };
    }
    return {
      base: {
        judgmentId: record.judgmentId,
        chunkId: record.chunkId,
        level: record.level,
        quarantine: record.quarantine,
        privacyHoldout: record.privacyHoldout,
        textHash: record.textHash,
        updatedAt: record.updatedAt,
      } as IndexIngestionChunkRecord,
      privacyItemId: record.privacyItemId as unknown,
    };
  });
  const stripped: IndexIngestionChunkRecord[] = snapshots.map((s) => s.base);

  // Planner validation first (duplicate chunkIds, manifest shape):
  // a batch that cannot be planned fails closed before any lookup.
  planIndexIngestion(stripped, manifest);

  const privacy: PrivacyIngestionSummary = {
    checked: 0,
    eligible: 0,
    ineligible: 0,
    withoutPrivacyId: 0,
    cappedToLevelB: 0,
    rejectedByPrivacy: 0,
    tombstonedByPrivacy: 0,
    reasons: {
      unknown: 0,
      quarantined: 0,
      underReview: 0,
      permanentlyExcluded: 0,
      escalatedToCounsel: 0,
      corruptOrLookupFailed: 0,
      invalidPrivacyId: 0,
      lookupUnavailable: 0,
    },
  };

  const outcomes = new Map<string, DispositionOutcome>();
  const ineligibleChunkIds = new Set<string>();
  const rewritten: IndexIngestionChunkRecord[] = [];

  for (let i = 0; i < snapshots.length; i += 1) {
    const base = snapshots[i].base;
    const privacyItemId = snapshots[i].privacyItemId;
    if (privacyItemId === undefined) {
      privacy.withoutPrivacyId += 1;
      rewritten.push(base);
      continue;
    }
    privacy.checked += 1;

    let outcome: DispositionOutcome;
    if (typeof privacyItemId !== 'string' || !OPAQUE_ID.test(privacyItemId)) {
      outcome = { eligible: false, reason: 'invalidPrivacyId' };
    } else {
      const cached = outcomes.get(privacyItemId);
      outcome = cached ?? (await checkDisposition(privacyItemId, lookup));
      outcomes.set(privacyItemId, outcome);
    }

    if (outcome.eligible) {
      privacy.eligible += 1;
      if (base.level === 'A') {
        // Clearance caps at Level B, never A / official-verified.
        privacy.cappedToLevelB += 1;
        rewritten.push({ ...base, level: 'B' });
      } else {
        rewritten.push(base);
      }
    } else {
      privacy.ineligible += 1;
      privacy.reasons[outcome.reason] += 1;
      if (typeof base.chunkId === 'string') {
        ineligibleChunkIds.add(base.chunkId);
      }
      // Strongest bar: the planner rejects, or tombstones if the
      // manifest already holds the chunk (eviction over staleness).
      rewritten.push({ ...base, privacyHoldout: true });
    }
  }

  const plan = planIndexIngestion(rewritten, manifest);

  for (const rejected of plan.rejected) {
    if (
      rejected.reason === 'privacy_holdout' &&
      rejected.chunkId !== null &&
      ineligibleChunkIds.has(rejected.chunkId)
    ) {
      privacy.rejectedByPrivacy += 1;
    }
  }
  for (const tombstone of plan.tombstones) {
    if (
      tombstone.reason === 'privacy_holdout' &&
      ineligibleChunkIds.has(tombstone.chunkId)
    ) {
      privacy.tombstonedByPrivacy += 1;
    }
  }

  return {
    dryRun: true,
    indexingEnabled: false,
    gate0: 'open',
    writes: 0,
    plan,
    privacy,
  };
}

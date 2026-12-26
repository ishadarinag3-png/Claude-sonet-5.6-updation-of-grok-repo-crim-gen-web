/**
 * Owner decision register (interface only).
 *
 * Seeds the ten owner-retained decisions owed in
 * `reports/OWNER-DECISION-PACK-2026-12-25.md`, all `pending`: no
 * decision in that pack has been made by Babbu, and this module must
 * never be read as recording one. A decision can only be recorded with
 * an explicit owner reference id, a calendar date and one of the
 * decision's declared options — there is deliberately no free-text
 * field, so notes or secrets cannot be stored or echoed through it.
 *
 * Recording a decision here closes nothing: `launchGateClosed` is
 * always `false`. Launch gates close only on their own evidence
 * (counsel sign-off, green emulator CI, staging proof, ...) plus the
 * owner's separate release decision. Gate 0 remains open, Level A
 * remains 0, payments/external AI remain OFF and Firestore rules
 * remain undeployed until those separate steps happen.
 *
 * Pure and deterministic: no I/O, no environment, no network, no clock
 * of its own (the decision date is a required injected parameter).
 * Transitions are immutable and every output is deeply frozen.
 * Rejections carry reason codes only; input values are never echoed.
 */

export type OwnerDecisionStatus = 'pending' | 'decided' | 'deferred';

export interface OwnerDecisionOption {
  id: string;
  label: string;
  /** Choosing a `deferred` option records a deferral, not a go-ahead. */
  disposition: 'decided' | 'deferred';
}

export interface OwnerDecisionDefinition {
  id: string;
  category: string;
  title: string;
  /** Opaque labels for the launch gates / work this decision blocks. */
  blockingRefs: readonly string[];
  options: readonly OwnerDecisionOption[];
}

function option(
  id: string,
  label: string,
  disposition: 'decided' | 'deferred' = 'decided',
): OwnerDecisionOption {
  return Object.freeze({ id, label, disposition });
}

function definition(def: OwnerDecisionDefinition): OwnerDecisionDefinition {
  return Object.freeze({
    ...def,
    blockingRefs: Object.freeze([...def.blockingRefs]),
    options: Object.freeze([...def.options]),
  });
}

/**
 * The owed-decision catalogue, transcribed from the 2026-12-25 owner
 * decision pack (items 1-10, in pack order). Options are the pack's
 * prepared options; none is recorded as chosen.
 */
export const OWNER_DECISION_CATALOGUE: readonly OwnerDecisionDefinition[] = Object.freeze([
  definition({
    id: 'gate0-counsel-route',
    category: 'legal',
    title: 'Gate 0 counsel — source legality and privacy sign-off',
    blockingRefs: ['launch-gate-1'],
    options: [
      option('independent-counsel-review', 'Independent Indian counsel review of the registers'),
      option('counsel-plus-data-protection-specialist', 'Counsel + data-protection specialist combined review'),
      option('defer-infrastructure-only', 'Defer; keep building infrastructure only', 'deferred'),
    ],
  }),
  definition({
    id: 'level-a-official-copy-access',
    category: 'data',
    title: 'Level A official-copy access',
    blockingRefs: ['launch-gate-2'],
    options: [
      option('official-court-sources-only', 'Official court sources only, matched record-by-record'),
      option('licensed-source', 'Licensed source under a written data licence'),
      option('no-level-a-programme-yet', 'No Level A programme yet; nothing labelled verified', 'deferred'),
    ],
  }),
  definition({
    id: 'privacy-review-ownership',
    category: 'privacy',
    title: 'Privacy review ownership',
    blockingRefs: ['launch-gate-3'],
    options: [
      option('sim-owns-disposition', 'Sim owns disposition; owner approves outcomes'),
      option('external-privacy-reviewer', 'External privacy reviewer under NDA'),
      option('keep-everything-quarantined', 'Keep everything quarantined until reviewed', 'deferred'),
    ],
  }),
  definition({
    id: 'pricing-conduct-tax-consumer',
    category: 'commercial',
    title: 'Pricing, professional conduct, tax and consumer policy',
    blockingRefs: ['launch-gate-8', 'launch-gate-9'],
    options: [
      option('qualified-advice-first', 'Qualified advice first, then owner pricing inside that advice'),
      option('free-educational-only-posture', 'Free/educational-only posture; payments stay OFF', 'deferred'),
      option('defer-commercial-launch', 'Defer commercial launch; sandbox billing only', 'deferred'),
    ],
  }),
  definition({
    id: 'owner-uid-pin-and-claim',
    category: 'identity',
    title: 'Owner UID pin and custom claim',
    blockingRefs: ['launch-gate-7'],
    options: [
      option('uid-pin', 'Pin owner UID in the live environment'),
      option('uid-pin-and-claim', 'Pin owner UID and require the owner custom claim'),
      option('defer-owner-pin', 'Defer; production owner paths stay denied by design', 'deferred'),
    ],
  }),
  definition({
    id: 'firestore-rules-deployment',
    category: 'deployment',
    title: 'Firestore rules deployment',
    blockingRefs: ['launch-gate-6'],
    options: [
      option('deploy-after-green-emulator-ci', 'Deploy only after recorded green emulator CI and owner review'),
      option('deploy-on-unit-evidence-only', 'Deploy earlier on unit-test evidence only (pack: not recommended)'),
      option('keep-rules-undeployed', 'Keep rules undeployed while no live users/data exist', 'deferred'),
    ],
  }),
  definition({
    id: 'staging-environment',
    category: 'infrastructure',
    title: 'Staging environment',
    blockingRefs: ['launch-gate-12', 'launch-gate-4', 'launch-gate-5', 'launch-gate-7'],
    options: [
      option('separate-staging-project', 'Separate staging project, payments/external AI killed'),
      option('local-only-proof', 'Local-only proof; live-proof gates stay open', 'deferred'),
      option('defer-staging', 'Defer staging until Gate 0 and pricing/conduct move', 'deferred'),
    ],
  }),
  definition({
    id: 'backup-storage',
    category: 'infrastructure',
    title: 'Backup storage',
    blockingRefs: ['launch-gate-12'],
    options: [
      option('cloud-object-storage', 'Versioned encrypted cloud object storage, restore rehearsed'),
      option('owner-held-offline-copies', 'Owner-held encrypted offline copies plus manifest verification'),
      option('defer-backup-storage', 'Defer until live users/data exist', 'deferred'),
    ],
  }),
  definition({
    id: 'ibm-bob-route',
    category: 'team',
    title: 'IBM Bob route',
    blockingRefs: [],
    options: [
      option('interactive-session-with-owner', 'Interactive session with owner present, output verified'),
      option('bob-in-codespace-owner-driving', 'Bob in the Codespace with owner driving, output verified'),
      option('check-bob-entitlement-first', 'Owner checks Bob plan/entitlement before further attempts'),
      option('park-bob', 'Park Bob; Monkey Team continues without a Bob lane', 'deferred'),
    ],
  }),
  definition({
    id: 'knight-king-repository-access',
    category: 'team',
    title: 'Knight King repository access',
    blockingRefs: [],
    options: [
      option('reports-only-no-access', 'No repository access; reports only'),
      option('read-only-access', 'Read-only repository access'),
      option('branch-pr-contribution', 'Branch/PR contribution access'),
      option('defer-access-decision', 'Defer the access decision', 'deferred'),
    ],
  }),
]);

export interface OwnerDecisionRecord {
  optionId: string;
  ownerReferenceId: string;
  decidedOn: string;
}

export interface OwnerDecisionEntry {
  decisionId: string;
  category: string;
  status: OwnerDecisionStatus;
  blockingRefs: readonly string[];
  record: OwnerDecisionRecord | null;
  supersededCount: number;
}

export interface OwnerDecisionRegister {
  entries: readonly OwnerDecisionEntry[];
  /** Always false: this module records decisions, it closes no gate. */
  launchGateClosed: false;
}

export interface RecordOwnerDecisionInput {
  decisionId: string;
  optionId: string;
  ownerReferenceId: string;
  /** Calendar date, YYYY-MM-DD. Injected; this module reads no clock. */
  decidedOn: string;
  /** Required to replace an already-recorded decision: must match its reference. */
  supersedesReferenceId?: string;
}

export type RecordOwnerDecisionResult =
  | { ok: true; register: OwnerDecisionRegister }
  | { ok: false; reasons: readonly string[] };

export interface OwnerDecisionGateBlock {
  gate: string;
  decisionIds: readonly string[];
}

export interface OwnerDecisionSummary {
  total: number;
  byStatus: Readonly<Record<OwnerDecisionStatus, number>>;
  byCategory: Readonly<
    Record<string, { total: number; pending: number; decided: number; deferred: number }>
  >;
  gatesBlockedByPending: readonly OwnerDecisionGateBlock[];
  gatesBlockedByDeferred: readonly OwnerDecisionGateBlock[];
  /** Always false: gate closure needs separate evidence + owner release. */
  launchGateClosed: false;
}

const REFERENCE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ALLOWED_KEYS = new Set([
  'decisionId',
  'optionId',
  'ownerReferenceId',
  'decidedOn',
  'supersedesReferenceId',
]);

function isRealCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function freezeEntry(entry: OwnerDecisionEntry): OwnerDecisionEntry {
  return Object.freeze({
    ...entry,
    blockingRefs: Object.freeze([...entry.blockingRefs]),
    record: entry.record ? Object.freeze({ ...entry.record }) : null,
  });
}

export function createOwnerDecisionRegister(): OwnerDecisionRegister {
  return Object.freeze({
    entries: Object.freeze(
      OWNER_DECISION_CATALOGUE.map((def) =>
        freezeEntry({
          decisionId: def.id,
          category: def.category,
          status: 'pending',
          blockingRefs: def.blockingRefs,
          record: null,
          supersededCount: 0,
        }),
      ),
    ),
    launchGateClosed: false as const,
  });
}

export function recordOwnerDecision(
  register: OwnerDecisionRegister,
  input: RecordOwnerDecisionInput,
): RecordOwnerDecisionResult {
  const reject = (reasons: string[]): RecordOwnerDecisionResult =>
    Object.freeze({ ok: false as const, reasons: Object.freeze(reasons) });

  if (!register || !Array.isArray(register.entries)) return reject(['invalid-register']);
  if (!input || typeof input !== 'object') return reject(['invalid-input']);
  if (Object.keys(input).some((key) => !ALLOWED_KEYS.has(key))) {
    return reject(['unexpected-field']);
  }

  const definitionFor = OWNER_DECISION_CATALOGUE.find((def) => def.id === input.decisionId);
  if (!definitionFor) return reject(['unknown-decision']);
  const chosen = definitionFor.options.find((o) => o.id === input.optionId);
  if (!chosen) return reject(['unknown-option']);
  if (typeof input.ownerReferenceId !== 'string' || !REFERENCE_RE.test(input.ownerReferenceId)) {
    return reject(['invalid-owner-reference']);
  }
  if (!isRealCalendarDate(input.decidedOn)) return reject(['invalid-decision-date']);

  const index = register.entries.findIndex((e) => e.decisionId === input.decisionId);
  if (index < 0) return reject(['decision-not-in-register']);
  const existing = register.entries[index] as OwnerDecisionEntry;

  let supersededCount = existing.supersededCount;
  if (existing.record) {
    if (input.supersedesReferenceId === undefined) return reject(['duplicate-decision']);
    if (input.supersedesReferenceId !== existing.record.ownerReferenceId) {
      return reject(['supersede-reference-mismatch']);
    }
    supersededCount += 1;
  } else if (input.supersedesReferenceId !== undefined) {
    return reject(['nothing-to-supersede']);
  }

  const entries = register.entries.map((entry, i) =>
    i === index
      ? freezeEntry({
          ...entry,
          status: chosen.disposition,
          record: {
            optionId: chosen.id,
            ownerReferenceId: input.ownerReferenceId,
            decidedOn: input.decidedOn,
          },
          supersededCount,
        })
      : entry,
  );
  return Object.freeze({
    ok: true as const,
    register: Object.freeze({ entries: Object.freeze(entries), launchGateClosed: false as const }),
  });
}

function gateBlocks(
  entries: readonly OwnerDecisionEntry[],
  status: OwnerDecisionStatus,
): readonly OwnerDecisionGateBlock[] {
  const byGate = new Map<string, string[]>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || entry.status !== status) continue;
    if (!Array.isArray(entry.blockingRefs)) continue;
    for (const gate of entry.blockingRefs) {
      if (typeof gate !== 'string') continue;
      const ids = byGate.get(gate) ?? [];
      ids.push(entry.decisionId);
      byGate.set(gate, ids);
    }
  }
  return Object.freeze(
    [...byGate.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([gate, decisionIds]) =>
        Object.freeze({ gate, decisionIds: Object.freeze(decisionIds) }),
      ),
  );
}

export function summarizeOwnerDecisions(register: OwnerDecisionRegister): OwnerDecisionSummary {
  const entries = Array.isArray(register?.entries) ? register.entries : [];
  const byStatus: Record<OwnerDecisionStatus, number> = { pending: 0, decided: 0, deferred: 0 };
  // Null-prototype map: a '__proto__'/'constructor' category is an
  // inert bucket, never Object.prototype pollution.
  const byCategory: Record<
    string,
    { total: number; pending: number; decided: number; deferred: number }
  > = Object.create(null) as Record<
    string,
    { total: number; pending: number; decided: number; deferred: number }
  >;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    if (
      entry.status !== 'pending' &&
      entry.status !== 'decided' &&
      entry.status !== 'deferred'
    ) continue;
    const category = typeof entry.category === 'string' ? entry.category : '';
    byStatus[entry.status as OwnerDecisionStatus] += 1;
    const bucket = byCategory[category] ?? { total: 0, pending: 0, decided: 0, deferred: 0 };
    bucket.total += 1;
    bucket[entry.status as OwnerDecisionStatus] += 1;
    byCategory[category] = bucket;
  }
  for (const bucket of Object.values(byCategory)) Object.freeze(bucket);
  return Object.freeze({
    total: entries.length,
    byStatus: Object.freeze(byStatus),
    byCategory: Object.freeze(byCategory),
    gatesBlockedByPending: gateBlocks(entries, 'pending'),
    gatesBlockedByDeferred: gateBlocks(entries, 'deferred'),
    launchGateClosed: false as const,
  });
}

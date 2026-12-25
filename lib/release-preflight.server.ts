import { ACADEMY_IDENTITY, findPublicEnvSecretViolations, validateRuntimeEnvironment } from './env';
import { evaluateOpsHealth } from './ops-health.server';
import { evaluateReleaseReadinessGate, RELEASE_READINESS_POLICY } from './release-readiness-gate';
import { seoIndexingApproved } from './seo';
import { evaluateStagingReadiness } from './staging-readiness.server';
import { resolveCommercialMode } from './commercial/plans';
import {
  evaluateRagEvaluationGate,
  type RagEvaluationGateThresholds,
} from './rag-evaluation-gate';
import {
  evaluateSearchEvaluationGate,
  type SearchEvaluationGateThresholds,
} from './search/search-evaluation-gate';
import {
  validateOwnerEvalThresholdConfig,
  type EvalThresholdIssue,
} from './eval-thresholds.server';
import { OWNER_DECISION_CATALOGUE } from './owner-decisions.server';
import { validateGate0Register } from './gate0-register.server';

/**
 * Fail-closed release/staging preflight composition (dry-run only).
 *
 * Composes the existing staging-readiness, ops-health, release-gate, env
 * validation and SEO-indexing checks into one deterministic decision.
 * It never deploys, never authorises deployment and never auto-approves:
 * `deploymentPerformed`, `deploymentAuthorized` and `commercialReady` are
 * typed false, and owner-blocked items (Gate 0, undeployed rules, Level A 0,
 * owner deployment decision) block regardless of env flags. Live payments,
 * external AI and indexing must all be OFF for a release preflight to have
 * zero fails; requesting any live mode without its owner-approval flag is
 * an additional fail, and presenting the flag does not unblock anything.
 *
 * Output is counts, check ids, reason codes and env names/presence only —
 * never env values, hostnames, uids or secret-shaped names.
 *
 * Evaluation composition: callers may optionally supply synthetic RAG /
 * search evaluation reports plus owner thresholds; they are run through
 * the existing evaluation gates and surfaced as counts and failure codes
 * only (report contents/ids and threshold values are never echoed).
 * Absent report => that gate is `not-run`; report without owner
 * thresholds => `not-set`; neither can claim an evaluation pass. Even
 * when both synthetic gates pass, `qualifiedBenchmark`,
 * `launchGateClosed` and `launchReady` stay false, Gate 0 stays open
 * and Level A stays 0 — a synthetic pass closes no launch gate and
 * authorises no deployment. No default thresholds are invented here.
 *
 * Owner threshold config: callers may instead supply a raw owner
 * eval-threshold config (`ownerThresholdConfig`); it is run through
 * `validateOwnerEvalThresholdConfig` first and, when supplied, takes
 * precedence over any raw Partial thresholds, so the strict boundary
 * cannot be bypassed. A usable (complete, owner-approved) config feeds
 * its search/rag thresholds into the existing gates. An unusable
 * config — including one missing owner approval — fails both eval
 * gates closed (`owner-threshold-config-unusable`), surfaced as issue
 * paths/codes and counts only; config ids and threshold values are
 * never echoed. When no config is supplied the raw Partial threshold
 * path behaves exactly as before. No owner values are chosen here:
 * until the owner supplies an approved config the gates stay closed.
 *
 * Owner decisions: callers may optionally supply owner-decision
 * register state or its summary (`options.ownerDecisions`, as produced
 * by `createOwnerDecisionRegister` / `summarizeOwnerDecisions`). When
 * absent the output is byte-identical to before — no check and no
 * summary field are added. When supplied it is validated strictly
 * against the owed-decision catalogue and surfaced as counts and a
 * reason code only (decision ids, option ids, owner references and
 * dates are never echoed): any pending/deferred owed decision is a
 * `blocked-owner` check, malformed or inconsistent input fails
 * closed, and even an all-decided register only passes that one
 * check — `launchGateClosed` stays false, Gate 0 stays open, Level A
 * stays 0 and deployment stays unauthorised. Supplied state is
 * caller-asserted; this module records no owner decision.
 *
 * Gate 0 register: callers may optionally supply a Gate 0
 * source-register record (`options.gate0Register`); it is run through
 * `validateGate0Register` and surfaced as counts and a status only
 * (source ids, evidence references, hashes and validator reason
 * strings are never echoed). When absent the output is byte-identical
 * to before — no check and no summary field are added. A malformed or
 * invalid record fails that check closed; a valid record with any
 * source not claiming `Cleared` blocks as Gate 0 open; and even a
 * valid all-cleared-claimed record remains `blocked-owner`, because
 * the validator proves shape/consistency only — `gate0Closed` and
 * `launchReady` stay false, Gate 0 stays open, Level A stays 0 and
 * deployment stays unauthorised. Supplied state is caller-asserted;
 * this module clears no source.
 */
export type PreflightCheckStatus = 'pass' | 'fail' | 'blocked-owner';

export interface PreflightCheck {
  id: string;
  status: PreflightCheckStatus;
  reasonCode: string;
}

export type PreflightEvaluationGateStatus = 'not-run' | 'not-set' | 'pass' | 'fail';

export interface PreflightEvaluationInput {
  rag?: {
    report?: unknown;
    thresholds?: Partial<RagEvaluationGateThresholds> | null;
  };
  search?: {
    report?: unknown;
    thresholds?: Partial<SearchEvaluationGateThresholds> | null;
  };
  /**
   * Raw owner eval-threshold config, validated by
   * `validateOwnerEvalThresholdConfig` before use. When supplied
   * (anything other than `undefined`, including `null`) it takes
   * precedence over the raw Partial `thresholds` above.
   */
  ownerThresholdConfig?: unknown;
}

export interface PreflightOwnerThresholdConfigSummary {
  supplied: boolean;
  usable: boolean;
  status: 'not-supplied' | 'usable' | 'unusable';
  thresholdsSource: 'owner-supplied' | 'not-set';
  counts: { issues: number; missing: number; unknownKeys: number; invalid: number };
  /** Issue paths and reason codes only — never config values or ids. */
  issues: EvalThresholdIssue[];
}

export interface PreflightEvaluationGateSummary {
  status: PreflightEvaluationGateStatus;
  reportSupplied: boolean;
  thresholdsSource: 'owner-supplied' | 'not-set';
  counts: { checks: number; pass: number; fail: number };
  failureCodes: string[];
  synthetic: true;
  qualifiedBenchmark: false;
  launchGateClosed: false;
  gate0: 'open';
  levelACount: 0;
}

export interface PreflightOptions {
  /**
   * Owner-decision register state or summary, validated strictly
   * before use. Anything other than `undefined` counts as supplied,
   * including `null` (which fails closed as malformed).
   */
  ownerDecisions?: unknown;
  /**
   * Gate 0 source-register record, validated by
   * `validateGate0Register` before use. Anything other than
   * `undefined` counts as supplied, including `null` (which fails
   * closed as malformed).
   */
  gate0Register?: unknown;
}

export type PreflightOwnerDecisionsStatus =
  | 'pending'
  | 'deferred'
  | 'pending-and-deferred'
  | 'decided'
  | 'malformed';

export interface PreflightOwnerDecisionsSummary {
  supplied: true;
  status: PreflightOwnerDecisionsStatus;
  /** Counts only — decision/option ids and owner refs never echoed. */
  counts: { total: number; pending: number; decided: number; deferred: number; owed: number };
  launchGateClosed: false;
  gate0: 'open';
  levelACount: 0;
}

export type PreflightGate0RegisterStatus =
  | 'malformed'
  | 'gate0-open'
  | 'all-cleared-claimed-validator-only';

export interface PreflightGate0RegisterSummary {
  supplied: true;
  /** Validator shape/consistency only; never authenticity or clearance. */
  valid: boolean;
  status: PreflightGate0RegisterStatus;
  /** Counts only — source ids, evidence refs and reasons never echoed. */
  counts: {
    total: number;
    clearedClaimed: number;
    notCleared: number;
    withCompleteEvidence: number;
    withCounselSignOff: number;
    reasons: number;
  };
  gate0Closed: false;
  launchReady: false;
  launchGateClosed: false;
  gate0: 'open';
  levelACount: 0;
}

type OwnerDecisionCounts = { total: number; pending: number; decided: number; deferred: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

// Same shapes the owner-decision register itself enforces; duplicated
// here because that module deliberately exports no validators.
const OWNER_REFERENCE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
const OWNER_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match = OWNER_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Validate a supplied register state against the owed-decision catalogue. */
function parseOwnerDecisionRegister(input: Record<string, unknown>): OwnerDecisionCounts | null {
  if (!hasOnlyKeys(input, ['entries', 'launchGateClosed'])) return null;
  if (input.launchGateClosed !== false) return null;
  if (!Array.isArray(input.entries)) return null;
  if (input.entries.length !== OWNER_DECISION_CATALOGUE.length) return null;
  const counts: OwnerDecisionCounts = {
    total: OWNER_DECISION_CATALOGUE.length, pending: 0, decided: 0, deferred: 0,
  };
  const seen = new Set<string>();
  for (const entry of input.entries) {
    if (!isRecord(entry)) return null;
    if (!hasOnlyKeys(entry, [
      'decisionId', 'category', 'status', 'blockingRefs', 'record', 'supersededCount',
    ])) return null;
    const def = OWNER_DECISION_CATALOGUE.find((d) => d.id === entry.decisionId);
    if (!def || seen.has(def.id)) return null;
    seen.add(def.id);
    if (entry.category !== def.category) return null;
    if (!Array.isArray(entry.blockingRefs)) return null;
    if (entry.blockingRefs.length !== def.blockingRefs.length) return null;
    if (entry.blockingRefs.some((ref, i) => ref !== def.blockingRefs[i])) return null;
    if (!isCount(entry.supersededCount)) return null;
    if (entry.status === 'pending') {
      if (entry.record !== null) return null;
      counts.pending += 1;
    } else if (entry.status === 'decided' || entry.status === 'deferred') {
      const record = entry.record;
      if (!isRecord(record)) return null;
      if (!hasOnlyKeys(record, ['optionId', 'ownerReferenceId', 'decidedOn'])) return null;
      const chosen = def.options.find((o) => o.id === record.optionId);
      if (!chosen || chosen.disposition !== entry.status) return null;
      if (typeof record.ownerReferenceId !== 'string' ||
          !OWNER_REFERENCE_RE.test(record.ownerReferenceId)) return null;
      if (!isRealCalendarDate(record.decidedOn)) return null;
      counts[entry.status] += 1;
    } else {
      return null;
    }
  }
  return seen.size === OWNER_DECISION_CATALOGUE.length ? counts : null;
}

/** Validate a supplied register summary; internal sums must reconcile. */
function parseOwnerDecisionSummary(input: Record<string, unknown>): OwnerDecisionCounts | null {
  if (!hasOnlyKeys(input, [
    'total', 'byStatus', 'byCategory', 'gatesBlockedByPending', 'gatesBlockedByDeferred',
    'launchGateClosed',
  ])) return null;
  if (input.launchGateClosed !== false) return null;
  if (input.total !== OWNER_DECISION_CATALOGUE.length) return null;
  if (!isRecord(input.byStatus)) return null;
  if (!hasOnlyKeys(input.byStatus, ['pending', 'decided', 'deferred'])) return null;
  const { pending, decided, deferred } = input.byStatus;
  if (!isCount(pending) || !isCount(decided) || !isCount(deferred)) return null;
  if (pending + decided + deferred !== input.total) return null;

  if (input.byCategory !== undefined) {
    if (!isRecord(input.byCategory)) return null;
    const expectedTotals = new Map<string, number>();
    for (const def of OWNER_DECISION_CATALOGUE) {
      expectedTotals.set(def.category, (expectedTotals.get(def.category) ?? 0) + 1);
    }
    if (Object.keys(input.byCategory).length !== expectedTotals.size) return null;
    const sums = { pending: 0, decided: 0, deferred: 0 };
    for (const [category, bucket] of Object.entries(input.byCategory)) {
      if (!isRecord(bucket)) return null;
      if (!hasOnlyKeys(bucket, ['total', 'pending', 'decided', 'deferred'])) return null;
      if (bucket.total !== expectedTotals.get(category)) return null;
      if (!isCount(bucket.pending) || !isCount(bucket.decided) || !isCount(bucket.deferred)) {
        return null;
      }
      if (bucket.pending + bucket.decided + bucket.deferred !== bucket.total) return null;
      sums.pending += bucket.pending;
      sums.decided += bucket.decided;
      sums.deferred += bucket.deferred;
    }
    if (sums.pending !== pending || sums.decided !== decided || sums.deferred !== deferred) {
      return null;
    }
  }

  const gateBlocksValid = (value: unknown, owed: number): boolean => {
    if (value === undefined) return true;
    if (!Array.isArray(value)) return false;
    if (owed === 0 && value.length !== 0) return false;
    return value.every((block) =>
      isRecord(block) &&
      hasOnlyKeys(block, ['gate', 'decisionIds']) &&
      typeof block.gate === 'string' &&
      /^launch-gate-\d+$/.test(block.gate) &&
      Array.isArray(block.decisionIds) &&
      block.decisionIds.length > 0 &&
      block.decisionIds.every(
        (id) => typeof id === 'string' &&
          OWNER_DECISION_CATALOGUE.some((d) => d.id === id),
      ));
  };
  if (!gateBlocksValid(input.gatesBlockedByPending, pending)) return null;
  if (!gateBlocksValid(input.gatesBlockedByDeferred, deferred)) return null;

  return { total: input.total, pending, decided, deferred };
}

/**
 * Strictly parse supplied owner-decision state/summary to counts.
 * Returns null for anything malformed or inconsistent; never throws
 * (hostile getters included) and never echoes input values.
 */
function parseOwnerDecisions(input: unknown): OwnerDecisionCounts | null {
  try {
    if (!isRecord(input)) return null;
    const registerShape = 'entries' in input;
    const summaryShape = 'byStatus' in input || 'total' in input;
    if (registerShape === summaryShape) return null; // neither, or ambiguous both
    return registerShape
      ? parseOwnerDecisionRegister(input)
      : parseOwnerDecisionSummary(input);
  } catch {
    return null;
  }
}

function summarizeOwnerDecisionInput(input: unknown): PreflightOwnerDecisionsSummary {
  const parsed = parseOwnerDecisions(input);
  const counts = parsed
    ? { ...parsed, owed: parsed.pending + parsed.deferred }
    : { total: 0, pending: 0, decided: 0, deferred: 0, owed: 0 };
  const status: PreflightOwnerDecisionsStatus = !parsed
    ? 'malformed'
    : counts.pending > 0 && counts.deferred > 0
      ? 'pending-and-deferred'
      : counts.pending > 0
        ? 'pending'
        : counts.deferred > 0
          ? 'deferred'
          : 'decided';
  return Object.freeze({
    supplied: true as const,
    status,
    counts: Object.freeze(counts),
    launchGateClosed: false as const,
    gate0: 'open' as const,
    levelACount: 0 as const,
  });
}

/**
 * Validate supplied Gate 0 register state to counts and a status.
 * Never throws (hostile getters included) and never echoes input
 * values or validator reason strings. No verdict closes Gate 0:
 * even a valid all-cleared-claimed record is validator-only, because
 * shape/consistency is not authenticity, clearance or launch.
 */
function summarizeGate0RegisterInput(input: unknown): PreflightGate0RegisterSummary {
  let valid = false;
  let counts = {
    total: 0, clearedClaimed: 0, notCleared: 0,
    withCompleteEvidence: 0, withCounselSignOff: 0, reasons: 1,
  };
  try {
    const verdict = validateGate0Register(input);
    valid = verdict.valid;
    counts = {
      total: verdict.summary.total,
      clearedClaimed: verdict.summary.clearedClaimed,
      notCleared: verdict.summary.total - verdict.summary.clearedClaimed,
      withCompleteEvidence: verdict.summary.withCompleteEvidence,
      withCounselSignOff: verdict.summary.withCounselSignOff,
      reasons: verdict.reasons.length,
    };
  } catch {
    valid = false;
  }
  const status: PreflightGate0RegisterStatus = !valid
    ? 'malformed'
    : counts.total > 0 && counts.clearedClaimed === counts.total
      ? 'all-cleared-claimed-validator-only'
      : 'gate0-open';
  return Object.freeze({
    supplied: true as const,
    valid,
    status,
    counts: Object.freeze(counts),
    gate0Closed: false as const,
    launchReady: false as const,
    launchGateClosed: false as const,
    gate0: 'open' as const,
    levelACount: 0 as const,
  });
}

interface GateRun {
  passed: boolean;
  checks: { status: 'pass' | 'fail' }[];
  failureCodes: string[];
  thresholdsSource: 'owner-supplied' | 'not-set';
}

function summarizeEvaluationGate(
  input: { report?: unknown; thresholds?: unknown } | undefined,
  run: (report: unknown, thresholds: never) => GateRun,
): PreflightEvaluationGateSummary {
  const base = {
    synthetic: true as const,
    qualifiedBenchmark: false as const,
    launchGateClosed: false as const,
    gate0: 'open' as const,
    levelACount: 0 as const,
  };
  if (!input || input.report === undefined || input.report === null) {
    return {
      ...base,
      status: 'not-run',
      reportSupplied: false,
      thresholdsSource:
        input?.thresholds && typeof input.thresholds === 'object' &&
        Object.keys(input.thresholds).length > 0
          ? 'owner-supplied' : 'not-set',
      counts: { checks: 0, pass: 0, fail: 0 },
      failureCodes: [],
    };
  }
  const gate = run(input.report, input.thresholds as never);
  const onlyThresholdsMissing =
    gate.thresholdsSource === 'not-set' &&
    gate.failureCodes.length === 1 &&
    gate.failureCodes[0] === 'thresholds-not-set';
  return {
    ...base,
    status: gate.passed ? 'pass' : onlyThresholdsMissing ? 'not-set' : 'fail',
    reportSupplied: true,
    thresholdsSource: gate.thresholdsSource,
    counts: {
      checks: gate.checks.length,
      pass: gate.checks.filter((c) => c.status === 'pass').length,
      fail: gate.checks.filter((c) => c.status === 'fail').length,
    },
    failureCodes: [...gate.failureCodes],
  };
}

/** Both eval gates fail closed when a supplied owner threshold config
 *  is unusable (incomplete, invalid or missing owner approval). */
function configBlockedGateSummary(
  reportSupplied: boolean,
): PreflightEvaluationGateSummary {
  return {
    status: 'fail',
    reportSupplied,
    thresholdsSource: 'not-set',
    counts: { checks: 1, pass: 0, fail: 1 },
    failureCodes: ['owner-threshold-config-unusable'],
    synthetic: true,
    qualifiedBenchmark: false,
    launchGateClosed: false,
    gate0: 'open',
    levelACount: 0,
  };
}

const KILL_SWITCH_ENVS = [
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
] as const;

const OWNER_APPROVAL_ENVS = ['CLPA_OWNER_LIVE_APPROVAL', 'CLPA_SEO_INDEXING_APPROVED'] as const;

function strictBool(env: Record<string, string | undefined>, name: string): boolean | null {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return null; // absent is not "present"
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null;
}

export function evaluateReleasePreflight(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  evaluationInput?: PreflightEvaluationInput,
  options?: PreflightOptions,
) {
  // Owner-decision and Gate 0 register inputs are opt-in: absent (no
  // options, or the input `undefined`) adds no check and no summary
  // field, leaving existing output byte-identical. Anything else
  // supplied — including malformed options or unknown option keys —
  // is validated and fails closed.
  let ownerDecisions: PreflightOwnerDecisionsSummary | null = null;
  let gate0Register: PreflightGate0RegisterSummary | null = null;
  if (options !== undefined) {
    let wellFormed = false;
    let ownerSupplied = false;
    let ownerInput: unknown;
    let gate0Supplied = false;
    let gate0Input: unknown;
    try {
      wellFormed = isRecord(options) &&
        hasOnlyKeys(options, ['ownerDecisions', 'gate0Register']);
      if (isRecord(options)) {
        // A throwing getter counts as supplied-but-malformed input.
        try {
          ownerInput = options.ownerDecisions;
          ownerSupplied = ownerInput !== undefined;
        } catch {
          ownerSupplied = true;
          ownerInput = undefined;
        }
        try {
          gate0Input = options.gate0Register;
          gate0Supplied = gate0Input !== undefined;
        } catch {
          gate0Supplied = true;
          gate0Input = undefined;
        }
      }
    } catch {
      wellFormed = false;
    }
    if (wellFormed) {
      if (ownerSupplied) ownerDecisions = summarizeOwnerDecisionInput(ownerInput);
      if (gate0Supplied) gate0Register = summarizeGate0RegisterInput(gate0Input);
    } else {
      // Malformed options / unknown keys fail closed: each supplied
      // input fails its own check with its value discarded; with
      // neither supplied this keeps the existing
      // owner-decisions-malformed behaviour exactly.
      if (ownerSupplied || !gate0Supplied) {
        ownerDecisions = summarizeOwnerDecisionInput(undefined);
      }
      if (gate0Supplied) gate0Register = summarizeGate0RegisterInput(undefined);
    }
  }
  const staging = evaluateStagingReadiness(env, now);
  const ops = evaluateOpsHealth(env, now);
  const releaseGate = evaluateReleaseReadinessGate();
  const commercial = resolveCommercialMode(env);
  const publicSecretViolations = findPublicEnvSecretViolations(env).length;
  const envReport = validateRuntimeEnvironment(
    {
      projectId: ACADEMY_IDENTITY.expectedFirebaseProjectId,
      firestoreDatabaseId: ACADEMY_IDENTITY.expectedFirestoreDatabaseId,
    },
    env,
  );
  const indexingRequested = seoIndexingApproved(env);

  const ownerLiveApproval = strictBool(env, 'CLPA_OWNER_LIVE_APPROVAL') === true;
  const paymentsRequested =
    commercial.mode === 'live' || env.CLPA_PAYMENTS_ENABLED?.trim().toLowerCase() === 'true';
  const externalAiRequested = env.CLPA_EXTERNAL_AI_ENABLED?.trim().toLowerCase() === 'true';

  const killSwitchPresence = KILL_SWITCH_ENVS.map((name) => ({
    name,
    present: strictBool(env, name) !== null,
  }));
  const killSwitchesPresent = killSwitchPresence.filter((k) => k.present).length;
  const ownerApprovalPresence = OWNER_APPROVAL_ENVS.map((name) => ({
    name,
    present: strictBool(env, name) !== null,
    approved: strictBool(env, name) === true,
  }));

  const stagingFails = staging.checklist.filter((c) => c.status === 'fail').length;
  const releaseBlockingGates = releaseGate.gates.filter((g) => g.blocking).length;

  const checks: PreflightCheck[] = [];
  const add = (id: string, status: PreflightCheckStatus, reasonCode: string) =>
    checks.push({ id, status, reasonCode });

  add('staging-config', staging.configReady ? 'pass' : 'fail',
    staging.configReady ? 'staging-config-ready' : 'staging-config-failed');
  add('ops-serving-ready', ops.servingReady ? 'pass' : 'fail',
    ops.servingReady ? 'ops-serving-ready' : 'ops-not-serving-ready');
  add('env-validation', envReport.errors.length === 0 ? 'pass' : 'fail',
    envReport.errors.length === 0 ? 'env-valid' : 'env-validation-failed');
  add('public-env-secrets', publicSecretViolations === 0 ? 'pass' : 'fail',
    publicSecretViolations === 0 ? 'no-public-secret-violations' : 'public-secret-violation');

  if (paymentsRequested && !ownerLiveApproval) {
    add('payments-off', 'fail', 'payments-live-without-owner-approval');
  } else if (staging.flags.payments.effective) {
    add('payments-off', 'fail', 'payments-effective');
  } else {
    add('payments-off', 'pass', 'payments-off');
  }

  if (externalAiRequested && !ownerLiveApproval) {
    add('external-ai-off', 'fail', 'external-ai-without-owner-approval');
  } else if (staging.flags.externalAi.effective) {
    add('external-ai-off', 'fail', 'external-ai-effective');
  } else {
    add('external-ai-off', 'pass', 'external-ai-off');
  }

  add('indexing-off', indexingRequested ? 'fail' : 'pass',
    indexingRequested ? 'indexing-requested-while-gate0-open' : 'indexing-off');
  add('kill-switches-present', killSwitchesPresent === KILL_SWITCH_ENVS.length ? 'pass' : 'fail',
    killSwitchesPresent === KILL_SWITCH_ENVS.length ? 'kill-switches-present' : 'kill-switch-missing-or-invalid');
  add('release-gate-policy',
    RELEASE_READINESS_POLICY.readyForProductionDeploy === false &&
      RELEASE_READINESS_POLICY.paymentProcessingEnabled === false &&
      RELEASE_READINESS_POLICY.paidAiEnabled === false
      ? 'pass' : 'fail',
    'release-policy-locks-held');
  add('release-blocking-gates', releaseBlockingGates === 0 ? 'pass' : 'blocked-owner',
    releaseBlockingGates === 0 ? 'no-blocking-release-gates' : 'release-gates-blocking');
  add('firestore-rules', 'blocked-owner', 'firestore-rules-undeployed');
  add('gate0-source-legality', 'blocked-owner', 'gate0-open');
  add('level-a-verified', 'blocked-owner', 'level-a-zero');
  // No env flag can approve deployment; absence (or presence) of live-mode
  // approval flags never substitutes for the owner's deployment decision.
  add('owner-deployment-decision', 'blocked-owner', 'owner-deployment-approval-required');

  // Supplied owner-decision state only; absent input adds no check.
  // Owed decisions block on the owner, malformed input fails closed,
  // and all-decided passes this check alone — no gate closes here.
  if (ownerDecisions) {
    if (ownerDecisions.status === 'malformed') {
      add('owner-decisions', 'fail', 'owner-decisions-malformed');
    } else if (ownerDecisions.status === 'decided') {
      add('owner-decisions', 'pass', 'owner-decisions-decided');
    } else {
      add('owner-decisions', 'blocked-owner', `owner-decisions-${ownerDecisions.status}`);
    }
  }

  // Supplied Gate 0 register record only; absent input adds no check.
  // Malformed/invalid input fails closed, and a valid record only
  // ever blocks: not-cleared sources block as Gate 0 open, and an
  // all-cleared-claimed record is validator-only — this check never
  // passes and Gate 0 never closes here.
  if (gate0Register) {
    if (gate0Register.status === 'malformed') {
      add('gate0-register', 'fail', 'gate0-register-malformed');
    } else {
      add('gate0-register', 'blocked-owner', `gate0-register-${gate0Register.status}`);
    }
  }

  // A supplied owner threshold config is validated first and takes
  // precedence over raw Partial thresholds; absent config leaves the
  // existing raw-threshold path untouched.
  const configSupplied = evaluationInput?.ownerThresholdConfig !== undefined;
  const configResult = configSupplied
    ? validateOwnerEvalThresholdConfig(evaluationInput?.ownerThresholdConfig)
    : null;
  const ownerThresholdConfig: PreflightOwnerThresholdConfigSummary = configResult
    ? {
        supplied: true,
        usable: configResult.usable,
        status: configResult.usable ? 'usable' : 'unusable',
        thresholdsSource: configResult.thresholdsSource,
        counts: { ...configResult.counts },
        issues: configResult.issues.map((i) => ({ path: i.path, code: i.code })),
      }
    : {
        supplied: false,
        usable: false,
        status: 'not-supplied',
        thresholdsSource: 'not-set',
        counts: { issues: 0, missing: 0, unknownKeys: 0, invalid: 0 },
        issues: [],
      };
  const configUnusable = configResult !== null && !configResult.usable;
  const reportSupplied = (input: { report?: unknown } | undefined) =>
    input?.report !== undefined && input?.report !== null;

  const ragEvaluation = configUnusable
    ? configBlockedGateSummary(reportSupplied(evaluationInput?.rag))
    : summarizeEvaluationGate(
        configResult?.usable
          ? { report: evaluationInput?.rag?.report, thresholds: configResult.config.rag }
          : evaluationInput?.rag,
        (report, thresholds) => evaluateRagEvaluationGate(report, thresholds),
      );
  const searchEvaluation = configUnusable
    ? configBlockedGateSummary(reportSupplied(evaluationInput?.search))
    : summarizeEvaluationGate(
        configResult?.usable
          ? { report: evaluationInput?.search?.report, thresholds: configResult.config.search }
          : evaluationInput?.search,
        (report, thresholds) => evaluateSearchEvaluationGate(report, thresholds),
      );
  const addEvaluationCheck = (
    id: string, label: string, summary: PreflightEvaluationGateSummary,
  ) => {
    if (configUnusable) {
      add(id, 'fail', `${label}-evaluation-threshold-config-unusable`);
    } else if (summary.status === 'pass') add(id, 'pass', `${label}-evaluation-synthetic-pass`);
    else if (summary.status === 'not-run') add(id, 'blocked-owner', `${label}-evaluation-not-run`);
    else if (summary.status === 'not-set') {
      add(id, 'blocked-owner', `${label}-evaluation-thresholds-not-set`);
    } else add(id, 'fail', `${label}-evaluation-gate-failed`);
  };
  addEvaluationCheck('rag-evaluation-gate', 'rag', ragEvaluation);
  addEvaluationCheck('search-evaluation-gate', 'search', searchEvaluation);
  const evaluationStatus: PreflightEvaluationGateStatus =
    ragEvaluation.status === 'pass' && searchEvaluation.status === 'pass' ? 'pass'
    : ragEvaluation.status === 'fail' || searchEvaluation.status === 'fail' ? 'fail'
    : ragEvaluation.status === 'not-run' || searchEvaluation.status === 'not-run' ? 'not-run'
    : 'not-set';

  const counts = {
    total: checks.length,
    pass: checks.filter((c) => c.status === 'pass').length,
    fail: checks.filter((c) => c.status === 'fail').length,
    blockedOwner: checks.filter((c) => c.status === 'blocked-owner').length,
    stagingFails,
    opsReasons: ops.reasons.length,
    envErrors: envReport.errors.length,
    publicSecretViolations,
    releaseBlockingGates,
    killSwitchesPresent,
    killSwitchesTotal: KILL_SWITCH_ENVS.length,
    ownerApprovalsPresent: ownerApprovalPresence.filter((o) => o.present).length,
    ownerApprovalsGranted: ownerApprovalPresence.filter((o) => o.approved).length,
  };

  return {
    dryRun: true as const,
    decision: 'blocked' as const,
    deploymentPerformed: false as const,
    deploymentAuthorized: false as const,
    commercialReady: false as const,
    checkedAt: now.toISOString(),
    environment: staging.environment,
    gates: {
      payments: staging.flags.payments.effective ? ('requested-blocked' as const) : ('off' as const),
      externalAi: staging.flags.externalAi.effective ? ('requested-blocked' as const) : ('off' as const),
      indexing: indexingRequested ? ('requested-blocked' as const) : ('off' as const),
      firestoreRules: ops.gates.firestoreRules,
      gate0SourceLegality: ops.gates.gate0SourceLegality,
      levelAVerifiedJudgments: ops.gates.levelAVerifiedJudgments,
      ragEvaluation: ragEvaluation.status,
      searchEvaluation: searchEvaluation.status,
    },
    evaluation: {
      status: evaluationStatus,
      syntheticEvaluationPass: evaluationStatus === 'pass',
      qualifiedBenchmark: false as const,
      launchGateClosed: false as const,
      launchReady: false as const,
      ownerThresholdConfig,
      rag: ragEvaluation,
      search: searchEvaluation,
    },
    // Present only when owner-decision input was supplied.
    ...(ownerDecisions
      ? { ownerDecisions }
      : ({} as { ownerDecisions?: PreflightOwnerDecisionsSummary })),
    // Present only when Gate 0 register input was supplied.
    ...(gate0Register
      ? { gate0Register }
      : ({} as { gate0Register?: PreflightGate0RegisterSummary })),
    counts,
    killSwitchPresence,
    ownerApprovalPresence,
    checks,
    reasonCodes: checks.filter((c) => c.status !== 'pass').map((c) => c.reasonCode),
  };
}

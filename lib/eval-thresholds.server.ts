import type { RagEvaluationGateThresholds } from './rag-evaluation-gate';
import type { SearchEvaluationGateThresholds } from './search/search-evaluation-gate';

/**
 * Owner eval-threshold configuration interface — validation only,
 * fail-closed. Wired into release preflight
 * (lib/release-preflight.server.ts), which validates a supplied raw
 * config through this module before any threshold reaches a gate.
 *
 * The search gate (lib/search/search-evaluation-gate.ts) and the RAG
 * gate (lib/rag-evaluation-gate.ts) already accept owner-supplied
 * threshold objects and ship NO defaults. This module is the strict
 * boundary an owner-supplied threshold config must cross before any
 * caller may hand it to those gates or to release preflight: it
 * validates an injected plain object against the exact threshold
 * shapes those gates define (core fields required, optional fields
 * validated when present), and requires an explicit owner-approval
 * reference (opaque id + approval date). A config without owner
 * approval is not usable.
 *
 * It chooses NO threshold values: a missing core threshold is listed
 * and fails closed, never defaulted, because pass marks are an owner /
 * qualified-benchmark decision that has not been made. A validated
 * config closes nothing: `qualifiedBenchmark` and `launchGateClosed`
 * are always false, Gate 0 stays open, Level A stays 0, provider and
 * indexing stay OFF, and the gates themselves remain closed until
 * the owner supplies real, approved values.
 *
 * Strictness: plain objects only (no class instances, accessors or
 * symbol keys), unknown keys rejected at every level, rates finite in
 * 0..1, counts safe integers >= 0, search `k` a safe integer >= 1,
 * identifiers non-empty opaque ids, config id distinct from the
 * approval reference id. Failure output is issue paths, reason codes
 * and counts only — supplied values and unknown key names are never
 * echoed, so secret-like input cannot leak through a failure report.
 *
 * Deterministic and pure: no env reading, no clock, no randomness,
 * no I/O, input not mutated. The validated config is a deep-frozen
 * copy containing only the fields the owner actually supplied.
 */

export interface OwnerApprovalReference {
  /** Non-empty opaque identifier for the owner's approval record. */
  referenceId: string;
  /** Approval date, YYYY-MM-DD, a real calendar date. */
  approvedOn: string;
}

export interface ValidatedOwnerEvalThresholdConfig {
  configId: string;
  ownerApproval: Readonly<OwnerApprovalReference>;
  search: Readonly<SearchEvaluationGateThresholds>;
  rag: Readonly<RagEvaluationGateThresholds>;
}

export type EvalThresholdIssueCode =
  | 'config-not-object'
  | 'missing'
  | 'invalid-value'
  | 'unknown-key'
  | 'duplicate-identifier';

export interface EvalThresholdIssue {
  /** Known field path (e.g. `search.minMrr`); unknown keys report only
   *  their containing section path, never the key name itself. */
  path: string;
  code: EvalThresholdIssueCode;
}

interface EvalThresholdLabels {
  thresholdsSource: 'owner-supplied' | 'not-set';
  qualifiedBenchmark: false;
  launchGateClosed: false;
  gate0: 'open';
  levelACount: 0;
  provider: 'off';
  indexing: 'off';
}

export type OwnerEvalThresholdConfigResult =
  | (EvalThresholdLabels & {
      ok: true;
      usable: true;
      config: Readonly<ValidatedOwnerEvalThresholdConfig>;
      issues: [];
      counts: { issues: 0; missing: 0; unknownKeys: 0; invalid: 0 };
    })
  | (EvalThresholdLabels & {
      ok: false;
      usable: false;
      config: null;
      issues: EvalThresholdIssue[];
      counts: { issues: number; missing: number; unknownKeys: number; invalid: number };
    });

type ThresholdKind = 'rate' | 'count' | 'positive-count';

interface ThresholdSpec {
  key: string;
  kind: ThresholdKind;
  core: boolean;
}

// Exact shapes of SearchEvaluationGateThresholds /
// RagEvaluationGateThresholds, in gate-declaration order.
const SEARCH_SPECS: ThresholdSpec[] = [
  { key: 'minQueries', kind: 'count', core: true },
  { key: 'minJudgedQueries', kind: 'count', core: true },
  { key: 'k', kind: 'positive-count', core: true },
  { key: 'minPrecisionAtK', kind: 'rate', core: true },
  { key: 'minRecallAtK', kind: 'rate', core: true },
  { key: 'minNdcgAtK', kind: 'rate', core: true },
  { key: 'minMrr', kind: 'rate', core: true },
  { key: 'maxZeroResultRate', kind: 'rate', core: true },
  { key: 'maxLeakCount', kind: 'count', core: true },
  { key: 'minQueriesPerLanguage', kind: 'count', core: false },
  { key: 'minJudgedQueriesPerLanguage', kind: 'count', core: false },
  { key: 'minLanguagePrecisionAtK', kind: 'rate', core: false },
  { key: 'minLanguageRecallAtK', kind: 'rate', core: false },
  { key: 'minLanguageNdcgAtK', kind: 'rate', core: false },
  { key: 'minLanguageMrr', kind: 'rate', core: false },
  { key: 'maxLanguageZeroResultRate', kind: 'rate', core: false },
];

const RAG_SPECS: ThresholdSpec[] = [
  { key: 'minCases', kind: 'count', core: true },
  { key: 'minCitationPrecision', kind: 'rate', core: true },
  { key: 'minCitationRecall', kind: 'rate', core: true },
  { key: 'minAbstentionCorrectRate', kind: 'rate', core: true },
  { key: 'maxFabricatedCitations', kind: 'count', core: true },
  { key: 'maxPresentedQuarantineLeaks', kind: 'count', core: true },
  { key: 'minCitationF1', kind: 'rate', core: false },
  { key: 'maxMissedAbstentions', kind: 'count', core: false },
  { key: 'maxOverAbstentions', kind: 'count', core: false },
  { key: 'minRetrievalPrecisionAt3', kind: 'rate', core: false },
  { key: 'minRetrievalRecallAt3', kind: 'rate', core: false },
  { key: 'minCasesPerLanguage', kind: 'count', core: false },
  { key: 'minLanguageCitationPrecision', kind: 'rate', core: false },
  { key: 'minLanguageAbstentionCorrectRate', kind: 'rate', core: false },
];

const TOP_KEYS = ['configId', 'ownerApproval', 'search', 'rag'] as const;
const APPROVAL_KEYS = ['referenceId', 'approvedOn'] as const;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const MAX_ID_LENGTH = 128;

const LABELS = {
  qualifiedBenchmark: false,
  launchGateClosed: false,
  gate0: 'open',
  levelACount: 0,
  provider: 'off',
  indexing: 'off',
} as const;

/**
 * Snapshot a plain data object in a single descriptor pass: object
 * literal / null-prototype, enumerable data properties only, no
 * accessors, no symbol keys, no non-enumerable smuggled fields.
 * Values are taken from the descriptors themselves, never re-read
 * through the object, so a proxy whose descriptors flip between
 * reads cannot validate one config and supply another. Anything
 * else is rejected rather than read.
 */
function snapshotPlainRecord(v: unknown): Record<string, unknown> | null {
  try {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const proto: unknown = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return null;
    if (Object.getOwnPropertySymbols(v).length > 0) return null;
    const descriptors = Object.getOwnPropertyDescriptors(v);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(descriptors)) {
      const d = descriptors[key];
      if (!d.enumerable || !('value' in d)) return null;
      out[key] = d.value;
    }
    // Verification pass: a proxy whose descriptors flip between reads
    // (presenting one section while keys are enumerated and another
    // when values are taken) is rejected, not snapshotted.
    const again = Object.getOwnPropertyDescriptors(v);
    const keys = Object.keys(descriptors);
    if (Object.keys(again).length !== keys.length) return null;
    for (const key of keys) {
      const d = again[key];
      if (!d || !d.enumerable || !('value' in d) ||
          !Object.is(d.value, out[key])) return null;
    }
    return out;
  } catch {
    return null;
  }
}

function validThreshold(kind: ThresholdKind, v: unknown): v is number {
  if (kind === 'rate') {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  }
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) return false;
  return kind === 'positive-count' ? v >= 1 : v >= 0;
}

function validIdentifier(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 1 &&
    v.length <= MAX_ID_LENGTH && ID_PATTERN.test(v);
}

function validDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const year = Number(m[1]); const month = Number(m[2]); const day = Number(m[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

export function validateOwnerEvalThresholdConfig(
  input: unknown,
): OwnerEvalThresholdConfigResult {
  const issues: EvalThresholdIssue[] = [];
  const add = (path: string, code: EvalThresholdIssueCode) => {
    issues.push({ path, code });
  };
  const fail = (): OwnerEvalThresholdConfigResult => ({
    ...LABELS,
    // Thresholds count as owner-supplied only once the whole config,
    // approval included, validates; anything else is not-set.
    thresholdsSource: 'not-set',
    ok: false,
    usable: false,
    config: null,
    issues,
    counts: {
      issues: issues.length,
      missing: issues.filter((i) => i.code === 'missing').length,
      unknownKeys: issues.filter((i) => i.code === 'unknown-key').length,
      invalid: issues.filter((i) => i.code === 'invalid-value').length,
    },
  });

  const inputRecord = snapshotPlainRecord(input);
  if (!inputRecord) {
    add('config', 'config-not-object');
    return fail();
  }

  for (const key of Object.keys(inputRecord)) {
    if (!(TOP_KEYS as readonly string[]).includes(key)) add('config', 'unknown-key');
  }

  // --- Identifiers and owner approval (required; no approval, no use). ---
  const configId = inputRecord.configId;
  if (configId === undefined) add('configId', 'missing');
  else if (!validIdentifier(configId)) add('configId', 'invalid-value');

  let referenceId: unknown;
  let approvedOn: unknown;
  const approvalRaw = inputRecord.ownerApproval;
  const approval = approvalRaw === undefined ? undefined : snapshotPlainRecord(approvalRaw);
  if (approvalRaw === undefined) {
    add('ownerApproval.referenceId', 'missing');
    add('ownerApproval.approvedOn', 'missing');
  } else if (!approval) {
    add('ownerApproval', 'invalid-value');
    add('ownerApproval.referenceId', 'missing');
    add('ownerApproval.approvedOn', 'missing');
  } else {
    for (const key of Object.keys(approval)) {
      if (!(APPROVAL_KEYS as readonly string[]).includes(key)) {
        add('ownerApproval', 'unknown-key');
      }
    }
    referenceId = approval.referenceId;
    approvedOn = approval.approvedOn;
    if (referenceId === undefined) add('ownerApproval.referenceId', 'missing');
    else if (!validIdentifier(referenceId)) {
      add('ownerApproval.referenceId', 'invalid-value');
    }
    if (approvedOn === undefined) add('ownerApproval.approvedOn', 'missing');
    else if (!validDate(approvedOn)) add('ownerApproval.approvedOn', 'invalid-value');
  }
  if (validIdentifier(configId) && validIdentifier(referenceId) &&
      configId === referenceId) {
    add('configId', 'duplicate-identifier');
  }

  // --- Threshold sections: core required, optional validated, no defaults. ---
  const validateSection = (
    section: 'search' | 'rag', specs: ThresholdSpec[],
  ): Record<string, number> => {
    const out: Record<string, number> = {};
    const raw = inputRecord[section];
    let record: Record<string, unknown> | null = null;
    if (raw === undefined) {
      // Fall through: every core field is listed missing below.
    } else if (!(record = snapshotPlainRecord(raw))) {
      add(section, 'invalid-value');
    } else {
      const known = new Set(specs.map((s) => s.key));
      for (const key of Object.keys(record)) {
        if (!known.has(key)) add(section, 'unknown-key');
      }
    }
    for (const spec of specs) {
      const value = record?.[spec.key];
      if (value === undefined) {
        if (spec.core) add(`${section}.${spec.key}`, 'missing');
        continue;
      }
      if (!validThreshold(spec.kind, value)) {
        add(`${section}.${spec.key}`, 'invalid-value');
        continue;
      }
      out[spec.key] = value === 0 ? 0 : value; // normalise -0
    }
    return out;
  };

  const search = validateSection('search', SEARCH_SPECS);
  const rag = validateSection('rag', RAG_SPECS);

  if (issues.length > 0) return fail();

  const config: ValidatedOwnerEvalThresholdConfig = {
    configId: configId as string,
    ownerApproval: Object.freeze({
      referenceId: referenceId as string,
      approvedOn: approvedOn as string,
    }),
    search: Object.freeze(search) as Readonly<SearchEvaluationGateThresholds>,
    rag: Object.freeze(rag) as Readonly<RagEvaluationGateThresholds>,
  };
  return {
    ...LABELS,
    thresholdsSource: 'owner-supplied',
    ok: true,
    usable: true,
    config: Object.freeze(config),
    issues: [],
    counts: { issues: 0, missing: 0, unknownKeys: 0, invalid: 0 },
  };
}

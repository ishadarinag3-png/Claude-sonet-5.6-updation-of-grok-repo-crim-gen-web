/**
 * CI / emulator proof evidence-record validator (interface only).
 *
 * This module validates the *shape and internal consistency* of an
 * injected evidence record describing a `clpav4 quality gates` run. It
 * does NOT create proof, does NOT contact GitHub or any emulator, and
 * must never be read as claiming that a green run happened: a real
 * green run at the exact head (with Java + Firestore/Auth emulator
 * steps) is still owed, Firestore rules remain undeployed, Gate 0
 * remains open and Level A remains 0. `proofAccepted: true` means only
 * "this record, if authentic, satisfies every fail-closed check below";
 * authenticity of the record itself is the caller's responsibility.
 *
 * Pure and deterministic: no I/O, no environment, no network, no clock
 * of its own (`now` and `maxAgeMs` are required injected parameters —
 * there is deliberately no invented default freshness window). Output
 * is counts and reason codes only; run ids, URLs, SHAs and any other
 * record values are never echoed, so secrets cannot leak through it.
 */

export const CI_EVIDENCE_WORKFLOW_NAME = 'clpav4 quality gates';

/** The workflow's single job (.github/workflows/clpav4-quality.yml). */
export const CI_EVIDENCE_REQUIRED_JOBS = ['baseline'] as const;

/** Exact step names that must all be present and successful. */
export const CI_EVIDENCE_REQUIRED_STEPS = [
  'Phase 01 full tracked-source archive restore',
  'Phase 01 Firestore synthetic backup and restore',
  'Delegated-admin Firestore rules behavioural tests (emulator, demo project)',
  'Phase 01 synthetic Authentication recovery',
  'Type checking',
  'Lint',
  'Firestore rules lint',
  'Unit tests',
  'Server security boundary checks',
  'Production compilation (no deploy)',
] as const;

/**
 * Exact seed/restore markers the workflow greps for; emulator exit 0
 * alone is not proof, so every marker must be present in the record.
 */
export const CI_EVIDENCE_REQUIRED_MARKERS = [
  'Synthetic Firestore seed: 2 documents',
  'Synthetic Firestore restore: 2 documents',
  'Synthetic Auth seed: stable UID',
  'Synthetic Auth restore: stable UID',
] as const;

export interface CiEvidenceExpectations {
  /** Exact head the evidence must be for (40-hex commit SHA). */
  expectedHeadSha: string;
  /** Injected clock: ISO-8601 timestamp or epoch milliseconds. */
  now: string | number;
  /** Required freshness window in ms. No default is invented. */
  maxAgeMs: number;
}

export interface CiEvidenceCounts {
  jobsTotal: number;
  jobsPassed: number;
  stepsTotal: number;
  stepsPassed: number;
  rulesPass: number;
  rulesFail: number;
  rulesSkipped: number;
  markersPresent: number;
  markersRequired: number;
}

export interface CiEvidenceVerdict {
  proofAccepted: boolean;
  reasons: string[];
  counts: CiEvidenceCounts;
}

const SHA_RE = /^[0-9a-fA-F]{40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const SAFE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CONCLUSIONS = new Set([
  'success', 'failure', 'skipped', 'cancelled', 'timed_out', 'action_required', 'neutral', 'stale',
]);

const TOP_KEYS = new Set([
  'commitSha', 'workflowName', 'runId', 'runUrl',
  'startedAt', 'completedAt', 'jobs', 'rulesSuite', 'markers',
]);
const JOB_KEYS = new Set(['name', 'conclusion', 'steps']);
const STEP_KEYS = new Set(['name', 'conclusion']);
const RULES_KEYS = new Set(['pass', 'fail', 'skipped']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function flagUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  prefix: string,
  reasons: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      // Echo the field name only (never its value), and only when the
      // name itself is plainly safe; anything else stays generic.
      reasons.push(SAFE_KEY_RE.test(key) ? `unknown-field:${prefix}${key}` : 'unknown-field');
    }
  }
}

export function validateCiEvidence(
  record: unknown,
  expectations: CiEvidenceExpectations,
): CiEvidenceVerdict {
  const reasons: string[] = [];
  const counts: CiEvidenceCounts = {
    jobsTotal: 0,
    jobsPassed: 0,
    stepsTotal: 0,
    stepsPassed: 0,
    rulesPass: 0,
    rulesFail: 0,
    rulesSkipped: 0,
    markersPresent: 0,
    markersRequired: CI_EVIDENCE_REQUIRED_MARKERS.length,
  };
  const verdict = (): CiEvidenceVerdict => ({
    proofAccepted: reasons.length === 0,
    reasons,
    counts,
  });

  // Injected expectations first: malformed expectations fail closed.
  const expectedSha = isPlainObject(expectations) ? expectations.expectedHeadSha : undefined;
  const expectedShaOk = typeof expectedSha === 'string' && SHA_RE.test(expectedSha);
  if (!expectedShaOk) reasons.push('expected-head-sha-malformed');
  const nowMs = isPlainObject(expectations) ? parseTimestamp(expectations.now) : null;
  if (nowMs === null) reasons.push('now-malformed');
  const maxAgeMs = isPlainObject(expectations) ? expectations.maxAgeMs : undefined;
  const maxAgeOk = typeof maxAgeMs === 'number' && Number.isFinite(maxAgeMs) && maxAgeMs > 0;
  if (!maxAgeOk) reasons.push('max-age-ms-invalid');

  if (!isPlainObject(record)) {
    reasons.push('record-not-object');
    return verdict();
  }
  flagUnknownKeys(record, TOP_KEYS, '', reasons);

  // Commit identity: exact head or nothing.
  const commitSha = record.commitSha;
  if (typeof commitSha !== 'string' || !SHA_RE.test(commitSha)) {
    reasons.push('commit-sha-malformed');
  } else if (expectedShaOk && commitSha.toLowerCase() !== (expectedSha as string).toLowerCase()) {
    reasons.push('commit-mismatch');
  }

  if (record.workflowName !== CI_EVIDENCE_WORKFLOW_NAME) {
    reasons.push('workflow-name-mismatch');
  }

  // Run identity is opaque: presence/shape only, never echoed.
  const runId = record.runId;
  const runIdOk =
    (typeof runId === 'string' && runId.trim().length > 0) ||
    (typeof runId === 'number' && Number.isSafeInteger(runId) && runId > 0);
  if (!runIdOk) reasons.push('run-id-missing');

  let runUrlOk = false;
  if (typeof record.runUrl === 'string') {
    try {
      const url = new URL(record.runUrl);
      runUrlOk = url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      runUrlOk = false;
    }
  }
  if (!runUrlOk) reasons.push('run-url-malformed');

  // Timestamps and freshness against the injected clock/window.
  const startedMs = parseTimestamp(record.startedAt);
  const completedMs = parseTimestamp(record.completedAt);
  if (startedMs === null) reasons.push('started-at-malformed');
  if (completedMs === null) reasons.push('completed-at-malformed');
  if (startedMs !== null && completedMs !== null && completedMs < startedMs) {
    reasons.push('timestamps-inverted');
  }
  if (completedMs !== null && nowMs !== null) {
    if (completedMs > nowMs) reasons.push('completed-at-in-future');
    else if (maxAgeOk && nowMs - completedMs > (maxAgeMs as number)) {
      reasons.push('evidence-stale');
    }
  }

  // Jobs and steps: required ones present and successful; any failed,
  // skipped or cancelled job/step anywhere fails closed.
  const seenJobs = new Set<string>();
  const successfulSteps = new Set<string>();
  if (!Array.isArray(record.jobs)) {
    reasons.push('jobs-malformed');
  } else {
    for (const job of record.jobs) {
      if (!isPlainObject(job) || typeof job.name !== 'string' || job.name.length === 0) {
        reasons.push('job-malformed');
        continue;
      }
      flagUnknownKeys(job, JOB_KEYS, 'jobs.', reasons);
      counts.jobsTotal += 1;
      if (seenJobs.has(job.name)) reasons.push(`job-duplicate:${job.name}`);
      seenJobs.add(job.name);
      if (typeof job.conclusion !== 'string' || !CONCLUSIONS.has(job.conclusion)) {
        reasons.push(`job-conclusion-unknown:${job.name}`);
      } else if (job.conclusion === 'success') {
        counts.jobsPassed += 1;
      } else {
        reasons.push(`job-not-success:${job.name}:${job.conclusion}`);
      }
      if (!Array.isArray(job.steps)) {
        reasons.push(`job-steps-malformed:${job.name}`);
        continue;
      }
      for (const step of job.steps) {
        if (!isPlainObject(step) || typeof step.name !== 'string' || step.name.length === 0) {
          reasons.push('step-malformed');
          continue;
        }
        flagUnknownKeys(step, STEP_KEYS, 'steps.', reasons);
        counts.stepsTotal += 1;
        if (typeof step.conclusion !== 'string' || !CONCLUSIONS.has(step.conclusion)) {
          reasons.push(`step-conclusion-unknown:${step.name}`);
        } else if (step.conclusion === 'success') {
          counts.stepsPassed += 1;
          successfulSteps.add(step.name);
        } else {
          reasons.push(`step-not-success:${step.name}:${step.conclusion}`);
        }
      }
    }
  }
  for (const required of CI_EVIDENCE_REQUIRED_JOBS) {
    if (!seenJobs.has(required)) reasons.push(`required-job-missing:${required}`);
  }
  for (const required of CI_EVIDENCE_REQUIRED_STEPS) {
    if (!successfulSteps.has(required)) reasons.push(`required-step-missing:${required}`);
  }

  // Emulator rules suite: pass>0, fail=0, skipped=0, exactly as the
  // workflow step enforces; a skipped/empty suite is never proof.
  if (!isPlainObject(record.rulesSuite)) {
    reasons.push('rules-suite-missing');
  } else {
    flagUnknownKeys(record.rulesSuite, RULES_KEYS, 'rulesSuite.', reasons);
    const { pass, fail, skipped } = record.rulesSuite;
    const validCount = (v: unknown): v is number =>
      typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
    if (!validCount(pass) || !validCount(fail) || !validCount(skipped)) {
      reasons.push('rules-suite-count-malformed');
    } else {
      counts.rulesPass = pass;
      counts.rulesFail = fail;
      counts.rulesSkipped = skipped;
      if (pass === 0) reasons.push('rules-suite-empty');
      if (fail > 0) reasons.push('rules-suite-failures-present');
      if (skipped > 0) reasons.push('rules-suite-skipped-present');
    }
  }

  // Seed/restore markers: every exact marker must be present.
  if (!Array.isArray(record.markers) || record.markers.some((m) => typeof m !== 'string')) {
    reasons.push('markers-malformed');
  } else {
    const present = new Set(record.markers as string[]);
    for (const marker of CI_EVIDENCE_REQUIRED_MARKERS) {
      if (present.has(marker)) counts.markersPresent += 1;
      else reasons.push(`marker-missing:${marker}`);
    }
  }

  return verdict();
}

import { ACADEMY_IDENTITY, findPublicEnvSecretViolations, validateRuntimeEnvironment } from './env';
import { evaluateOpsHealth } from './ops-health.server';
import { evaluateReleaseReadinessGate, RELEASE_READINESS_POLICY } from './release-readiness-gate';
import { seoIndexingApproved } from './seo';
import { evaluateStagingReadiness } from './staging-readiness.server';
import { resolveCommercialMode } from './commercial/plans';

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
 */
export type PreflightCheckStatus = 'pass' | 'fail' | 'blocked-owner';

export interface PreflightCheck {
  id: string;
  status: PreflightCheckStatus;
  reasonCode: string;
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
) {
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
    },
    counts,
    killSwitchPresence,
    ownerApprovalPresence,
    checks,
    reasonCodes: checks.filter((c) => c.status !== 'pass').map((c) => c.reasonCode),
  };
}

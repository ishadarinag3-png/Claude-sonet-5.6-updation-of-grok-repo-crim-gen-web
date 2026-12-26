import { ACADEMY_IDENTITY, findPublicEnvSecretViolations } from './env';
import { resolveCommercialMode } from './commercial/plans';
import { classifyOwnerUidPin } from './owner-identity.server';
import { validateCiEvidence, type CiEvidenceExpectations } from './ci-evidence.server';
import { planIndexSnapshotRestoreDryRun } from './search/index-snapshot-restore.server';

/**
 * Staging readiness: config validation, feature flags and kill switches.
 * No deployment is performed or authorised here — `deploymentAuthorized`
 * is typed false and the owner decision stays a blocked checklist item.
 * Staging must never run live payments or external AI; kill switches
 * override every enable flag. Reports contain check ids and coarse
 * evidence only, never env values or secrets.
 */
export type DeploymentEnv = 'development' | 'staging' | 'production' | 'unknown';
export type CheckStatus = 'pass' | 'fail' | 'warn' | 'blocked-owner';

export interface StagingCheck { id: string; status: CheckStatus; evidence: string }

/**
 * Optional CI/emulator evidence input (interface only). When supplied,
 * the record is checked by validateCiEvidence against the injected
 * expectations (`expectedHeadSha`, `now`, `maxAgeMs` — no default
 * freshness window is invented here). A valid-shaped record passing
 * that validation does NOT establish that a real green CI/emulator
 * run happened, does NOT deploy Firestore rules and does NOT close
 * Gate 0; authenticity of the record is the caller's responsibility
 * and the owner deployment decision remains separately blocked.
 * When absent, staging readiness behaviour is unchanged.
 */
export interface StagingCiEvidenceInput {
  record: unknown;
  expectations: CiEvidenceExpectations;
}

export interface StagingReadinessOptions {
  ciEvidence?: StagingCiEvidenceInput;
  /**
   * Optional snapshot-restore dry-run planner input (unknown, exactly
   * as planIndexSnapshotRestoreDryRun accepts). Absent (undefined)
   * leaves staging readiness unchanged; any supplied value — including
   * malformed input — is run through the planner fail-closed and adds
   * one counts/status-only checklist entry. An authorised dry-run plan
   * is NOT a restore: the entry stays 'blocked-owner' (never 'pass'),
   * restorePerformed/indexing stay false/OFF, Gate 0 stays open, and
   * staging/deployment/commercial readiness are never granted by it.
   * A refused plan fails that check (and therefore configReady).
   */
  snapshotRestorePlan?: unknown;
}

export interface FeatureFlag {
  requested: boolean;
  killed: boolean;
  effective: boolean;
  killSwitchEnv: string;
}

const BOOL_ENVS = [
  'CLPA_EXTERNAL_AI_ENABLED', 'CLPA_PAYMENTS_ENABLED', 'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_HTTPS_PRODUCTION', 'CLPA_TRUST_PROXY_HEADERS', 'CLPA_OWNER_REQUIRE_CLAIM',
  'CLPA_KILL_EXTERNAL_AI', 'CLPA_KILL_PAYMENTS', 'CLPA_KILL_UPLOADS', 'CLPA_KILL_SEARCH',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Malformed env declarations read as empty; callers fail closed on that. */
function envRecord(env: unknown): Record<string, unknown> {
  return isRecord(env) ? env : {};
}

function strictBool(env: Record<string, unknown>, name: string): boolean | null {
  const value = env[name];
  if (value !== undefined && typeof value !== 'string') return null;
  const raw = value?.trim().toLowerCase();
  if (raw === undefined || raw === '') return false;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null; // invalid — fail closed, never echo the value
}

const KILL_SWITCH_ENVS = [
  'CLPA_KILL_EXTERNAL_AI', 'CLPA_KILL_PAYMENTS', 'CLPA_KILL_UPLOADS', 'CLPA_KILL_SEARCH',
] as const;

/** Present means explicitly set to a strict boolean; absent/empty/invalid is not armed. */
function killSwitchPresent(env: Record<string, unknown>, name: string): boolean {
  const value = env[name];
  if (typeof value !== 'string') return false;
  const raw = value.trim().toLowerCase();
  return raw === 'true' || raw === 'false';
}

const SAFETY_ENV_KEYS = [
  'NODE_ENV',
  'CLPA_COMMERCIAL_MODE',
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
] as const;

/**
 * Call-path flag resolution (grant decision): an omitted key may
 * inherit only a RESTRICTIVE process declaration — NODE_ENV=production,
 * commercial mode off/preview, an enable/approval value other than
 * strict 'true', or an armed/invalid kill switch. Enabling values are
 * never inherited into a partial env object, so env:{} (or approval
 * alone) can never become effective by ambient process state; with no
 * env argument the default is process.env itself, whose set keys are
 * the explicit declaration. Kill switches still inherit restrictively,
 * so env:{} can never bypass a production kill switch. An explicit
 * declaration always wins; a malformed (non-record) env kills every
 * flag. Non-string values are preserved for strictBool, which treats
 * them as invalid and therefore killed.
 */
function resolveSafetyEnv(env: unknown): Record<string, unknown> | null {
  if (!isRecord(env)) return null;
  const resolved: Record<string, unknown> = { ...env };
  for (const key of SAFETY_ENV_KEYS) {
    if (key in env) continue;
    const processValue = process.env[key];
    const normalized =
      typeof processValue === 'string' ? processValue.trim().toLowerCase() : undefined;
    const restrictive =
      key === 'NODE_ENV'
        ? processValue === 'production'
        : key === 'CLPA_COMMERCIAL_MODE'
          ? normalized === 'off' || normalized === 'preview'
          : key.startsWith('CLPA_KILL_')
            ? normalized !== undefined && normalized !== '' && normalized !== 'false'
            : processValue !== 'true';
    if (restrictive) resolved[key] = processValue;
  }
  return resolved;
}

/**
 * Reporting-only resolution for the staging checklist: omitted keys
 * inherit the full process declaration (requested-enable included),
 * because in a readiness report that inheritance only makes the
 * outcome stricter — a staging declaration omitting the gates cannot
 * mask a live process request. This never feeds a grant decision;
 * resolveFeatureFlags above stays restrictive-only. The resolved
 * object is passed explicitly to resolveCommercialMode.
 */
function resolveReportingCommercial(env: unknown) {
  const declared = envRecord(env);
  const resolved: Record<string, string | undefined> = {};
  for (const key of SAFETY_ENV_KEYS) {
    if (key in declared) {
      const value = declared[key];
      if (typeof value === 'string') resolved[key] = value;
    } else {
      resolved[key] = process.env[key];
    }
  }
  return resolveCommercialMode(resolved);
}

export function resolveFeatureFlags(env: Record<string, string | undefined> = process.env) {
  const resolved = resolveSafetyEnv(env);
  if (!resolved) {
    const killedFlag = (killEnv: string): FeatureFlag => ({
      requested: false, killed: true, effective: false, killSwitchEnv: killEnv,
    });
    return {
      externalAi: killedFlag('CLPA_KILL_EXTERNAL_AI'),
      payments: killedFlag('CLPA_KILL_PAYMENTS'),
      uploads: killedFlag('CLPA_KILL_UPLOADS'),
      judgmentSearch: killedFlag('CLPA_KILL_SEARCH'),
    };
  }
  const commercialEnv: Record<string, string | undefined> = {};
  for (const key of SAFETY_ENV_KEYS) {
    const value = resolved[key];
    if (typeof value === 'string') commercialEnv[key] = value;
  }
  const commercial = resolveCommercialMode(commercialEnv);
  const flag = (requested: boolean, killEnv: string): FeatureFlag => {
    const killValue = strictBool(resolved, killEnv);
    const killed = killValue === true || killValue === null; // invalid kill value also kills
    return { requested, killed, effective: requested && !killed, killSwitchEnv: killEnv };
  };
  return {
    externalAi: flag(commercial.externalAiEnabled, 'CLPA_KILL_EXTERNAL_AI'),
    payments: flag(commercial.paymentsEnabled, 'CLPA_KILL_PAYMENTS'),
    uploads: flag(true, 'CLPA_KILL_UPLOADS'),
    judgmentSearch: flag(true, 'CLPA_KILL_SEARCH'),
  };
}

export type KillSwitchFlag = 'payments' | 'uploads' | 'judgmentSearch';

/**
 * Call-path kill-switch check: true when the flag's CLPA_KILL_* env is
 * set to strict "true" or to any invalid value (fail-closed, value
 * never echoed). Unset/empty/"false" is not killed — but a false kill
 * switch never enables anything by itself; each call path keeps its
 * own enable gates (payments/external AI remain OFF). Resolved through
 * resolveFeatureFlags so call paths can never drift from the
 * staging-readiness flag resolution.
 */
export function isKillSwitchActive(
  flag: KillSwitchFlag,
  env: Record<string, string | undefined> = process.env
): boolean {
  const flags = resolveFeatureFlags(env);
  // A bogus flag name is a malformed declaration: killed, never a throw
  // and never silently not-killed on a call path.
  if (!Object.hasOwn(flags, flag)) return true;
  return flags[flag as keyof typeof flags].killed;
}

/**
 * Evaluate the optional evidence input for the emulator-proof check.
 * Returns null when no evidence input was supplied (existing
 * blocked-owner behaviour). Any supplied input — including malformed
 * input — is validated fail-closed and never throws. Evidence text
 * carries reason codes only: validator reasons can embed supplied
 * job/step names, so everything after the first ':' is stripped and
 * run ids, URLs, SHAs and other record values are never echoed.
 */
function evaluateCiEvidenceCheck(input: unknown): StagingCheck | null {
  if (input === undefined) return null;
  let reasons: string[];
  try {
    const isObject = typeof input === 'object' && input !== null && !Array.isArray(input);
    const record = isObject ? (input as { record?: unknown }).record : undefined;
    const expectations = isObject
      ? (input as { expectations?: unknown }).expectations
      : undefined;
    const verdict = validateCiEvidence(record, expectations as CiEvidenceExpectations);
    if (verdict.proofAccepted) {
      return {
        id: 'firestore-rules-emulator-proof',
        status: 'pass',
        evidence:
          'Supplied CI/emulator evidence record satisfied interface-only shape/consistency ' +
          'validation; this does not establish that a real green CI/emulator run happened. ' +
          'Firestore rules remain undeployed and Gate 0 remains open pending owner decision.',
      };
    }
    reasons = verdict.reasons;
  } catch {
    reasons = ['ci-evidence-malformed'];
  }
  const codes = [...new Set(reasons.map((r) => r.split(':')[0]))];
  return {
    id: 'firestore-rules-emulator-proof',
    status: 'fail',
    evidence:
      'Supplied CI/emulator evidence record rejected by interface-only validation ' +
      `(reason codes only, values not echoed): ${codes.join(', ')}. ` +
      'Firestore rules remain undeployed; green CI emulator proof + owner decision ' +
      'required before any rules deployment.',
  };
}

/**
 * Evaluate the optional snapshot-restore dry-run planner input.
 * Returns null when no input was supplied (existing behaviour, no
 * checklist entry). Any supplied input is planned fail-closed and
 * never throws; evidence carries counts, status and planner reason
 * codes only — never hashes, corpus identifiers or caller values
 * (the planner itself echoes none). An authorised plan is reported
 * 'blocked-owner', not 'pass' and not 'warn': planning is complete
 * but performing a restore remains an owner decision behind Gate 0,
 * so the check must not read as done or as a minor warning.
 */
function evaluateSnapshotRestoreCheck(input: unknown): StagingCheck | null {
  if (input === undefined) return null;
  const id = 'search-index-snapshot-restore-dry-run';
  let plan: ReturnType<typeof planIndexSnapshotRestoreDryRun>;
  try {
    plan = planIndexSnapshotRestoreDryRun(input);
  } catch {
    return {
      id,
      status: 'fail',
      evidence:
        'Supplied snapshot restore dry-run plan input rejected fail-closed ' +
        '(reason codes only, values not echoed): snapshot-restore-plan-malformed. ' +
        'restorePerformed=false; rollbackPerformed=false; indexingEnabled=false ' +
        '(indexing OFF); gate0=open. This does not mark staging ready.',
    };
  }
  const counts = plan.counts
    ? `counts: currentRecords=${plan.counts.currentRecords}; ` +
      `targetRecords=${plan.counts.targetRecords}; ` +
      `addRecords=${plan.counts.addRecords}; removeRecords=${plan.counts.removeRecords}; ` +
      `keepRecords=${plan.counts.keepRecords}; ` +
      `levelChangeRecords=${plan.counts.levelChangeRecords}; ` +
      `operations=${plan.counts.operations}` +
      (plan.batch ? `; batchCount=${plan.batch.batchCount}` : '') +
      '. '
    : '';
  const tail =
    'restorePerformed=false; rollbackPerformed=false; indexingEnabled=false ' +
    '(indexing OFF); gate0=open. This does not mark staging ready; ' +
    'deploymentAuthorized and commercialReady remain false.';
  if (plan.allowed) {
    return {
      id,
      status: 'blocked-owner',
      evidence:
        `Authorised dry-run snapshot restore plan only (status=${plan.status}); ${counts}` +
        `No restore or rollback was performed. ${tail} ` +
        'Performing any restore remains a blocked owner decision behind Gate 0.',
    };
  }
  const codes = [...new Set(plan.reasons)];
  return {
    id,
    status: 'fail',
    evidence:
      `Supplied snapshot restore dry-run plan refused (status=${plan.status}; ` +
      `reason codes only, values not echoed): ${codes.join(', ')}. ${counts}${tail}`,
  };
}

export function evaluateStagingReadiness(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  options: StagingReadinessOptions = {}
) {
  const declared = envRecord(env);
  const rawDeployment = declared.CLPA_DEPLOYMENT_ENV;
  const rawEnv = typeof rawDeployment === 'string' ? rawDeployment.trim().toLowerCase() : undefined;
  const environment: DeploymentEnv =
    rawEnv === 'development' || rawEnv === 'staging' || rawEnv === 'production' ? rawEnv : 'unknown';
  // NODE_ENV resolves against the actual process when the supplied env
  // omits it, so an env without NODE_ENV cannot mask production; a
  // development declaration inside a production process is a masking
  // declaration and fails closed below.
  const resolvedNodeEnv =
    'NODE_ENV' in declared ? declared.NODE_ENV : process.env.NODE_ENV;
  const masksProduction =
    environment === 'development' && process.env.NODE_ENV === 'production';
  const flags = resolveFeatureFlags(env);
  const checklist: StagingCheck[] = [];
  const add = (id: string, status: CheckStatus, evidence: string) => checklist.push({ id, status, evidence });

  add('deployment-env-known', environment === 'unknown' || masksProduction ? 'fail' : 'pass',
    masksProduction
      ? 'CLPA_DEPLOYMENT_ENV=development cannot mask a production process; failing closed.'
      : environment === 'unknown' ? 'CLPA_DEPLOYMENT_ENV missing or not development/staging/production.' : `Environment classified as ${environment}.`);
  add('node-env-production-for-staging',
    environment !== 'staging' || resolvedNodeEnv === 'production' ? 'pass' : 'fail',
    'Staging must run a production build (NODE_ENV=production).');

  const invalidBools = BOOL_ENVS.filter((n) => strictBool(declared, n) === null);
  add('boolean-flags-strict', invalidBools.length ? 'fail' : 'pass',
    invalidBools.length ? `Non-boolean value in: ${invalidBools.join(', ')} (values not echoed).` : 'All boolean flags are true/false or unset.');

  const appUrl = typeof declared.APP_URL === 'string' ? declared.APP_URL.trim() : '';
  let appUrlOk = false;
  try {
    const u = new URL(appUrl);
    appUrlOk = u.protocol === 'https:' && !['localhost', '127.0.0.1', '::1'].includes(u.hostname)
      && appUrl !== 'MY_APP_URL';
  } catch { appUrlOk = false; }
  add('app-url-https', (environment === 'development' && !masksProduction) || appUrlOk ? 'pass' : 'fail',
    'APP_URL must be a real https URL outside development (value not echoed).');

  const academyId = declared.NEXT_PUBLIC_ACADEMY_ID;
  const academyJurisdiction = declared.NEXT_PUBLIC_ACADEMY_JURISDICTION;
  add('academy-identity',
    (typeof academyId === 'string' ? academyId.trim() || ACADEMY_IDENTITY.id : academyId === undefined ? ACADEMY_IDENTITY.id : null) === ACADEMY_IDENTITY.id &&
    (typeof academyJurisdiction === 'string' ? academyJurisdiction.trim() || ACADEMY_IDENTITY.jurisdiction : academyJurisdiction === undefined ? ACADEMY_IDENTITY.jurisdiction : null) === ACADEMY_IDENTITY.jurisdiction
      ? 'pass' : 'fail',
    'Academy id/jurisdiction must match the canonical CLPA identity.');

  const publicEnv: Record<string, string | undefined> = {};
  let malformedPublicEnv = false;
  for (const [name, value] of Object.entries(declared)) {
    if (!name.startsWith('NEXT_PUBLIC_')) continue;
    if (value === undefined || typeof value === 'string') publicEnv[name] = value;
    else malformedPublicEnv = true;
  }
  const publicSecrets = malformedPublicEnv
    ? ['malformed-public-env']
    : findPublicEnvSecretViolations(publicEnv);
  add('public-env-secrets', publicSecrets.length ? 'fail' : 'pass',
    publicSecrets.length ? 'Secret-shaped NEXT_PUBLIC_* configuration present (names/values withheld here).' : 'No secret-shaped public env configuration.');

  // Checklist is reporting: a requested gate inherited from the
  // process (omitted in the staging declaration) fails the check even
  // though the grant flags above never inherit enablement.
  const reported = resolveReportingCommercial(env);
  add('payments-off-in-staging',
    environment !== 'staging' ||
      (!flags.payments.effective && !(reported.paymentsEnabled && !flags.payments.killed))
      ? 'pass' : 'fail',
    'Live payments must be off (or killed) in staging; sandbox/preview only.');
  add('external-ai-off-in-staging',
    environment !== 'staging' ||
      (!flags.externalAi.effective && !(reported.externalAiEnabled && !flags.externalAi.killed))
      ? 'pass' : 'fail',
    'External AI must be off (or killed) in staging until durable store + owner approval.');
  const unarmedKillSwitches = KILL_SWITCH_ENVS.filter((n) => !killSwitchPresent(declared, n));
  add('kill-switches-armed', unarmedKillSwitches.length ? 'fail' : 'pass',
    unarmedKillSwitches.length
      ? `Kill switches must all be present as strict booleans; missing or invalid: ${unarmedKillSwitches.join(', ')} (values not echoed).`
      : 'CLPA_KILL_EXTERNAL_AI / CLPA_KILL_PAYMENTS / CLPA_KILL_UPLOADS / CLPA_KILL_SEARCH present as strict booleans and override enable flags; invalid kill values kill.');

  // A well-formed pinned owner UID is required outside development;
  // email/claim-only matching and placeholder pins do not count.
  const ownerPin = classifyOwnerUidPin(typeof declared.CLPA_OWNER_UID === 'string' ? declared.CLPA_OWNER_UID : undefined);
  add('owner-identity-configured', (environment === 'development' && !masksProduction) || ownerPin.status === 'configured' ? 'pass' : 'fail',
    `Well-formed pinned owner UID required outside development; pin status: ${ownerPin.status} (value not echoed).`);
  add('https-production-flag', environment === 'development' && !masksProduction || strictBool(declared, 'CLPA_HTTPS_PRODUCTION') === true ? 'pass' : 'warn',
    'HSTS/upgrade-insecure-requests stay off until CLPA_HTTPS_PRODUCTION=true on the real HTTPS host.');
  const observabilityProvider = declared.CLPA_OBSERVABILITY_PROVIDER;
  add('observability-provider-off',
    observabilityProvider !== undefined && typeof observabilityProvider !== 'string'
      ? 'fail'
      : observabilityProvider === undefined ||
          observabilityProvider.trim() === '' ||
          observabilityProvider.trim().toLowerCase() === 'off'
        ? 'pass' : 'warn',
    'External error reporting is not wired; naming a provider does not enable sending.');

  // Optional evidence input only: absent keeps the blocked-owner
  // default; supplied input is validated fail-closed (see above) and
  // even a valid-shaped record neither deploys rules nor closes Gate 0.
  const ciEvidenceCheck = evaluateCiEvidenceCheck(options?.ciEvidence);
  if (ciEvidenceCheck) {
    checklist.push(ciEvidenceCheck);
  } else {
    add('firestore-rules-emulator-proof', 'blocked-owner',
      'Rules undeployed; green CI emulator proof + owner decision required before any rules deployment.');
  }
  // Optional planner input only: absent adds no entry; supplied input
  // is planned fail-closed and even an authorised dry-run plan stays
  // blocked-owner (see evaluateSnapshotRestoreCheck).
  const snapshotRestoreCheck = evaluateSnapshotRestoreCheck(options?.snapshotRestorePlan);
  if (snapshotRestoreCheck) checklist.push(snapshotRestoreCheck);
  add('gate0-source-legality', 'blocked-owner',
    'Gate 0 counsel/licence review open; Level A verified judgments = 0; no commercial content claim.');
  add('owner-deployment-decision', 'blocked-owner',
    'Production/staging deployment, paid infrastructure and live payments remain owner-retained decisions.');

  const nowValid = now instanceof Date && Number.isFinite(now.getTime());
  if (!nowValid) {
    add('checked-at-valid', 'fail',
      'Staging readiness timestamp declaration is malformed; failing closed.');
  }
  const configReady = checklist.every((c) => c.status !== 'fail');
  return {
    environment,
    configReady,
    deploymentAuthorized: false as const,
    commercialReady: false as const,
    checkedAt: nowValid ? now.toISOString() : new Date(0).toISOString(),
    flags,
    checklist,
  };
}

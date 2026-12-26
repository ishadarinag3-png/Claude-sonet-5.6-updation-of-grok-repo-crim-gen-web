import { resolveCommercialMode } from './commercial/plans';
import { findPublicEnvSecretViolations } from './env';

/**
 * Ops health/readiness summary. Contains no secrets, env values, hostnames
 * or account identifiers — only coarse gate posture an operator (or an
 * uptime probe) needs. Serving readiness is fail-closed: a production
 * process that requests live payments or external AI before a durable
 * entitlement/quota adapter is wired reports not-ready instead of serving
 * in an unsafe configuration. Commercial readiness stays false while
 * Gate 0 is open, Firestore rules are undeployed and Level A is 0; those
 * are evidence gates, not env flags, so no configuration can flip them.
 */
export interface OpsHealth {
  ok: boolean;
  servingReady: boolean;
  commercialReady: false;
  checkedAt: string;
  gates: {
    payments: 'off' | 'requested-blocked';
    externalAi: 'off' | 'requested-blocked';
    firestoreRules: 'undeployed';
    gate0SourceLegality: 'open';
    levelAVerifiedJudgments: 0;
  };
  reasons: string[];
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

const BOOLEAN_ENV_KEYS = [
  'CLPA_PAYMENTS_ENABLED',
  'CLPA_EXTERNAL_AI_ENABLED',
  'CLPA_OWNER_LIVE_APPROVAL',
  'CLPA_KILL_EXTERNAL_AI',
  'CLPA_KILL_PAYMENTS',
  'CLPA_KILL_UPLOADS',
  'CLPA_KILL_SEARCH',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function evaluateOpsHealth(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date()
): OpsHealth {
  const reasons: string[] = [];

  // Fail-closed env resolution (reporting only): a supplied env
  // object that omits a safety-critical key inherits the actual
  // process value, so env:{} (or an env without NODE_ENV) can never
  // mask a production process or a requested payments/external-AI
  // gate — here requested-enable inheritance only makes the health
  // outcome stricter (requested-blocked / not-ready) and grants
  // nothing. The resolved object is passed explicitly to
  // resolveCommercialMode, whose own partial-env inheritance is
  // restrictive-only. An explicit declaration in the supplied env
  // always wins. Malformed declarations (non-record
  // env, non-string values, truthy strings such as "yes"/"1", bogus
  // commercial mode) report not-ready instead of healthy or throwing.
  let declared: Record<string, unknown> = {};
  if (isRecord(env)) {
    declared = env;
  } else {
    reasons.push('Environment declaration is malformed; failing closed.');
  }
  const resolved: Record<string, string | undefined> = {};
  for (const key of SAFETY_ENV_KEYS) {
    // Omitted key inherits the process value; an explicitly declared
    // undefined is a deliberate absent declaration and does not.
    // Snapshot each declaration exactly once inside a guard: a
    // throwing/flipping getter or proxy trap is a malformed
    // declaration reporting not-ready (inheriting the stricter
    // process value), never a throw out of the health check.
    let present: boolean;
    let value: unknown;
    try {
      present = key in declared;
      value = present ? declared[key] : undefined;
    } catch {
      reasons.push(`Environment declaration for ${key} is malformed; failing closed.`);
      resolved[key] = process.env[key];
      continue;
    }
    if (!present) {
      resolved[key] = process.env[key];
      continue;
    }
    if (value === undefined) {
      resolved[key] = undefined;
    } else if (typeof value === 'string') {
      resolved[key] = value;
    } else {
      reasons.push(`Environment declaration for ${key} is malformed; failing closed.`);
    }
  }
  // NODE_ENV is allowlisted like every other safety declaration: a
  // bogus value ('Production', ' prod ', '') must not mask a
  // requested payments/external-AI gate behind a healthy report.
  const rawNodeEnv = resolved.NODE_ENV;
  if (
    rawNodeEnv !== undefined &&
    rawNodeEnv !== 'development' &&
    rawNodeEnv !== 'test' &&
    rawNodeEnv !== 'production'
  ) {
    reasons.push('NODE_ENV declaration is malformed; failing closed.');
  }
  for (const key of BOOLEAN_ENV_KEYS) {
    const raw = resolved[key]?.trim().toLowerCase();
    if (raw !== undefined && raw !== '' && raw !== 'true' && raw !== 'false') {
      reasons.push(`Boolean environment flag ${key} is malformed; failing closed.`);
    }
  }
  const rawMode = resolved.CLPA_COMMERCIAL_MODE?.trim().toLowerCase();
  if (
    rawMode !== undefined &&
    rawMode !== '' &&
    rawMode !== 'off' &&
    rawMode !== 'preview' &&
    rawMode !== 'sandbox' &&
    rawMode !== 'live'
  ) {
    reasons.push('Commercial mode declaration is malformed; failing closed.');
  }

  const commercial = resolveCommercialMode(resolved);
  const production = resolved.NODE_ENV === 'production';

  if (production && commercial.paymentsEnabled) {
    reasons.push('Live payments requested but no durable store adapter is wired; failing closed.');
  }
  if (production && commercial.externalAiEnabled) {
    reasons.push('External AI requested but no durable store adapter is wired; failing closed.');
  }
  // Public-env secret scan over string-valued entries only; a
  // non-string NEXT_PUBLIC_* value is itself a malformed declaration.
  const publicEnv: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (name.startsWith('NEXT_PUBLIC_')) publicEnv[name] = value;
  }
  let declaredEntries: Array<[string, unknown]> = [];
  try {
    declaredEntries = Object.entries(declared);
  } catch {
    reasons.push('Environment declaration is malformed; failing closed.');
  }
  for (const [name, value] of declaredEntries) {
    if (!name.startsWith('NEXT_PUBLIC_')) continue;
    if (value === undefined || typeof value === 'string') {
      publicEnv[name] = value;
    } else {
      reasons.push('Public environment declaration is malformed; failing closed.');
    }
  }
  if (findPublicEnvSecretViolations(publicEnv).length > 0) {
    reasons.push('Public environment contains secret-shaped configuration; failing closed.');
  }

  // Snapshot the epoch through the Date prototype exactly once: a
  // Date subclass overriding getTime/toISOString cannot flip the
  // validity check or inject an arbitrary checkedAt string.
  let nowMs = Number.NaN;
  try {
    if (now instanceof Date) nowMs = Date.prototype.getTime.call(now);
  } catch {
    nowMs = Number.NaN;
  }
  const nowValid = Number.isFinite(nowMs);
  if (!nowValid) {
    reasons.push('Health check timestamp declaration is malformed; failing closed.');
  }

  const servingReady = reasons.length === 0;
  return {
    ok: servingReady,
    servingReady,
    commercialReady: false,
    checkedAt: new Date(nowValid ? nowMs : 0).toISOString(),
    gates: {
      payments: commercial.paymentsEnabled ? 'requested-blocked' : 'off',
      externalAi: commercial.externalAiEnabled ? 'requested-blocked' : 'off',
      firestoreRules: 'undeployed',
      gate0SourceLegality: 'open',
      levelAVerifiedJudgments: 0,
    },
    reasons,
  };
}

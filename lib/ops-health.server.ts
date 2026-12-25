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

export function evaluateOpsHealth(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date()
): OpsHealth {
  const commercial = resolveCommercialMode(env);
  const production = env.NODE_ENV === 'production';
  const reasons: string[] = [];

  if (production && commercial.paymentsEnabled) {
    reasons.push('Live payments requested but no durable store adapter is wired; failing closed.');
  }
  if (production && commercial.externalAiEnabled) {
    reasons.push('External AI requested but no durable store adapter is wired; failing closed.');
  }
  if (findPublicEnvSecretViolations(env).length > 0) {
    reasons.push('Public environment contains secret-shaped configuration; failing closed.');
  }

  const servingReady = reasons.length === 0;
  return {
    ok: servingReady,
    servingReady,
    commercialReady: false,
    checkedAt: now.toISOString(),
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

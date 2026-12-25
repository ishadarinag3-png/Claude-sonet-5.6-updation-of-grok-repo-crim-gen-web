/**
 * Owner identity hardening (server-only).
 *
 * Email alone is a single point of failure: a recreated/aliased account or
 * a provider-side email change must not silently inherit sole-owner power.
 * Production therefore requires at least one strong binding configured —
 * a pinned Firebase UID (CLPA_OWNER_UID) or the custom-claim requirement
 * (CLPA_OWNER_REQUIRE_CLAIM=true, claim `clpa_owner === true` set only via
 * Firebase Admin custom claims by the owner). Optional evidence gates:
 * MFA second factor, auth_time freshness, and a revocation checker
 * interface (future Firebase Admin `verifyIdToken(token, true)` adapter;
 * no live Firebase call is made here). Every gate fails closed, and
 * reasons are stable codes that never echo configured values.
 */
export interface OwnerIdentityCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTimeSeconds?: number;
  /** Token `iat`, epoch seconds. */
  issuedAtSeconds?: number;
  /** Raw `clpa_owner` custom claim; only boolean true counts. */
  ownerClaim?: unknown;
  /** firebase.sign_in_second_factor, e.g. 'phone' / 'totp'. */
  secondFactor?: string;
  signInProvider?: string;
}

export interface OwnerIdentityConfig {
  ownerEmail: string;
  ownerUid?: string;
  requireOwnerClaim?: boolean;
  requireMfa?: boolean;
  requireRevocationCheck?: boolean;
  maxAuthAgeSeconds?: number;
}

export interface OwnerIdentityEvidence {
  emailVerified: boolean;
  uidPinned: boolean;
  ownerClaim: boolean;
  mfa: boolean;
  authFresh: boolean;
  revocationChecked: boolean;
}

export interface OwnerIdentityResult {
  isOwner: boolean;
  reasons: string[];
  evidence: OwnerIdentityEvidence;
}

export type RevocationChecker = (
  caller: OwnerIdentityCaller
) => Promise<{ revoked: boolean; checkedAtSeconds?: number }>;

function truthy(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

export function ownerIdentityConfigFromEnv(
  env: Record<string, string | undefined>,
  ownerEmail: string
): OwnerIdentityConfig {
  const uid = env.CLPA_OWNER_UID?.trim();
  const maxAgeRaw = Number(env.CLPA_OWNER_MAX_AUTH_AGE_SECONDS);
  return {
    ownerEmail,
    ownerUid: uid && uid.length <= 128 ? uid : undefined,
    requireOwnerClaim: truthy(env.CLPA_OWNER_REQUIRE_CLAIM),
    requireMfa: truthy(env.CLPA_OWNER_REQUIRE_MFA),
    requireRevocationCheck: truthy(env.CLPA_OWNER_REQUIRE_REVOCATION_CHECK),
    maxAuthAgeSeconds:
      Number.isInteger(maxAgeRaw) && maxAgeRaw > 0 && maxAgeRaw <= 86_400
        ? maxAgeRaw
        : undefined,
  };
}

export function evaluateOwnerIdentity(
  caller: OwnerIdentityCaller,
  config: OwnerIdentityConfig,
  options: { production: boolean; nowSeconds?: number }
): OwnerIdentityResult {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const reasons: string[] = [];
  const evidence: OwnerIdentityEvidence = {
    emailVerified: caller.emailVerified === true,
    uidPinned: Boolean(config.ownerUid) && caller.uid === config.ownerUid,
    ownerClaim: caller.ownerClaim === true,
    mfa: typeof caller.secondFactor === 'string' && caller.secondFactor.length > 0,
    authFresh: false,
    revocationChecked: false,
  };

  if (!evidence.emailVerified) reasons.push('email-not-verified');
  if (caller.email.trim().toLowerCase() !== config.ownerEmail.trim().toLowerCase()) {
    reasons.push('email-mismatch');
  }
  if (config.ownerUid && caller.uid !== config.ownerUid) reasons.push('uid-pin-mismatch');
  if (config.requireOwnerClaim && !evidence.ownerClaim) reasons.push('owner-claim-missing');
  if (config.requireMfa && !evidence.mfa) reasons.push('mfa-missing');
  if (
    options.production &&
    !config.ownerUid &&
    !config.requireOwnerClaim
  ) {
    reasons.push('production-requires-uid-pin-or-owner-claim-config');
  }

  if (typeof caller.authTimeSeconds === 'number' && Number.isFinite(caller.authTimeSeconds)) {
    if (caller.authTimeSeconds > now + 300) {
      reasons.push('auth-time-in-future');
    } else if (
      config.maxAuthAgeSeconds !== undefined &&
      now - caller.authTimeSeconds > config.maxAuthAgeSeconds
    ) {
      reasons.push('auth-stale');
    } else {
      evidence.authFresh = true;
    }
  } else if (config.maxAuthAgeSeconds !== undefined) {
    reasons.push('auth-time-missing');
  }

  // When iat is presented it must be sane: authentication cannot complete
  // after the token was issued (beyond clock skew), and a future iat is a
  // forged/mis-clocked token. Absent iat keeps legacy caller compatibility;
  // the session-revocation gate requires it when revocation is enabled.
  if (caller.issuedAtSeconds !== undefined) {
    if (!Number.isInteger(caller.issuedAtSeconds) || caller.issuedAtSeconds <= 0) {
      reasons.push('iat-invalid');
    } else if (caller.issuedAtSeconds > now + 300) {
      reasons.push('iat-in-future');
    } else if (
      typeof caller.authTimeSeconds === 'number' &&
      Number.isFinite(caller.authTimeSeconds) &&
      caller.authTimeSeconds > caller.issuedAtSeconds + 300
    ) {
      reasons.push('auth-time-after-issue');
    }
  }

  return { isOwner: reasons.length === 0, reasons, evidence };
}

export async function verifyOwnerIdentity(
  caller: OwnerIdentityCaller,
  config: OwnerIdentityConfig,
  options: {
    production: boolean;
    nowSeconds?: number;
    revocationChecker?: RevocationChecker;
  }
): Promise<OwnerIdentityResult> {
  const base = evaluateOwnerIdentity(caller, config, options);
  if (!config.requireRevocationCheck) return base;
  if (!options.revocationChecker) {
    return { ...base, isOwner: false, reasons: [...base.reasons, 'revocation-checker-unavailable'] };
  }
  try {
    const result = await options.revocationChecker(caller);
    if (result.revoked) {
      return { ...base, isOwner: false, reasons: [...base.reasons, 'token-revoked'] };
    }
    return {
      ...base,
      evidence: { ...base.evidence, revocationChecked: true },
    };
  } catch {
    return { ...base, isOwner: false, reasons: [...base.reasons, 'revocation-check-failed'] };
  }
}

/** Registry for a future Admin-SDK revocation adapter; unset = unavailable. */
let registeredRevocationChecker: RevocationChecker | undefined;
export function registerOwnerRevocationChecker(checker: RevocationChecker | undefined): void {
  registeredRevocationChecker = checker;
}
export function getOwnerRevocationChecker(): RevocationChecker | undefined {
  return registeredRevocationChecker;
}

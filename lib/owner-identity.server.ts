/**
 * Owner identity hardening (server-only).
 *
 * Email alone is a single point of failure: a recreated/aliased account or
 * a provider-side email change must not silently inherit sole-owner power.
 * Production therefore requires an explicitly pinned, well-formed Firebase
 * UID (CLPA_OWNER_UID): email-only and claim-only owner matching are both
 * refused there, and an absent/malformed/placeholder pin fails closed with
 * a typed reason. The custom-claim requirement
 * (CLPA_OWNER_REQUIRE_CLAIM=true, claim `clpa_owner === true` set only via
 * Firebase Admin custom claims by the owner) remains an additional gate,
 * never a substitute for the pin. MFA and App Check are explicit
 * owner-decision flags defaulting to required-in-production; until live
 * enrolment/App Check verification is wired and proven they are reported
 * as unproven/not-wired in the assurance summary, never silently
 * satisfied. Optional evidence gates: auth_time freshness and a
 * revocation checker interface (future Firebase Admin
 * `verifyIdToken(token, true)` adapter; no live Firebase call is made
 * here). Every enforced gate fails closed, and reasons/summaries are
 * stable codes that never echo configured values.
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
  /**
   * Tri-state owner-decision flags: true = explicitly required (enforced
   * for MFA via the second-factor claim; App Check fails closed while
   * not wired), false = explicitly waived by owner decision, undefined =
   * undecided (modelled as required-in-production, reported unproven).
   */
  requireMfa?: boolean;
  requireAppCheck?: boolean;
  requireRevocationCheck?: boolean;
  maxAuthAgeSeconds?: number;
}

export type OwnerUidPinStatus = 'configured' | 'absent' | 'malformed' | 'placeholder';

export interface OwnerUidPinClassification {
  status: OwnerUidPinStatus;
  /** Stable typed reason code when not configured; never echoes the value. */
  reason?: 'owner-uid-pin-absent' | 'owner-uid-pin-malformed' | 'owner-uid-pin-placeholder';
}

const PLACEHOLDER_PIN_MARKERS = [
  'example', 'placeholder', 'changeme', 'change-me', 'change_me',
  'replace-me', 'replace_me', 'your-', 'your_', 'todo', 'owner-uid-here',
  'my-owner-uid', 'my_owner_uid', 'insert-', 'set-me', 'set_me',
] as const;

/**
 * Classify a configured owner UID pin without echoing it. Firebase UIDs
 * are 6-128 chars of [A-Za-z0-9_-]; anything else is malformed, and
 * documentation/example values are placeholders even when well-formed.
 */
export function classifyOwnerUidPin(raw: string | undefined): OwnerUidPinClassification {
  const uid = raw?.trim() ?? '';
  if (!uid) return { status: 'absent', reason: 'owner-uid-pin-absent' };
  const lower = uid.toLowerCase();
  if (uid.length > 128) return { status: 'malformed', reason: 'owner-uid-pin-malformed' };
  if (
    uid.startsWith('<') || uid.endsWith('>') ||
    PLACEHOLDER_PIN_MARKERS.some((marker) => lower.includes(marker)) ||
    /^(.)\1+$/.test(uid)
  ) {
    return { status: 'placeholder', reason: 'owner-uid-pin-placeholder' };
  }
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) {
    return { status: 'malformed', reason: 'owner-uid-pin-malformed' };
  }
  return { status: 'configured' };
}

export interface OwnerGateAssurance {
  requirement: 'required' | 'waived-by-owner-decision' | 'not-required';
  source: 'explicit' | 'default-production' | 'default-non-production';
  enforcement: 'second-factor-claim-checked' | 'modelled-unproven' | 'not-wired' | 'not-enforced';
  /** Live proof exists only with caller evidence; config alone never proves. */
  proven: boolean;
  blocking: boolean;
}

export interface OwnerAssuranceSummary {
  production: boolean;
  pin: { status: OwnerUidPinStatus; required: boolean };
  mfa: OwnerGateAssurance;
  appCheck: OwnerGateAssurance;
  counts: { gatesRequired: number; gatesProven: number; gatesUnproven: number };
}

function gateAssurance(
  flag: boolean | undefined,
  production: boolean,
  kind: 'mfa' | 'appCheck',
  callerEvidence: boolean
): OwnerGateAssurance {
  if (flag === false) {
    return { requirement: 'waived-by-owner-decision', source: 'explicit',
      enforcement: 'not-enforced', proven: false, blocking: false };
  }
  if (flag === true) {
    return kind === 'mfa'
      ? { requirement: 'required', source: 'explicit',
          enforcement: 'second-factor-claim-checked', proven: callerEvidence, blocking: true }
      : { requirement: 'required', source: 'explicit',
          enforcement: 'not-wired', proven: false, blocking: true };
  }
  if (production) {
    // Default posture is required-in-production, but with no explicit
    // owner decision and no live proof the gate is modelled-unproven:
    // it neither blocks nor reports itself satisfied.
    return { requirement: 'required', source: 'default-production',
      enforcement: kind === 'appCheck' ? 'not-wired' : 'modelled-unproven',
      proven: false, blocking: false };
  }
  return { requirement: 'not-required', source: 'default-non-production',
    enforcement: 'not-enforced', proven: false, blocking: false };
}

/** Status/counts-only owner assurance summary; never echoes UID or email. */
export function ownerAssuranceSummary(
  config: OwnerIdentityConfig,
  options: { production: boolean; caller?: OwnerIdentityCaller }
): OwnerAssuranceSummary {
  const pin = classifyOwnerUidPin(config.ownerUid);
  const mfa = gateAssurance(config.requireMfa, options.production, 'mfa',
    typeof options.caller?.secondFactor === 'string' && options.caller.secondFactor.length > 0);
  const appCheck = gateAssurance(config.requireAppCheck, options.production, 'appCheck', false);
  const gates = [mfa, appCheck];
  return {
    production: options.production,
    pin: { status: pin.status, required: options.production },
    mfa,
    appCheck,
    counts: {
      gatesRequired: gates.filter((g) => g.requirement === 'required').length,
      gatesProven: gates.filter((g) => g.proven).length,
      gatesUnproven: gates.filter((g) => g.requirement === 'required' && !g.proven).length,
    },
  };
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
  assurance: OwnerAssuranceSummary;
}

export type RevocationChecker = (
  caller: OwnerIdentityCaller
) => Promise<{ revoked: boolean; checkedAtSeconds?: number }>;

function truthy(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

/** Tri-state flag: absent/invalid stays undecided, never a silent waiver. */
function triState(value: string | undefined): boolean | undefined {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export function ownerIdentityConfigFromEnv(
  env: Record<string, string | undefined>,
  ownerEmail: string
): OwnerIdentityConfig {
  const uid = env.CLPA_OWNER_UID?.trim();
  const maxAgeRaw = Number(env.CLPA_OWNER_MAX_AUTH_AGE_SECONDS);
  return {
    ownerEmail,
    // Preserve a malformed/placeholder pin so classification can fail
    // closed with its typed reason instead of looking merely absent.
    ownerUid: uid ? uid : undefined,
    requireOwnerClaim: truthy(env.CLPA_OWNER_REQUIRE_CLAIM),
    requireMfa: triState(env.CLPA_OWNER_REQUIRE_MFA),
    requireAppCheck: triState(env.CLPA_OWNER_REQUIRE_APP_CHECK),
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
  const pin = classifyOwnerUidPin(config.ownerUid);
  const evidence: OwnerIdentityEvidence = {
    emailVerified: caller.emailVerified === true,
    uidPinned: pin.status === 'configured' && caller.uid === config.ownerUid?.trim(),
    ownerClaim: caller.ownerClaim === true,
    mfa: typeof caller.secondFactor === 'string' && caller.secondFactor.length > 0,
    authFresh: false,
    revocationChecked: false,
  };

  if (!evidence.emailVerified) reasons.push('email-not-verified');
  if (caller.email.trim().toLowerCase() !== config.ownerEmail.trim().toLowerCase()) {
    reasons.push('email-mismatch');
  }
  if (options.production && pin.status !== 'configured' && pin.reason) {
    // Production owner access requires the pinned UID itself: email-only
    // and claim-only matching are refused, whatever else is configured.
    reasons.push(pin.reason);
  } else if (config.ownerUid && caller.uid !== config.ownerUid.trim()) {
    reasons.push('uid-pin-mismatch');
  }
  if (config.requireOwnerClaim && !evidence.ownerClaim) reasons.push('owner-claim-missing');
  if (config.requireMfa === true && !evidence.mfa) reasons.push('mfa-missing');
  if (config.requireAppCheck === true) {
    // No App Check verifier is wired; an explicit requirement therefore
    // fails closed instead of being silently treated as satisfied.
    reasons.push('app-check-unproven-not-wired');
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

  return {
    isOwner: reasons.length === 0,
    reasons,
    evidence,
    assurance: ownerAssuranceSummary(config, { production: options.production, caller }),
  };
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

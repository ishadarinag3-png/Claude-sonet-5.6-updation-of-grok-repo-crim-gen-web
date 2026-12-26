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
  if (raw !== undefined && typeof raw !== 'string') {
    return { status: 'malformed', reason: 'owner-uid-pin-malformed' };
  }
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;
const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
/** Firebase sign_in_second_factor values that actually prove MFA. */
const SECOND_FACTORS = new Set(['phone', 'totp']);

function hasSecondFactor(value: unknown): boolean {
  return typeof value === 'string' && SECOND_FACTORS.has(value);
}

/**
 * Resolve the production declaration fail-closed: an explicit boolean
 * wins; omitted inherits the process environment (an omitted flag must
 * not downgrade a production process to email-only owner matching);
 * a bogus declaration ('false', 0, ...) is malformed and treated as
 * production.
 */
function resolveProduction(raw: unknown): { production: boolean; malformed: boolean } {
  if (typeof raw === 'boolean') return { production: raw, malformed: false };
  if (raw === undefined) {
    return { production: process.env.NODE_ENV === 'production', malformed: false };
  }
  return { production: true, malformed: true };
}

/** Flag declaration: undefined/boolean pass; anything else is malformed
 *  and enforced as required, never read as a waiver. */
function resolveFlag(raw: unknown): { required: boolean | undefined; malformed: boolean } {
  if (raw === undefined || typeof raw === 'boolean') return { required: raw, malformed: false };
  return { required: true, malformed: true };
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
  const cfg: Record<string, unknown> = isRecord(config) ? config : {};
  const opts: Record<string, unknown> = isRecord(options) ? options : {};
  const { production } = resolveProduction(opts.production);
  const caller: Record<string, unknown> = isRecord(opts.caller) ? opts.caller : {};
  const secondFactor: unknown = caller.secondFactor;
  const pin = classifyOwnerUidPin(cfg.ownerUid as string | undefined);
  const mfa = gateAssurance(resolveFlag(cfg.requireMfa).required, production, 'mfa',
    hasSecondFactor(secondFactor));
  const appCheck = gateAssurance(resolveFlag(cfg.requireAppCheck).required, production, 'appCheck', false);
  const gates = [mfa, appCheck];
  return {
    production,
    pin: { status: pin.status, required: production },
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
  if (!isRecord(env)) {
    // A malformed environment declaration cannot waive any gate.
    return {
      ownerEmail, ownerUid: undefined, requireOwnerClaim: true,
      requireMfa: true, requireAppCheck: true, requireRevocationCheck: true,
    };
  }
  // Snapshot each declaration once; a present-but-non-string value is a
  // bogus declaration and fails closed (gate required / pin malformed),
  // never a waiver and never a thrown TypeError.
  const rawUid: unknown = env.CLPA_OWNER_UID;
  const rawClaim: unknown = env.CLPA_OWNER_REQUIRE_CLAIM;
  const rawMfa: unknown = env.CLPA_OWNER_REQUIRE_MFA;
  const rawAppCheck: unknown = env.CLPA_OWNER_REQUIRE_APP_CHECK;
  const rawRevocation: unknown = env.CLPA_OWNER_REQUIRE_REVOCATION_CHECK;
  const rawMaxAge: unknown = env.CLPA_OWNER_MAX_AUTH_AGE_SECONDS;
  const uid = typeof rawUid === 'string' ? rawUid.trim() : undefined;
  const maxAgeRaw = typeof rawMaxAge === 'string' && /^\d{1,6}$/.test(rawMaxAge.trim())
    ? Number(rawMaxAge.trim())
    : Number.NaN;
  return {
    ownerEmail,
    // Preserve a malformed/placeholder pin so classification can fail
    // closed with its typed reason instead of looking merely absent.
    ownerUid: rawUid !== undefined && typeof rawUid !== 'string'
      ? '!!malformed-pin!!'
      : uid ? uid : undefined,
    requireOwnerClaim: rawClaim !== undefined && typeof rawClaim !== 'string'
      ? true : truthy(rawClaim as string | undefined),
    requireMfa: rawMfa !== undefined && typeof rawMfa !== 'string'
      ? true : triState(rawMfa as string | undefined),
    requireAppCheck: rawAppCheck !== undefined && typeof rawAppCheck !== 'string'
      ? true : triState(rawAppCheck as string | undefined),
    requireRevocationCheck: rawRevocation !== undefined && typeof rawRevocation !== 'string'
      ? true : truthy(rawRevocation as string | undefined),
    maxAuthAgeSeconds:
      Number.isInteger(maxAgeRaw) && maxAgeRaw > 0 && maxAgeRaw <= 86_400
        ? maxAgeRaw
        : rawMaxAge !== undefined && typeof rawMaxAge !== 'string'
          ? 1 // bogus-typed freshness declaration: no auth is fresh
          : undefined,
  };
}

export function evaluateOwnerIdentity(
  caller: OwnerIdentityCaller,
  config: OwnerIdentityConfig,
  options: { production: boolean; nowSeconds?: number }
): OwnerIdentityResult {
  const reasons: string[] = [];
  // Snapshot every declaration exactly once: flipping getters cannot
  // pass one check with one value and the next with another, and
  // malformed shapes collect reasons instead of throwing.
  let snap: {
    uid: unknown; email: unknown; emailVerified: unknown;
    authTimeSeconds: unknown; issuedAtSeconds: unknown;
    ownerClaim: unknown; secondFactor: unknown;
    ownerEmail: unknown; ownerUid: unknown;
    requireOwnerClaim: unknown; requireMfa: unknown;
    requireAppCheck: unknown; maxAuthAgeSeconds: unknown;
    productionRaw: unknown; nowRaw: unknown;
  };
  try {
    const c: Record<string, unknown> = isRecord(caller) ? caller : {};
    const cfg: Record<string, unknown> = isRecord(config) ? config : {};
    const opts: Record<string, unknown> = isRecord(options) ? options : {};
    snap = {
      uid: c.uid, email: c.email, emailVerified: c.emailVerified,
      authTimeSeconds: c.authTimeSeconds, issuedAtSeconds: c.issuedAtSeconds,
      ownerClaim: c.ownerClaim, secondFactor: c.secondFactor,
      ownerEmail: cfg.ownerEmail, ownerUid: cfg.ownerUid,
      requireOwnerClaim: cfg.requireOwnerClaim, requireMfa: cfg.requireMfa,
      requireAppCheck: cfg.requireAppCheck, maxAuthAgeSeconds: cfg.maxAuthAgeSeconds,
      productionRaw: opts.production, nowRaw: opts.nowSeconds,
    };
    if (!isRecord(caller)) reasons.push('caller-malformed');
    if (!isRecord(config)) reasons.push('owner-config-malformed');
  } catch {
    const assurance = ownerAssuranceSummary(
      { ownerEmail: '' }, { production: true });
    return {
      isOwner: false, reasons: ['owner-identity-malformed'],
      evidence: { emailVerified: false, uidPinned: false, ownerClaim: false,
        mfa: false, authFresh: false, revocationChecked: false },
      assurance,
    };
  }

  const { production, malformed: productionMalformed } = resolveProduction(snap.productionRaw);
  if (productionMalformed) reasons.push('production-declaration-malformed');
  let now = Math.floor(Date.now() / 1000);
  if (snap.nowRaw !== undefined) {
    if (typeof snap.nowRaw === 'number' && Number.isSafeInteger(snap.nowRaw) && snap.nowRaw > 0) {
      now = snap.nowRaw;
    } else {
      // A NaN/string clock must not make every freshness comparison
      // false and revive stale auth.
      reasons.push('now-malformed');
    }
  }

  const pin = classifyOwnerUidPin(snap.ownerUid as string | undefined);
  const pinUid = typeof snap.ownerUid === 'string' ? snap.ownerUid.trim() : '';
  const uidOk = typeof snap.uid === 'string' && UID_RE.test(snap.uid);
  const evidence: OwnerIdentityEvidence = {
    emailVerified: snap.emailVerified === true,
    uidPinned: pin.status === 'configured' && uidOk && snap.uid === pinUid,
    ownerClaim: snap.ownerClaim === true,
    mfa: hasSecondFactor(snap.secondFactor),
    authFresh: false,
    revocationChecked: false,
  };

  if (!evidence.emailVerified) reasons.push('email-not-verified');
  const callerEmail = typeof snap.email === 'string' ? snap.email.trim().toLowerCase() : '';
  const ownerEmail = typeof snap.ownerEmail === 'string' ? snap.ownerEmail.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(callerEmail)) reasons.push('email-malformed');
  if (!EMAIL_RE.test(ownerEmail)) reasons.push('owner-email-malformed');
  if (callerEmail && ownerEmail && callerEmail !== ownerEmail) {
    reasons.push('email-mismatch');
  }
  if (!uidOk) reasons.push('uid-malformed');
  if (production && pin.status !== 'configured' && pin.reason) {
    // Production owner access requires the pinned UID itself: email-only
    // and claim-only matching are refused, whatever else is configured.
    reasons.push(pin.reason);
  } else if (pinUid && snap.uid !== pinUid) {
    reasons.push('uid-pin-mismatch');
  }
  const claimFlag = resolveFlag(snap.requireOwnerClaim);
  const mfaFlag = resolveFlag(snap.requireMfa);
  const appCheckFlag = resolveFlag(snap.requireAppCheck);
  if (claimFlag.malformed || mfaFlag.malformed || appCheckFlag.malformed) {
    reasons.push('owner-config-malformed');
  }
  if (claimFlag.required && !evidence.ownerClaim) reasons.push('owner-claim-missing');
  if (mfaFlag.required === true && !evidence.mfa) reasons.push('mfa-missing');
  if (appCheckFlag.required === true) {
    // No App Check verifier is wired; an explicit requirement therefore
    // fails closed instead of being silently treated as satisfied.
    reasons.push('app-check-unproven-not-wired');
  }

  let maxAuthAge: number | undefined;
  if (snap.maxAuthAgeSeconds !== undefined) {
    if (typeof snap.maxAuthAgeSeconds === 'number' &&
        Number.isSafeInteger(snap.maxAuthAgeSeconds) &&
        snap.maxAuthAgeSeconds > 0 && snap.maxAuthAgeSeconds <= 86_400) {
      maxAuthAge = snap.maxAuthAgeSeconds;
    } else {
      reasons.push('max-auth-age-malformed');
      maxAuthAge = 1;
    }
  }
  const authTime = snap.authTimeSeconds;
  if (authTime !== undefined) {
    if (typeof authTime !== 'number' || !Number.isSafeInteger(authTime) || authTime <= 0) {
      reasons.push('auth-time-malformed');
    } else if (authTime > now + 300) {
      reasons.push('auth-time-in-future');
    } else if (maxAuthAge !== undefined && now - authTime > maxAuthAge) {
      reasons.push('auth-stale');
    } else {
      evidence.authFresh = true;
    }
  } else if (maxAuthAge !== undefined) {
    reasons.push('auth-time-missing');
  }

  // When iat is presented it must be sane: authentication cannot complete
  // after the token was issued (beyond clock skew), and a future iat is a
  // forged/mis-clocked token. Absent iat keeps legacy caller compatibility;
  // the session-revocation gate requires it when revocation is enabled.
  if (snap.issuedAtSeconds !== undefined) {
    if (typeof snap.issuedAtSeconds !== 'number' ||
        !Number.isInteger(snap.issuedAtSeconds) || snap.issuedAtSeconds <= 0) {
      reasons.push('iat-invalid');
    } else if (snap.issuedAtSeconds > now + 300) {
      reasons.push('iat-in-future');
    } else if (
      typeof authTime === 'number' && Number.isFinite(authTime) &&
      authTime > snap.issuedAtSeconds + 300
    ) {
      reasons.push('auth-time-after-issue');
    }
  }

  return {
    isOwner: reasons.length === 0,
    reasons,
    evidence,
    assurance: ownerAssuranceSummary(
      {
        ownerEmail: typeof snap.ownerEmail === 'string' ? snap.ownerEmail : '',
        ownerUid: typeof snap.ownerUid === 'string' ? snap.ownerUid : undefined,
        requireMfa: mfaFlag.required,
        requireAppCheck: appCheckFlag.required,
      },
      { production, caller: { secondFactor: snap.secondFactor } as OwnerIdentityCaller },
    ),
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
  let requireRevocationRaw: unknown;
  let checkerRaw: unknown;
  let nowRaw: unknown;
  try {
    requireRevocationRaw = isRecord(config) ? config.requireRevocationCheck : undefined;
    checkerRaw = isRecord(options) ? options.revocationChecker : undefined;
    nowRaw = isRecord(options) ? options.nowSeconds : undefined;
  } catch {
    return { ...base, isOwner: false, reasons: [...base.reasons, 'owner-identity-malformed'] };
  }
  const revocationFlag = resolveFlag(requireRevocationRaw);
  if (!revocationFlag.required) return base;
  if (typeof checkerRaw !== 'function') {
    return { ...base, isOwner: false, reasons: [...base.reasons, 'revocation-checker-unavailable'] };
  }
  const now = typeof nowRaw === 'number' && Number.isSafeInteger(nowRaw) && nowRaw > 0
    ? nowRaw
    : Math.floor(Date.now() / 1000);
  try {
    const result: unknown = await (checkerRaw as RevocationChecker)(caller);
    if (!isRecord(result)) {
      return { ...base, isOwner: false, reasons: [...base.reasons, 'revocation-check-malformed'] };
    }
    const revoked: unknown = result.revoked;
    const checkedAt: unknown = result.checkedAtSeconds;
    if (revoked === true) {
      return { ...base, isOwner: false, reasons: [...base.reasons, 'token-revoked'] };
    }
    // Only a strict boolean false declares not-revoked: {}, {revoked:0}
    // or {revoked:'false'} are malformed evidence, not a pass. A
    // presented checked-at must be a sane, current timestamp.
    if (revoked !== false ||
        (checkedAt !== undefined &&
          (typeof checkedAt !== 'number' || !Number.isSafeInteger(checkedAt) ||
           checkedAt < now - 300 || checkedAt > now + 300))) {
      return { ...base, isOwner: false, reasons: [...base.reasons, 'revocation-check-malformed'] };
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
  if (checker !== undefined && typeof checker !== 'function') {
    throw new TypeError('revocation checker must be a function or undefined');
  }
  registeredRevocationChecker = checker;
}
export function getOwnerRevocationChecker(): RevocationChecker | undefined {
  return registeredRevocationChecker;
}

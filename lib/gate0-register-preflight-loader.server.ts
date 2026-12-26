import { validateGate0Register } from './gate0-register.server';
import {
  evaluateReleasePreflight,
  type PreflightEvaluationInput,
  type PreflightOptions,
} from './release-preflight.server';

/**
 * Async Gate 0 register preflight loader (interface only,
 * fail-closed): composes an injected async Gate 0 source-register
 * source into the optional `gate0Register` input of the synchronous
 * release preflight, without changing that module's contract or
 * defaults. Callers that never use this loader see byte-identical
 * preflight output; callers that do always supply a Gate 0 register
 * input.
 *
 * Loaded state is strictly validated with the existing
 * `validateGate0Register` before it may be supplied. Only a valid
 * record is supplied, and then only as a deeply frozen clone of its
 * known fields, re-validated after cloning, so later mutation of
 * the source object — or a hostile getter returning different
 * values on a second read — cannot change what preflight evaluates.
 * Anything unreadable, corrupt or inconsistent becomes a
 * supplied-but-malformed input (`null`), which preflight fails
 * closed; it is never silently omitted, because omission would
 * weaken the check the caller asked for.
 *
 * This loader clears no source and closes no gate: validation
 * proves shape/consistency only, so `gate0Closed` and
 * `launchGateClosed` are always `false`, even for a valid
 * all-cleared-claimed record. Gate 0 remains open, Level A remains
 * 0, payments/external AI/indexing remain OFF and Firestore rules
 * remain undeployed. Derived outputs (status, policy, preflight
 * summary) carry counts and reason codes only: source ids, evidence
 * references, hashes, validator reason strings and error messages
 * are never echoed. No live backend, environment lookup, network
 * or route wiring exists here.
 */

export const GATE0_REGISTER_PREFLIGHT_LOADER_POLICY = Object.freeze({
  mode: 'interface',
  liveBackendWired: false,
  routeWired: false,
  /** Always false: loading a register closes no Gate 0. */
  gate0Closed: false,
  /** Always false: loading a register closes no launch gate. */
  launchGateClosed: false,
} as const);

/** Minimal async register source; injected by the caller. */
export interface Gate0RegisterSource {
  register(): Promise<unknown>;
}

export interface LoadedGate0RegisterPreflightInput {
  status: 'loaded' | 'unavailable' | 'malformed';
  /**
   * Deeply frozen clone of the validated register record when
   * loaded; `null` (supplied-but-malformed, fail-closed) otherwise.
   * Never undefined: a caller using the loader always supplies the
   * input.
   */
  gate0Register: Readonly<Record<string, unknown>> | null;
  gate0Closed: false;
  launchGateClosed: false;
}

const SOURCE_FIELDS = [
  'sourceId',
  'status',
  'evidence',
  'counselSignOffRef',
  'ownerSignOffRef',
] as const;

const EVIDENCE_FIELDS = [
  'termsCaptureRef',
  'termsSha256',
  'robotsTxtPosition',
  'capturedAt',
  'capturedByRef',
  'simReviewRef',
  'permittedMethod',
  'rateLimit',
  'redistributionPosition',
  'privacyDuties',
  'writtenPermission',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    const fieldValue = value[field];
    if (fieldValue !== undefined) picked[field] = fieldValue;
  }
  return picked;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Validate raw register state and return a deeply frozen clone of
 * its known fields, or `null` when invalid. The clone is
 * re-validated so a value that changes between validation and
 * cloning (hostile getter) fails closed instead of being supplied.
 */
function cloneValidatedRegister(
  raw: unknown,
): Readonly<Record<string, unknown>> | null {
  try {
    if (!validateGate0Register(raw).valid) return null;
    if (!isRecord(raw) || !Array.isArray(raw.sources)) return null;
    const sources = raw.sources.map((source) => {
      if (!isRecord(source)) return source;
      const cloned = pickFields(source, SOURCE_FIELDS);
      if (isRecord(cloned.evidence)) {
        const evidence = pickFields(cloned.evidence, EVIDENCE_FIELDS);
        if (isRecord(evidence.writtenPermission)) {
          evidence.writtenPermission = pickFields(
            evidence.writtenPermission,
            ['required', 'reference'],
          );
        }
        cloned.evidence = evidence;
      }
      return cloned;
    });
    const clone: Record<string, unknown> = { sources };
    if (!validateGate0Register(clone).valid) return null;
    return deepFreeze(clone);
  } catch {
    return null;
  }
}

function unavailable(): LoadedGate0RegisterPreflightInput {
  return Object.freeze({
    status: 'unavailable' as const,
    gate0Register: null,
    gate0Closed: false as const,
    launchGateClosed: false as const,
  });
}

/**
 * Load and validate the Gate 0 register for preflight.
 * Never throws and never echoes source values or error messages.
 */
export async function loadGate0RegisterPreflightInput(
  source: Gate0RegisterSource,
): Promise<LoadedGate0RegisterPreflightInput> {
  let raw: unknown;
  try {
    if (!source || typeof source.register !== 'function') {
      return unavailable();
    }
    raw = await source.register();
  } catch {
    return unavailable();
  }
  const gate0Register = cloneValidatedRegister(raw);
  return Object.freeze({
    status: gate0Register ? ('loaded' as const) : ('malformed' as const),
    gate0Register,
    gate0Closed: false as const,
    launchGateClosed: false as const,
  });
}

/**
 * Evaluate release preflight with the Gate 0 register loaded from
 * the injected source. Extra options may carry `ownerDecisions`
 * only; a caller-supplied `gate0Register` override is refused as
 * malformed rather than letting it bypass the loaded state.
 */
export async function evaluateReleasePreflightWithGate0Register(
  source: Gate0RegisterSource,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  evaluationInput?: PreflightEvaluationInput,
  extraOptions?: PreflightOptions,
) {
  const loaded = await loadGate0RegisterPreflightInput(source);
  let overrideSupplied = false;
  let ownerDecisions: unknown;
  let ownerSupplied = false;
  try {
    if (isRecord(extraOptions)) {
      overrideSupplied = extraOptions.gate0Register !== undefined;
      ownerDecisions = extraOptions.ownerDecisions;
      ownerSupplied = ownerDecisions !== undefined;
    } else if (extraOptions !== undefined) {
      overrideSupplied = true;
    }
  } catch {
    overrideSupplied = true;
  }
  const options: PreflightOptions = {
    gate0Register: overrideSupplied ? null : loaded.gate0Register,
    ...(ownerSupplied ? { ownerDecisions } : {}),
  };
  return evaluateReleasePreflight(env, now, evaluationInput, options);
}

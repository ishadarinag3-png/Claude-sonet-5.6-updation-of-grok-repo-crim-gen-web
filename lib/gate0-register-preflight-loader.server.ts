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
 *
 * Production fail-closed residuals: the source method is read once,
 * bogus source kinds are unavailable, a hung/rejecting source times
 * out as unavailable (never a pass, late rejection swallowed), and
 * loaded state is snapshotted as plain data before validation —
 * accessors (flipping getters), class instances, symbol keys and
 * cycles are malformed. Unknown/non-record extra options refuse
 * both preflight inputs.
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

/** Loader bound: a hung source is unavailable, never a pass. */
export const GATE0_REGISTER_PREFLIGHT_LOADER_TIMEOUT_MS = 5_000;
const LOADER_TIMEOUT_MAX_MS = 30_000;

export interface Gate0RegisterPreflightLoaderOptions {
  timeoutMs?: number;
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

/**
 * Snapshot loaded state as plain data, or null when it is not plain
 * data (accessors, class instances, symbol keys, cycles, hidden
 * keys, oversized/deep structures). Validation runs on the
 * snapshot so no value can flip between check and use.
 */
function snapshotPlainData(value: unknown): unknown {
  let nodes = 0;
  const seen = new Set<object>();
  const walk = (input: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > 10_000 || depth > 12) throw new Error('snapshot-too-large');
    if (
      input === null || input === undefined ||
      typeof input === 'string' || typeof input === 'boolean' ||
      typeof input === 'number'
    ) {
      return input;
    }
    if (typeof input !== 'object') throw new Error('snapshot-not-plain');
    if (seen.has(input)) throw new Error('snapshot-cycle');
    seen.add(input);
    try {
      if (Object.getOwnPropertySymbols(input).length > 0) {
        throw new Error('snapshot-symbol-key');
      }
      const descriptors = Object.getOwnPropertyDescriptors(input);
      if (Array.isArray(input)) {
        if (Object.getPrototypeOf(input) !== Array.prototype) {
          throw new Error('snapshot-not-plain');
        }
        const out: unknown[] = [];
        for (let i = 0; i < input.length; i += 1) {
          const descriptor = descriptors[String(i)];
          if (!descriptor || !('value' in descriptor)) {
            throw new Error('snapshot-accessor');
          }
          out.push(walk(descriptor.value, depth + 1));
        }
        for (const key of Object.keys(descriptors)) {
          if (key !== 'length' && !/^(0|[1-9]\d*)$/.test(key)) {
            throw new Error('snapshot-array-key');
          }
        }
        return out;
      }
      const proto: unknown = Object.getPrototypeOf(input);
      if (proto !== Object.prototype && proto !== null) {
        throw new Error('snapshot-not-plain');
      }
      const out: Record<string, unknown> = {};
      for (const [key, descriptor] of Object.entries(descriptors)) {
        if (!('value' in descriptor) || !descriptor.enumerable) {
          throw new Error('snapshot-accessor');
        }
        out[key] = walk(descriptor.value, depth + 1);
      }
      return out;
    } finally {
      seen.delete(input);
    }
  };
  try {
    return walk(value, 0);
  } catch {
    return null;
  }
}

/** Validated loader timeout; null when options are malformed. */
function resolveLoaderTimeoutMs(
  options: Gate0RegisterPreflightLoaderOptions | undefined,
): number | null {
  if (options === undefined) return GATE0_REGISTER_PREFLIGHT_LOADER_TIMEOUT_MS;
  try {
    if (!isRecord(options)) return null;
    if (Object.getOwnPropertySymbols(options).length > 0) return null;
    const descriptors = Object.getOwnPropertyDescriptors(options);
    if (Object.keys(descriptors).some((key) => key !== 'timeoutMs')) return null;
    const descriptor = descriptors.timeoutMs;
    if (!descriptor) return GATE0_REGISTER_PREFLIGHT_LOADER_TIMEOUT_MS;
    if (!('value' in descriptor) || !descriptor.enumerable) return null;
    const timeoutMs: unknown = descriptor.value;
    if (timeoutMs === undefined) return GATE0_REGISTER_PREFLIGHT_LOADER_TIMEOUT_MS;
    if (
      !Number.isSafeInteger(timeoutMs) ||
      (timeoutMs as number) < 1 ||
      (timeoutMs as number) > LOADER_TIMEOUT_MAX_MS
    ) {
      return null;
    }
    return timeoutMs as number;
  } catch {
    return null;
  }
}

/**
 * Call the injected source method exactly once (read once, bogus
 * source kinds refused) under a timeout. Rejection, sync throw,
 * hostile thenable and timeout all resolve as unavailable; a late
 * rejection after timeout is swallowed, never unhandled.
 */
async function callSourceWithTimeout(
  source: unknown,
  method: 'register',
  timeoutMs: number,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  let fn: unknown;
  try {
    if (!isRecord(source)) return { ok: false };
    fn = source[method];
  } catch {
    return { ok: false };
  }
  if (typeof fn !== 'function') return { ok: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const work = Promise.resolve().then(() =>
      (fn as () => unknown).call(source),
    );
    // Swallow late settlement after a timeout wins the race.
    work.catch(() => undefined);
    const value = await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('loader-timeout')), timeoutMs);
      }),
    ]);
    return { ok: true, value };
  } catch {
    return { ok: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
  rawInput: unknown,
): Readonly<Record<string, unknown>> | null {
  try {
    const raw = snapshotPlainData(rawInput);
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
  loaderOptions?: Gate0RegisterPreflightLoaderOptions,
): Promise<LoadedGate0RegisterPreflightInput> {
  const timeoutMs = resolveLoaderTimeoutMs(loaderOptions);
  if (timeoutMs === null) return unavailable();
  const result = await callSourceWithTimeout(source, 'register', timeoutMs);
  if (!result.ok) return unavailable();
  const gate0Register = cloneValidatedRegister(result.value);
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
  loaderOptions?: Gate0RegisterPreflightLoaderOptions,
) {
  const loaded = await loadGate0RegisterPreflightInput(source, loaderOptions);
  // Extra options may carry `ownerDecisions` only. An override, an
  // unknown/symbol key, an accessor or a non-record value refuses
  // the loaded input; unknown/non-record shapes refuse both inputs
  // (supplied-but-malformed) rather than weakening either check.
  let overrideSupplied = false;
  let refuseBoth = false;
  let ownerDecisions: unknown;
  let ownerSupplied = false;
  if (extraOptions !== undefined) {
    try {
      if (!isRecord(extraOptions)) {
        refuseBoth = true;
      } else {
        const descriptors = Object.getOwnPropertyDescriptors(extraOptions);
        if (
          Object.getOwnPropertySymbols(extraOptions).length > 0 ||
          Object.keys(descriptors).some(
            (key) => key !== 'ownerDecisions' && key !== 'gate0Register',
          )
        ) {
          refuseBoth = true;
        } else {
          const gate0 = descriptors.gate0Register;
          if (
            gate0 &&
            (!('value' in gate0) || !gate0.enumerable || gate0.value !== undefined)
          ) {
            overrideSupplied = true;
          }
          const owner = descriptors.ownerDecisions;
          if (owner) {
            ownerSupplied = true;
            ownerDecisions =
              'value' in owner && owner.enumerable ? owner.value : null;
            if (ownerDecisions === undefined) ownerSupplied = false;
          }
        }
      }
    } catch {
      refuseBoth = true;
    }
  }
  const options: PreflightOptions = {
    gate0Register:
      overrideSupplied || refuseBoth ? null : loaded.gate0Register,
    ...(refuseBoth
      ? { ownerDecisions: null }
      : ownerSupplied
        ? { ownerDecisions }
        : {}),
  };
  return evaluateReleasePreflight(env, now, evaluationInput, options);
}

import { OWNER_DECISION_CATALOGUE } from './owner-decisions.server';
import {
  evaluateReleasePreflight,
  type PreflightEvaluationInput,
  type PreflightOptions,
} from './release-preflight.server';

/**
 * Async owner-decisions preflight loader (interface only, fail-closed):
 * composes an injected owner-decisions summary source (the async
 * service in lib/owner-decisions-service.server.ts satisfies it) into
 * the optional `ownerDecisions` input of the synchronous release
 * preflight, without changing that module's contract or defaults.
 * Callers that never use this loader see byte-identical preflight
 * output; callers that do always supply an owner-decisions input.
 *
 * The service summary shape (counts + version + deletion flag) is
 * not the shape preflight accepts, so the loader strictly validates
 * it and converts counts only. Anything unreadable, corrupt or
 * inconsistent — including a summary claiming a closed launch gate —
 * becomes a supplied-but-malformed input (`null`), which preflight
 * fails closed; it is never silently omitted, because omission would
 * weaken the check the caller asked for. No decision is fabricated
 * or inferred, no owner reference/id/date is echoed, and
 * `launchGateClosed` is always `false`: Gate 0 remains open, Level A
 * remains 0, payments/external AI remain OFF and Firestore rules
 * remain undeployed. No live backend, environment lookup, network or
 * route wiring exists here.
 *
 * Production fail-closed residuals: the source method is read once,
 * bogus source kinds are unavailable, a hung/rejecting source times
 * out as unavailable (never a pass, late rejection swallowed), and
 * the loaded summary is snapshotted as plain data — accessors
 * (flipping getters), class instances, symbol keys and cycles are
 * malformed, so counts cannot change between validation and use.
 * Unknown/non-record extra options refuse both preflight inputs.
 */

export const OWNER_DECISIONS_PREFLIGHT_LOADER_POLICY = Object.freeze({
  mode: 'interface',
  liveBackendWired: false,
  routeWired: false,
  deletionEnabled: false,
  /** Always false: loading decisions closes no launch gate. */
  launchGateClosed: false,
} as const);

/** Minimal async summary source; OwnerDecisionsService satisfies it. */
export interface OwnerDecisionsSummarySource {
  summary(): Promise<unknown>;
}

/** Loader bound: a hung source is unavailable, never a pass. */
export const OWNER_DECISIONS_PREFLIGHT_LOADER_TIMEOUT_MS = 5_000;
const LOADER_TIMEOUT_MAX_MS = 30_000;

export interface OwnerDecisionsPreflightLoaderOptions {
  timeoutMs?: number;
}

export interface LoadedOwnerDecisionsPreflightInput {
  status: 'loaded' | 'unavailable' | 'malformed';
  /**
   * Preflight-acceptable counts-only summary when loaded; `null`
   * (supplied-but-malformed, fail-closed) otherwise. Never undefined:
   * a caller using the loader always supplies the input.
   */
  ownerDecisions:
    | {
        total: number;
        byStatus: { pending: number; decided: number; deferred: number };
        launchGateClosed: false;
      }
    | null;
  launchGateClosed: false;
}

const SUMMARY_KEYS = new Set([
  'total', 'byStatus', 'version', 'launchGateClosed', 'deletionPerformed',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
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
  options: OwnerDecisionsPreflightLoaderOptions | undefined,
): number | null {
  if (options === undefined) return OWNER_DECISIONS_PREFLIGHT_LOADER_TIMEOUT_MS;
  try {
    if (!isRecord(options)) return null;
    if (Object.getOwnPropertySymbols(options).length > 0) return null;
    const descriptors = Object.getOwnPropertyDescriptors(options);
    if (Object.keys(descriptors).some((key) => key !== 'timeoutMs')) return null;
    const descriptor = descriptors.timeoutMs;
    if (!descriptor) return OWNER_DECISIONS_PREFLIGHT_LOADER_TIMEOUT_MS;
    if (!('value' in descriptor) || !descriptor.enumerable) return null;
    const timeoutMs: unknown = descriptor.value;
    if (timeoutMs === undefined) return OWNER_DECISIONS_PREFLIGHT_LOADER_TIMEOUT_MS;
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
  method: 'summary',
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

function convertSummary(
  rawInput: unknown,
): LoadedOwnerDecisionsPreflightInput['ownerDecisions'] {
  try {
    const raw = snapshotPlainData(rawInput);
    if (!isRecord(raw)) return null;
    if (Object.keys(raw).some((key) => !SUMMARY_KEYS.has(key))) return null;
    if (raw.launchGateClosed !== false) return null;
    if (raw.deletionPerformed !== undefined && raw.deletionPerformed !== false) {
      return null;
    }
    if (
      raw.version !== undefined &&
      raw.version !== null &&
      !(Number.isSafeInteger(raw.version) && (raw.version as number) >= 1)
    ) {
      return null;
    }
    if (raw.total !== OWNER_DECISION_CATALOGUE.length) return null;
    if (!isRecord(raw.byStatus)) return null;
    const statusKeys = Object.keys(raw.byStatus);
    if (
      statusKeys.length !== 3 ||
      !statusKeys.every((key) => ['pending', 'decided', 'deferred'].includes(key))
    ) {
      return null;
    }
    const { pending, decided, deferred } = raw.byStatus;
    if (!isCount(pending) || !isCount(decided) || !isCount(deferred)) return null;
    if (pending + decided + deferred !== raw.total) return null;
    return Object.freeze({
      total: raw.total,
      byStatus: Object.freeze({ pending, decided, deferred }),
      launchGateClosed: false as const,
    });
  } catch {
    return null;
  }
}

/**
 * Load and convert the owner-decisions summary for preflight.
 * Never throws and never echoes source values or error messages.
 */
export async function loadOwnerDecisionsPreflightInput(
  source: OwnerDecisionsSummarySource,
  loaderOptions?: OwnerDecisionsPreflightLoaderOptions,
): Promise<LoadedOwnerDecisionsPreflightInput> {
  const unavailable = Object.freeze({
    status: 'unavailable' as const,
    ownerDecisions: null,
    launchGateClosed: false as const,
  });
  const timeoutMs = resolveLoaderTimeoutMs(loaderOptions);
  if (timeoutMs === null) return unavailable;
  const result = await callSourceWithTimeout(source, 'summary', timeoutMs);
  if (!result.ok) return unavailable;
  const converted = convertSummary(result.value);
  return Object.freeze({
    status: converted ? ('loaded' as const) : ('malformed' as const),
    ownerDecisions: converted,
    launchGateClosed: false as const,
  });
}

/**
 * Evaluate release preflight with owner decisions loaded from the
 * injected source. Extra options may carry `gate0Register` only; a
 * caller-supplied `ownerDecisions` override is refused as malformed
 * rather than letting it bypass the loaded state.
 */
export async function evaluateReleasePreflightWithOwnerDecisions(
  source: OwnerDecisionsSummarySource,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  evaluationInput?: PreflightEvaluationInput,
  extraOptions?: PreflightOptions,
  loaderOptions?: OwnerDecisionsPreflightLoaderOptions,
) {
  const loaded = await loadOwnerDecisionsPreflightInput(source, loaderOptions);
  // Extra options may carry `gate0Register` only. An override, an
  // unknown/symbol key, an accessor or a non-record value refuses
  // the loaded input; unknown/non-record shapes refuse both inputs
  // (supplied-but-malformed) rather than weakening either check.
  let overrideSupplied = false;
  let refuseBoth = false;
  let gate0Register: unknown;
  let gate0Supplied = false;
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
          const owner = descriptors.ownerDecisions;
          if (
            owner &&
            (!('value' in owner) || !owner.enumerable || owner.value !== undefined)
          ) {
            overrideSupplied = true;
          }
          const gate0 = descriptors.gate0Register;
          if (gate0) {
            gate0Supplied = true;
            gate0Register =
              'value' in gate0 && gate0.enumerable ? gate0.value : null;
            if (gate0Register === undefined) gate0Supplied = false;
          }
        }
      }
    } catch {
      refuseBoth = true;
    }
  }
  const options: PreflightOptions = {
    ownerDecisions:
      overrideSupplied || refuseBoth ? null : loaded.ownerDecisions,
    ...(refuseBoth
      ? { gate0Register: null }
      : gate0Supplied
        ? { gate0Register }
        : {}),
  };
  return evaluateReleasePreflight(env, now, evaluationInput, options);
}

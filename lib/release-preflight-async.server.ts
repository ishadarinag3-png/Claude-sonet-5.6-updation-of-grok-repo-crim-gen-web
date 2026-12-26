import {
  loadGate0RegisterPreflightInput,
  type Gate0RegisterPreflightLoaderOptions,
  type Gate0RegisterSource,
} from './gate0-register-preflight-loader.server';
import {
  loadOwnerDecisionsPreflightInput,
  type OwnerDecisionsPreflightLoaderOptions,
  type OwnerDecisionsSummarySource,
} from './owner-decisions-preflight-loader.server';
import { validateGate0Register } from './gate0-register.server';
import { OWNER_DECISION_CATALOGUE } from './owner-decisions.server';
import {
  evaluateReleasePreflight,
  type PreflightEvaluationInput,
  type PreflightOptions,
} from './release-preflight.server';

/**
 * Async release-preflight composition (interface only, fail-closed):
 * loads BOTH the owner-decisions summary and the Gate 0 source
 * register through the existing injected-source loaders
 * (`loadOwnerDecisionsPreflightInput` /
 * `loadGate0RegisterPreflightInput`, in parallel) and supplies both
 * to the synchronous release preflight, without changing that
 * module's contract or defaults. Callers that never use this
 * composition see byte-identical preflight output; callers that do
 * always supply both inputs.
 *
 * Fail-closed throughout: an absent source, a loader failure or
 * malformed loaded state becomes a supplied-but-malformed input
 * (`null`) for that check — never silently omitted, because
 * omission would weaken a check the caller asked for — and one
 * loader failing neither stops nor weakens the other. A
 * caller-supplied `ownerDecisions` / `gate0Register` override in
 * extra options is refused as malformed for that input rather than
 * letting it bypass the loaded state; unknown extra-option keys or
 * a non-record extra-options value refuse both inputs.
 *
 * This composition enables nothing: `decision` is always
 * `blocked`, `gate0Closed`, `launchGateClosed`, `launchReady`,
 * `deploymentAuthorized` and `commercialReady` are always `false`,
 * Gate 0 remains open and Level A remains 0 — even when every owner
 * decision is decided and every Gate 0 source claims cleared
 * (validator-only). Payments, external AI and indexing are never
 * enabled here and Firestore rules remain undeployed. Derived
 * outputs carry loader statuses, counts and reason codes only:
 * source ids, evidence references, hashes, owner references and
 * error messages are never echoed. No live backend, environment
 * lookup, network or route wiring exists here.
 *
 * Production fail-closed residuals: unknown/symbol keys in the
 * sources object or loader options (accessor timeout, non-plain
 * prototype included) refuse both loaders without calling them, an
 * accessor source is unavailable for that input only (never read),
 * hung sources time out as unavailable, and loader results are
 * re-validated before use — a malformed result (null/non-record,
 * bogus status, gate-closure claim, inconsistent counts, flipping
 * getters) is supplied-but-malformed, never a pass.
 */

export const RELEASE_PREFLIGHT_ASYNC_POLICY = Object.freeze({
  mode: 'interface',
  liveBackendWired: false,
  routeWired: false,
  /** Always false: loading both registers closes no Gate 0. */
  gate0Closed: false,
  /** Always false: loading both registers closes no launch gate. */
  launchGateClosed: false,
  /** Always false: this composition authorises no deployment. */
  deploymentAuthorized: false,
  /** Always false: this composition claims no commercial readiness. */
  commercialReady: false,
} as const);

/** Injected async sources; either may be absent (fails closed). */
export interface ReleasePreflightAsyncSources {
  ownerDecisionsSource?: OwnerDecisionsSummarySource | null;
  gate0RegisterSource?: Gate0RegisterSource | null;
}

/** Per-loader timeout options; malformed options fail closed. */
export interface ReleasePreflightAsyncLoaderOptions {
  timeoutMs?: number;
}

export type ReleasePreflightLoaderStatus =
  | 'loaded'
  | 'unavailable'
  | 'malformed';

export interface LoadedReleasePreflightInputs {
  loaders: {
    ownerDecisions: ReleasePreflightLoaderStatus;
    gate0Register: ReleasePreflightLoaderStatus;
  };
  /**
   * Preflight inputs exactly as the existing loaders produced them:
   * a validated value when loaded, `null` (supplied-but-malformed,
   * fail-closed) otherwise. Never `undefined`.
   */
  ownerDecisions:
    | {
        total: number;
        byStatus: { pending: number; decided: number; deferred: number };
        launchGateClosed: false;
      }
    | null;
  gate0Register: Readonly<Record<string, unknown>> | null;
  gate0Closed: false;
  launchGateClosed: false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse the sources object by descriptor: unknown/symbol keys
 * refuse both loaders (neither source is called), an accessor
 * source is unavailable for that input only and is never read, and
 * a non-record sources value yields no sources. Reading one source
 * never affects the other.
 */
function parseSources(
  sources: ReleasePreflightAsyncSources | null | undefined,
): { owner: unknown; gate0: unknown; refuseBoth: boolean } {
  if (sources === undefined || sources === null) {
    return { owner: undefined, gate0: undefined, refuseBoth: false };
  }
  try {
    if (!isRecord(sources)) {
      return { owner: undefined, gate0: undefined, refuseBoth: false };
    }
    const descriptors = Object.getOwnPropertyDescriptors(sources);
    if (
      Object.getOwnPropertySymbols(sources).length > 0 ||
      Object.keys(descriptors).some(
        (key) => key !== 'ownerDecisionsSource' && key !== 'gate0RegisterSource',
      )
    ) {
      return { owner: undefined, gate0: undefined, refuseBoth: true };
    }
    const read = (key: 'ownerDecisionsSource' | 'gate0RegisterSource') => {
      const descriptor = descriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        return undefined;
      }
      return descriptor.value;
    };
    return {
      owner: read('ownerDecisionsSource'),
      gate0: read('gate0RegisterSource'),
      refuseBoth: false,
    };
  } catch {
    return { owner: undefined, gate0: undefined, refuseBoth: true };
  }
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/**
 * Re-validate a loader result before use: bogus status, a
 * gate-closure claim, a loaded value that does not reconcile, or a
 * non-null value on a non-loaded status is malformed (supplied
 * `null`), never a pass. Fields are read once from descriptors;
 * accessor results are malformed.
 */
function validateOwnerLoaderResult(result: unknown): {
  status: ReleasePreflightLoaderStatus;
  ownerDecisions: LoadedReleasePreflightInputs['ownerDecisions'];
} {
  const malformed = { status: 'malformed' as const, ownerDecisions: null };
  try {
    if (!isRecord(result)) return malformed;
    if (Object.getOwnPropertySymbols(result).length > 0) return malformed;
    const descriptors = Object.getOwnPropertyDescriptors(result);
    if (
      Object.keys(descriptors).some(
        (key) => key !== 'status' && key !== 'ownerDecisions' &&
          key !== 'launchGateClosed',
      )
    ) {
      return malformed;
    }
    const read = (key: string) => {
      const descriptor = descriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        throw new Error('accessor');
      }
      return descriptor.value;
    };
    const status = read('status');
    const value = read('ownerDecisions');
    if (read('launchGateClosed') !== false) return malformed;
    if (status === 'unavailable' || status === 'malformed') {
      return value === null ? { status, ownerDecisions: null } : malformed;
    }
    if (status !== 'loaded' || !isRecord(value)) return malformed;
    const valueDescriptors = Object.getOwnPropertyDescriptors(value);
    const readValue = (key: string) => {
      const descriptor = valueDescriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        throw new Error('accessor');
      }
      return descriptor.value;
    };
    if (
      Object.keys(valueDescriptors).some(
        (key) => key !== 'total' && key !== 'byStatus' && key !== 'launchGateClosed',
      ) ||
      readValue('launchGateClosed') !== false ||
      readValue('total') !== OWNER_DECISION_CATALOGUE.length ||
      !isRecord(readValue('byStatus'))
    ) {
      return malformed;
    }
    const byStatus = readValue('byStatus') as Record<string, unknown>;
    const byStatusDescriptors = Object.getOwnPropertyDescriptors(byStatus);
    const readCount = (key: string) => {
      const descriptor = byStatusDescriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        throw new Error('accessor');
      }
      return descriptor.value;
    };
    const pending = readCount('pending');
    const decided = readCount('decided');
    const deferred = readCount('deferred');
    if (
      Object.keys(byStatusDescriptors).length !== 3 ||
      !isCount(pending) || !isCount(decided) || !isCount(deferred) ||
      pending + decided + deferred !== OWNER_DECISION_CATALOGUE.length
    ) {
      return malformed;
    }
    return {
      status: 'loaded',
      ownerDecisions: Object.freeze({
        total: OWNER_DECISION_CATALOGUE.length,
        byStatus: Object.freeze({ pending, decided, deferred }),
        launchGateClosed: false as const,
      }),
    };
  } catch {
    return malformed;
  }
}

function validateGate0LoaderResult(result: unknown): {
  status: ReleasePreflightLoaderStatus;
  gate0Register: LoadedReleasePreflightInputs['gate0Register'];
} {
  const malformed = { status: 'malformed' as const, gate0Register: null };
  try {
    if (!isRecord(result)) return malformed;
    if (Object.getOwnPropertySymbols(result).length > 0) return malformed;
    const descriptors = Object.getOwnPropertyDescriptors(result);
    if (
      Object.keys(descriptors).some(
        (key) => key !== 'status' && key !== 'gate0Register' &&
          key !== 'gate0Closed' && key !== 'launchGateClosed',
      )
    ) {
      return malformed;
    }
    const read = (key: string) => {
      const descriptor = descriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        throw new Error('accessor');
      }
      return descriptor.value;
    };
    const status = read('status');
    const value = read('gate0Register');
    if (read('gate0Closed') !== false || read('launchGateClosed') !== false) {
      return malformed;
    }
    if (status === 'unavailable' || status === 'malformed') {
      return value === null ? { status, gate0Register: null } : malformed;
    }
    if (status !== 'loaded' || !isRecord(value)) return malformed;
    // The supplied clone must still validate as a register record;
    // the sync preflight snapshots it again before evaluating.
    if (!validateGate0Register(value).valid) return malformed;
    return {
      status: 'loaded',
      gate0Register: value as Readonly<Record<string, unknown>>,
    };
  } catch {
    return malformed;
  }
}

/**
 * Load both preflight inputs in parallel via the existing loaders.
 * Never throws and never echoes source values or error messages;
 * neither input is ever `undefined`.
 */
export async function loadReleasePreflightInputs(
  sources?: ReleasePreflightAsyncSources | null,
  loaderOptions?: ReleasePreflightAsyncLoaderOptions,
): Promise<LoadedReleasePreflightInputs> {
  const parsed = parseSources(sources);
  // Loader options are snapshotted once by descriptor and the same
  // sanitised copy feeds both loaders: an accessor (flipping/
  // throwing timeout getter), symbol/unknown keys, a non-plain
  // prototype carrying the timeout, or a non-record value refuses
  // both loaders without calling either source. Timeout value
  // validation itself stays with the loaders (fail-closed).
  let sanitisedOptions: ReleasePreflightAsyncLoaderOptions | undefined;
  let optionsMalformed = false;
  if (loaderOptions !== undefined) {
    try {
      const proto: unknown = isRecord(loaderOptions)
        ? Object.getPrototypeOf(loaderOptions)
        : undefined;
      if (
        !isRecord(loaderOptions) ||
        (proto !== Object.prototype && proto !== null) ||
        Object.getOwnPropertySymbols(loaderOptions).length > 0
      ) {
        optionsMalformed = true;
      } else {
        const descriptors = Object.getOwnPropertyDescriptors(loaderOptions);
        if (Object.keys(descriptors).some((key) => key !== 'timeoutMs')) {
          optionsMalformed = true;
        } else {
          const descriptor = descriptors.timeoutMs;
          if (
            descriptor &&
            (!('value' in descriptor) || !descriptor.enumerable)
          ) {
            optionsMalformed = true;
          } else {
            sanitisedOptions = descriptor
              ? { timeoutMs: descriptor.value as number }
              : {};
          }
        }
      }
    } catch {
      optionsMalformed = true;
    }
  }
  const refuseBoth = parsed.refuseBoth || optionsMalformed;
  const ownerOptions: OwnerDecisionsPreflightLoaderOptions | undefined =
    sanitisedOptions;
  const gate0Options: Gate0RegisterPreflightLoaderOptions | undefined =
    sanitisedOptions;
  // Start both loaders before awaiting either, so a slow or hung
  // source cannot delay starting the other (each loader times out
  // fail-closed). allSettled keeps the never-throws guarantee even
  // if a loader ever regressed, and results are re-validated.
  const ownerPromise = refuseBoth
    ? Promise.resolve({
        status: 'unavailable' as const,
        ownerDecisions: null,
        launchGateClosed: false as const,
      })
    : loadOwnerDecisionsPreflightInput(
        parsed.owner as OwnerDecisionsSummarySource,
        ownerOptions,
      );
  const gate0Promise = refuseBoth
    ? Promise.resolve({
        status: 'unavailable' as const,
        gate0Register: null,
        gate0Closed: false as const,
        launchGateClosed: false as const,
      })
    : loadGate0RegisterPreflightInput(
        parsed.gate0 as Gate0RegisterSource,
        gate0Options,
      );
  const [ownerResult, gate0Result] = await Promise.allSettled([
    ownerPromise,
    gate0Promise,
  ]);
  const owner = validateOwnerLoaderResult(
    ownerResult.status === 'fulfilled'
      ? ownerResult.value
      : { status: 'unavailable', ownerDecisions: null, launchGateClosed: false },
  );
  const gate0 = validateGate0LoaderResult(
    gate0Result.status === 'fulfilled'
      ? gate0Result.value
      : {
          status: 'unavailable',
          gate0Register: null,
          gate0Closed: false,
          launchGateClosed: false,
        },
  );
  return Object.freeze({
    loaders: Object.freeze({
      ownerDecisions: owner.status,
      gate0Register: gate0.status,
    }),
    ownerDecisions: owner.ownerDecisions,
    gate0Register: gate0.gate0Register,
    gate0Closed: false as const,
    launchGateClosed: false as const,
  });
}

/**
 * Decide which loaded inputs a caller override attempt refuses.
 * `undefined` extra options refuse nothing; a record carrying only
 * `ownerDecisions` / `gate0Register` keys refuses each supplied
 * one; anything else (unknown keys, non-record, hostile access)
 * refuses both.
 */
function refusedInputs(extraOptions?: PreflightOptions): {
  ownerDecisions: boolean;
  gate0Register: boolean;
} {
  if (extraOptions === undefined) {
    return { ownerDecisions: false, gate0Register: false };
  }
  try {
    if (!isRecord(extraOptions)) {
      return { ownerDecisions: true, gate0Register: true };
    }
    const descriptors = Object.getOwnPropertyDescriptors(extraOptions);
    if (
      Object.getOwnPropertySymbols(extraOptions).length > 0 ||
      Object.keys(descriptors).some(
        (key) => key !== 'ownerDecisions' && key !== 'gate0Register',
      )
    ) {
      return { ownerDecisions: true, gate0Register: true };
    }
    const supplied = (key: 'ownerDecisions' | 'gate0Register') => {
      const descriptor = descriptors[key];
      if (!descriptor) return false;
      // Accessor/hidden: supplied, never read.
      if (!('value' in descriptor) || !descriptor.enumerable) return true;
      return descriptor.value !== undefined;
    };
    return {
      ownerDecisions: supplied('ownerDecisions'),
      gate0Register: supplied('gate0Register'),
    };
  } catch {
    return { ownerDecisions: true, gate0Register: true };
  }
}

/**
 * Evaluate release preflight with owner decisions and the Gate 0
 * register loaded from the injected sources. The result is always
 * `blocked` and authorises/enables nothing, whatever was loaded.
 */
export async function evaluateReleasePreflightAsync(
  sources?: ReleasePreflightAsyncSources | null,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  evaluationInput?: PreflightEvaluationInput,
  extraOptions?: PreflightOptions,
  loaderOptions?: ReleasePreflightAsyncLoaderOptions,
) {
  const loaded = await loadReleasePreflightInputs(sources, loaderOptions);
  const refused = refusedInputs(extraOptions);
  const options: PreflightOptions = {
    ownerDecisions: refused.ownerDecisions ? null : loaded.ownerDecisions,
    gate0Register: refused.gate0Register ? null : loaded.gate0Register,
  };
  const preflight = evaluateReleasePreflight(env, now, evaluationInput, options);
  return Object.freeze({
    decision: 'blocked' as const,
    deploymentAuthorized: false as const,
    commercialReady: false as const,
    gate0Closed: false as const,
    launchGateClosed: false as const,
    launchReady: false as const,
    gate0: 'open' as const,
    levelACount: 0 as const,
    loaders: loaded.loaders,
    preflight,
  });
}

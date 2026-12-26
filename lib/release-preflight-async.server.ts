import {
  loadGate0RegisterPreflightInput,
  type Gate0RegisterSource,
  type LoadedGate0RegisterPreflightInput,
} from './gate0-register-preflight-loader.server';
import {
  loadOwnerDecisionsPreflightInput,
  type LoadedOwnerDecisionsPreflightInput,
  type OwnerDecisionsSummarySource,
} from './owner-decisions-preflight-loader.server';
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
  ownerDecisions: LoadedOwnerDecisionsPreflightInput['ownerDecisions'];
  gate0Register: LoadedGate0RegisterPreflightInput['gate0Register'];
  gate0Closed: false;
  launchGateClosed: false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read one injected source; a hostile getter (or a non-record
 * sources value) yields `undefined`, which the existing loader
 * reports as `unavailable` and fails closed. Reading one source
 * never affects the other.
 */
function readSource(
  sources: ReleasePreflightAsyncSources | null | undefined,
  key: 'ownerDecisionsSource' | 'gate0RegisterSource',
): unknown {
  try {
    if (!isRecord(sources)) return undefined;
    return sources[key];
  } catch {
    return undefined;
  }
}

/**
 * Load both preflight inputs in parallel via the existing loaders.
 * Never throws and never echoes source values or error messages;
 * neither input is ever `undefined`.
 */
export async function loadReleasePreflightInputs(
  sources?: ReleasePreflightAsyncSources | null,
): Promise<LoadedReleasePreflightInputs> {
  // Start both loaders before awaiting either, so a slow or hung
  // source cannot delay starting the other. Both loaders already
  // fail closed without throwing; allSettled keeps that guarantee
  // even if a loader ever regressed.
  const ownerPromise = loadOwnerDecisionsPreflightInput(
    readSource(sources, 'ownerDecisionsSource') as OwnerDecisionsSummarySource,
  );
  const gate0Promise = loadGate0RegisterPreflightInput(
    readSource(sources, 'gate0RegisterSource') as Gate0RegisterSource,
  );
  const [ownerResult, gate0Result] = await Promise.allSettled([
    ownerPromise,
    gate0Promise,
  ]);
  const owner: LoadedOwnerDecisionsPreflightInput =
    ownerResult.status === 'fulfilled'
      ? ownerResult.value
      : { status: 'unavailable', ownerDecisions: null, launchGateClosed: false };
  const gate0: LoadedGate0RegisterPreflightInput =
    gate0Result.status === 'fulfilled'
      ? gate0Result.value
      : {
          status: 'unavailable',
          gate0Register: null,
          gate0Closed: false,
          launchGateClosed: false,
        };
  return Object.freeze({
    loaders: Object.freeze({
      ownerDecisions: owner.status,
      gate0Register: gate0.status,
    }),
    ownerDecisions: owner.ownerDecisions ?? null,
    gate0Register: gate0.gate0Register ?? null,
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
    if (
      Object.keys(extraOptions).some(
        (key) => key !== 'ownerDecisions' && key !== 'gate0Register',
      )
    ) {
      return { ownerDecisions: true, gate0Register: true };
    }
    let ownerDecisions = false;
    let gate0Register = false;
    try {
      ownerDecisions = extraOptions.ownerDecisions !== undefined;
    } catch {
      ownerDecisions = true;
    }
    try {
      gate0Register = extraOptions.gate0Register !== undefined;
    } catch {
      gate0Register = true;
    }
    return { ownerDecisions, gate0Register };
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
) {
  const loaded = await loadReleasePreflightInputs(sources);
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

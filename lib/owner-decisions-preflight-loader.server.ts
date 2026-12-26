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

function convertSummary(
  raw: unknown,
): LoadedOwnerDecisionsPreflightInput['ownerDecisions'] {
  try {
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
): Promise<LoadedOwnerDecisionsPreflightInput> {
  let raw: unknown;
  try {
    if (!source || typeof source.summary !== 'function') {
      return Object.freeze({
        status: 'unavailable' as const,
        ownerDecisions: null,
        launchGateClosed: false as const,
      });
    }
    raw = await source.summary();
  } catch {
    return Object.freeze({
      status: 'unavailable' as const,
      ownerDecisions: null,
      launchGateClosed: false as const,
    });
  }
  const converted = convertSummary(raw);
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
) {
  const loaded = await loadOwnerDecisionsPreflightInput(source);
  let overrideSupplied = false;
  let gate0Register: unknown;
  let gate0Supplied = false;
  try {
    if (isRecord(extraOptions)) {
      overrideSupplied = extraOptions.ownerDecisions !== undefined;
      gate0Register = extraOptions.gate0Register;
      gate0Supplied = gate0Register !== undefined;
    } else if (extraOptions !== undefined) {
      overrideSupplied = true;
    }
  } catch {
    overrideSupplied = true;
  }
  const options: PreflightOptions = {
    ownerDecisions: overrideSupplied ? null : loaded.ownerDecisions,
    ...(gate0Supplied ? { gate0Register } : {}),
  };
  return evaluateReleasePreflight(env, now, evaluationInput, options);
}

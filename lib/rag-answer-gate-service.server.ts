import {
  evaluateRagAnswerGate,
  type RagAnswerGateReasonCode,
  type RagAnswerGateResult,
  type RagAnswerGateStage,
} from './rag-answer-gate.server';
import {
  alertOnRagGateRejection,
  alertOnRagPolicyDecision,
  createRagPolicyAbstainSpikeTracker,
  resolveRagPolicySpikeConfig,
  type AlertDispatcher,
  type AlertDispatchResult,
  type RagPolicyAbstainSpikeTracker,
} from './ops-alerting.server';
import {
  RAG_ABSTENTION_MESSAGES,
  type RagLanguage,
} from './rag-grounding';

/**
 * Async RAG answer-gate service (infrastructure only, no route wiring).
 *
 * Composes the synchronous composed gate
 * (lib/rag-answer-gate.server.ts: provenance -> citation -> policy)
 * with injected async loaders, so a future route never supplies its
 * own chunks or manifest:
 *
 * - The request carries only `{ provider, language, answerText,
 *   citations, requireInlineMarkers? }`. Any caller-supplied
 *   `chunks`/`manifest` fields are ignored: the loaders are the sole
 *   authoritative source, so a caller cannot spoof provenance by
 *   handing the gate a self-made frozen manifest.
 * - `loadChunks` receives only the distinct cited chunk ids, the
 *   answer language and an AbortSignal — never answer text, citation
 *   strings or quotes. `loadManifest` receives only the signal.
 * - Fail-closed throughout: provider not OFF, malformed request,
 *   misconfiguration, loader failure/timeout/malformed output and any
 *   gate abstention all yield `abstain`; nothing here can manufacture
 *   an `allow` the composed gate did not grant. Each loader is
 *   bounded by `timeoutMs` (AbortSignal fired on timeout, late
 *   settlement swallowed), and loader error messages are never read.
 * - Counts-only ops alerting, exactly one alert path per evaluation:
 *   integrity/quarantine/provider/loader failures alert immediately
 *   (lib/ops-alerting.server.ts rag-gate rejection, reason codes and
 *   counts only), quality mismatches alert only as a spike, benign
 *   abstentions (empty/no citations/invalid request) and allows never
 *   alert. A throwing or hanging dispatcher never changes or delays
 *   the decision beyond the same timeout bound.
 *
 * Provider OFF is hard-required and checked before any loader runs:
 * this service performs no generation and makes no external AI call.
 * Gate 0 remains open, the real Level A count remains 0, a synthetic
 * manifest can never yield the official-verified badge, cited Level D
 * is always rejected by the gate, and no commercial/coverage claim is
 * made. Outputs carry counts and reason codes only — no answer/chunk
 * text, ids, citation strings or hashes.
 */

export type RagGateLoaderStatus =
  | 'loaded' | 'failed' | 'timeout' | 'malformed' | 'not_run';

export type RagGateServiceReasonCode =
  | RagAnswerGateReasonCode
  | 'SERVICE_MISCONFIGURED'
  | 'SERVICE_INTERNAL_FAILURE'
  | 'CHUNK_LOADER_FAILED'
  | 'CHUNK_LOADER_TIMEOUT'
  | 'CHUNK_LOADER_MALFORMED'
  | 'MANIFEST_LOADER_FAILED'
  | 'MANIFEST_LOADER_TIMEOUT'
  | 'MANIFEST_LOADER_MALFORMED';

export type RagGateAlertStatus =
  | 'not_required'
  | 'dispatched'
  | 'suppressed_cooldown'
  | 'no_send_provider_off'
  | 'below_spike_threshold'
  | 'failed';

export interface RagAnswerGateServiceResult
  extends Omit<RagAnswerGateResult, 'reasonCodes' | 'stages'> {
  stages: {
    provenance: {
      status: RagAnswerGateStage['status'];
      reasonCodes: RagGateServiceReasonCode[];
    };
    citation: RagAnswerGateStage;
    policy: RagAnswerGateStage;
  };
  reasonCodes: RagGateServiceReasonCode[];
  loaders: { manifest: RagGateLoaderStatus; chunks: RagGateLoaderStatus };
  alertStatus: RagGateAlertStatus;
}

export interface RagChunkLoaderArgs {
  /** Distinct cited chunk ids, first-citation order. Frozen copy. */
  chunkIds: readonly string[];
  language: RagLanguage;
  signal: AbortSignal;
}

export interface RagManifestLoaderArgs {
  signal: AbortSignal;
}

export interface RagAnswerGateServiceDeps {
  /** Authoritative chunk source; result must be an array of chunks. */
  loadChunks: (args: RagChunkLoaderArgs) => Promise<unknown>;
  /** Authoritative frozen-manifest source; result must be a record. */
  loadManifest: (args: RagManifestLoaderArgs) => Promise<unknown>;
  /** Coarse call-site label for alerts, e.g. 'rag-answer'. */
  operation?: string;
  /** Per-loader and alert-dispatch bound. Integer 1..30_000. */
  timeoutMs?: number;
  /** Injectable for tests; defaults to the provider-OFF local dispatcher. */
  alertDispatcher?: AlertDispatcher;
  /** Injectable for tests; defaults to a per-service spike tracker. */
  spikeTracker?: RagPolicyAbstainSpikeTracker;
  /** Injectable clock for spike-window tests. */
  now?: () => Date;
}

export interface RagAnswerGateService {
  evaluate(request: unknown): Promise<RagAnswerGateServiceResult>;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_CITATIONS = 100;
const MAX_LOADED_CHUNKS = 200;
const MAX_ANSWER_CHARS = 50_000;
const MAX_ID_CHARS = 256;
const MAX_MANIFEST_ENTRIES = 10_000;
const MAX_OPERATION_CHARS = 128;

/** Abstentions that are the gate working as designed: never alert. */
const BENIGN_CODES: ReadonlySet<string> = new Set([
  'ANSWER_ALLOWED',
  'EMPTY_ANSWER',
  'NO_RETRIEVED_CHUNKS',
  'NO_CITATIONS',
  'NO_GROUNDED_PASSAGE',
  'INVALID_INPUT',
]);

/**
 * Integrity, quarantine, provider and infrastructure failures alert
 * immediately (once, cooldown-deduped by the dispatcher) instead of
 * waiting for a quality spike. Everything else alertable goes through
 * the spike tracker.
 */
const IMMEDIATE_CODES: ReadonlySet<string> = new Set([
  'PROVIDER_NOT_OFF',
  'LEVEL_D_OR_QUARANTINED',
  'QUARANTINED_CHUNK',
  'CITED_CHUNK_NOT_RETRIEVED',
  'UNKNOWN_CASE_ID',
  'MANIFEST_INVALID',
  'DUPLICATE_MANIFEST_CASE_ID',
  'CANONICAL_HASH_MISMATCH',
  'CHUNK_OFFSET_MISMATCH',
  'PROVENANCE_IDENTITY_MISMATCH',
  'DUPLICATE_CHUNK_ID',
  'CHUNK_COUNT_EXCEEDED',
  'LEVEL_MISMATCH',
  'MALFORMED_CHUNK',
  'EMPTY_RETRIEVAL',
  'FABRICATED_PASSAGE',
  'PROMPT_INJECTION_IN_SOURCE',
  'TREATMENT_OVERCLAIM',
  'UNSUPPORTED_CITATION',
  'SERVICE_MISCONFIGURED',
  'SERVICE_INTERNAL_FAILURE',
  'CHUNK_LOADER_FAILED',
  'CHUNK_LOADER_TIMEOUT',
  'CHUNK_LOADER_MALFORMED',
  'MANIFEST_LOADER_FAILED',
  'MANIFEST_LOADER_TIMEOUT',
  'MANIFEST_LOADER_MALFORMED',
]);

/**
 * Map gate codes onto the ops-alerting allowlist where an exact
 * equivalent exists; service loader/misconfiguration codes are
 * allowlisted there directly and pass through distinctly, while any
 * other unmapped code buckets as UNCLASSIFIED inside ops-alerting.
 * Codes only — never ids or text.
 */
const ALERT_CODE_MAP: Readonly<Record<string, string>> = {
  LEVEL_D_OR_QUARANTINED: 'QUARANTINED_CHUNK',
  CITED_CHUNK_NOT_RETRIEVED: 'UNSUPPORTED_CITATION',
  UNKNOWN_CASE_ID: 'UNSUPPORTED_CITATION',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isLanguage(v: unknown): v is RagLanguage {
  return v === 'en' || v === 'pa' || v === 'hi';
}
function isExactId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_ID_CHARS &&
    v.trim() === v
  );
}

type LoaderOutcome =
  | { status: 'loaded'; value: unknown }
  | { status: 'failed' | 'timeout' };

/**
 * Run one loader under the timeout bound. Sync throws, rejections and
 * non-promise returns are all normalised; the loader's error value is
 * never inspected, and a late settlement after timeout is swallowed
 * so it cannot surface as an unhandled rejection.
 */
async function runLoader(
  invoke: (signal: AbortSignal) => unknown,
  timeoutMs: number,
): Promise<LoaderOutcome> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled: Promise<LoaderOutcome> = (async () => {
    try {
      return { status: 'loaded' as const, value: await invoke(controller.signal) };
    } catch {
      return { status: 'failed' as const };
    }
  })();
  const timedOut = new Promise<LoaderOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ status: 'timeout' });
    }, timeoutMs);
  });
  try {
    return await Promise.race([settled, timedOut]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

interface PendingResult {
  result: Omit<RagAnswerGateServiceResult, 'alertStatus'>;
  alert: 'none' | 'immediate' | 'spike';
}

export function createRagAnswerGateService(
  deps: RagAnswerGateServiceDeps,
): RagAnswerGateService {
  // Snapshot deps exactly once at creation: flipping getters cannot
  // swap loaders/dispatcher/tracker/clock between the configuration
  // check and their use, and bogus declarations (truthy-string or
  // NaN timeout, non-function loaders, malformed dispatcher/tracker/
  // clock) are misconfiguration, never silently honoured.
  const rawDeps: unknown = deps;
  let loadChunksDep: unknown;
  let loadManifestDep: unknown;
  let timeoutDep: unknown;
  let dispatcherDep: unknown;
  let spikeTrackerDep: unknown;
  let nowDep: unknown;
  let operationDep: unknown;
  let depsReadable = isRecord(rawDeps);
  if (depsReadable) {
    try {
      loadChunksDep = (rawDeps as Record<string, unknown>).loadChunks;
      loadManifestDep = (rawDeps as Record<string, unknown>).loadManifest;
      timeoutDep = (rawDeps as Record<string, unknown>).timeoutMs;
      dispatcherDep = (rawDeps as Record<string, unknown>).alertDispatcher;
      spikeTrackerDep = (rawDeps as Record<string, unknown>).spikeTracker;
      nowDep = (rawDeps as Record<string, unknown>).now;
      operationDep = (rawDeps as Record<string, unknown>).operation;
    } catch {
      depsReadable = false;
    }
  }
  const operation =
    typeof operationDep === 'string' &&
    operationDep.trim().length > 0 &&
    operationDep.length <= MAX_OPERATION_CHARS &&
    !/[\u0000-\u001f\u007f]/.test(operationDep)
      ? operationDep
      : 'rag-answer-gate';
  let spikeTracker: RagPolicyAbstainSpikeTracker | undefined;

  function config(): { timeoutMs: number } | null {
    if (!depsReadable) return null;
    if (typeof loadChunksDep !== 'function') return null;
    if (typeof loadManifestDep !== 'function') return null;
    if (
      dispatcherDep !== undefined &&
      (!isRecord(dispatcherDep) || typeof dispatcherDep.dispatch !== 'function')
    ) return null;
    if (
      spikeTrackerDep !== undefined &&
      (!isRecord(spikeTrackerDep) ||
        typeof spikeTrackerDep.recordDecision !== 'function')
    ) return null;
    if (nowDep !== undefined && typeof nowDep !== 'function') return null;
    const timeoutMs = timeoutDep ?? DEFAULT_TIMEOUT_MS;
    if (
      typeof timeoutMs !== 'number' ||
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > MAX_TIMEOUT_MS
    ) return null;
    return { timeoutMs };
  }

  function abstain(
    language: RagLanguage,
    reasonCodes: RagGateServiceReasonCode[],
    loaders: RagAnswerGateServiceResult['loaders'],
    citations: number,
  ): PendingResult {
    const codes = [...new Set(reasonCodes)];
    return {
      alert: classify(codes),
      result: Object.freeze({
        decision: 'abstain' as const,
        answerAllowed: false,
        language,
        abstentionMessage: RAG_ABSTENTION_MESSAGES[language],
        stages: Object.freeze({
          provenance: Object.freeze({
            status: 'failed' as const,
            reasonCodes: Object.freeze(codes) as RagGateServiceReasonCode[],
          }),
          citation: Object.freeze({ status: 'not_run' as const, reasonCodes: Object.freeze([]) as unknown as RagAnswerGateReasonCode[] }),
          policy: Object.freeze({ status: 'not_run' as const, reasonCodes: Object.freeze([]) as unknown as RagAnswerGateReasonCode[] }),
        }),
        reasonCodes: Object.freeze(codes) as RagGateServiceReasonCode[],
        counts: Object.freeze({
          citedChunks: 0, citations, boundChunks: 0, verifiedCitations: 0,
        }),
        loaders: Object.freeze(loaders),
        provider: 'off' as const,
        generationPerformed: false as const,
        translationVerified: false as const,
        gate0: 'open' as const,
        levelACount: 0 as const,
        officialVerifiedBadge: false as const,
        commercialClaimAllowed: false as const,
      }),
    };
  }

  function classify(codes: readonly string[]): PendingResult['alert'] {
    if (codes.some((code) => IMMEDIATE_CODES.has(code))) return 'immediate';
    if (codes.every((code) => BENIGN_CODES.has(code))) return 'none';
    return 'spike';
  }

  async function evaluateInner(request: unknown): Promise<PendingResult> {
    const notRun = { manifest: 'not_run', chunks: 'not_run' } as const;
    if (!isRecord(request)) {
      const cfg = config();
      return cfg
        ? abstain('en', ['INVALID_INPUT'], notRun, 0)
        : abstain('en', ['SERVICE_MISCONFIGURED'], notRun, 0);
    }
    // Snapshot the request synchronously, before any loader await:
    // caller mutation (or flipping getters) during the await cannot
    // change the answer/citations/marker requirement the gate sees.
    // Caller-supplied chunks/manifest/decision/verified declarations
    // are never read.
    const provider = request.provider;
    const rawLanguage = request.language;
    const answerText = request.answerText;
    const rawCitations = request.citations;
    const requireInlineMarkers = request.requireInlineMarkers;
    const language: RagLanguage = isLanguage(rawLanguage) ? rawLanguage : 'en';
    const citationCount = Array.isArray(rawCitations) ? rawCitations.length : 0;

    const cfg = config();
    if (!cfg) {
      return abstain(language, ['SERVICE_MISCONFIGURED'], notRun, citationCount);
    }
    // Provider OFF first: no loader runs for a generation-fed request.
    if (provider !== 'off') {
      return abstain(language, ['PROVIDER_NOT_OFF'], notRun, citationCount);
    }
    if (
      !isLanguage(rawLanguage) ||
      typeof answerText !== 'string' ||
      answerText.length > MAX_ANSWER_CHARS ||
      !Array.isArray(rawCitations) ||
      rawCitations.length > MAX_CITATIONS ||
      (requireInlineMarkers !== undefined &&
        typeof requireInlineMarkers !== 'boolean')
    ) {
      return abstain(language, ['INVALID_INPUT'], notRun, citationCount);
    }
    if (rawCitations.length === 0) {
      return abstain(language, ['NO_CITATIONS'], notRun, 0);
    }
    // Benign empty answer: abstain without running loaders (a loader
    // failure must not turn a benign abstention into an alert).
    if (!answerText.trim()) {
      return abstain(language, ['EMPTY_ANSWER'], notRun, citationCount);
    }
    const citations = rawCitations
      .slice()
      .map((citation) => (isRecord(citation) ? { ...citation } : citation));
    if (citations.length > MAX_CITATIONS) {
      return abstain(language, ['INVALID_INPUT'], notRun, citationCount);
    }
    const chunkIds: string[] = [];
    for (const citation of citations) {
      if (!isRecord(citation) || !isExactId(citation.chunkId)) {
        return abstain(language, ['INVALID_INPUT'], notRun, citationCount);
      }
      if (!chunkIds.includes(citation.chunkId)) chunkIds.push(citation.chunkId);
    }

    const loadChunks = loadChunksDep as RagAnswerGateServiceDeps['loadChunks'];
    const loadManifest = loadManifestDep as RagAnswerGateServiceDeps['loadManifest'];
    const [manifestOutcome, chunksOutcome] = await Promise.all([
      runLoader((signal) => loadManifest({ signal }), cfg.timeoutMs),
      runLoader(
        (signal) => loadChunks({
          chunkIds: Object.freeze([...chunkIds]),
          language: rawLanguage as RagLanguage,
          signal,
        }),
        cfg.timeoutMs,
      ),
    ]);

    const loaders: { manifest: RagGateLoaderStatus; chunks: RagGateLoaderStatus } = {
      manifest: manifestOutcome.status,
      chunks: chunksOutcome.status,
    };
    const loaderCodes: RagGateServiceReasonCode[] = [];
    if (manifestOutcome.status === 'failed') loaderCodes.push('MANIFEST_LOADER_FAILED');
    if (manifestOutcome.status === 'timeout') loaderCodes.push('MANIFEST_LOADER_TIMEOUT');
    if (chunksOutcome.status === 'failed') loaderCodes.push('CHUNK_LOADER_FAILED');
    if (chunksOutcome.status === 'timeout') loaderCodes.push('CHUNK_LOADER_TIMEOUT');

    let manifest: unknown;
    let chunks: unknown;
    if (manifestOutcome.status === 'loaded') {
      const loadedManifest = manifestOutcome.value;
      const loadedEntries = isRecord(loadedManifest)
        ? loadedManifest.entries
        : undefined;
      if (
        isRecord(loadedManifest) &&
        !(Array.isArray(loadedEntries) &&
          loadedEntries.length > MAX_MANIFEST_ENTRIES)
      ) {
        manifest = loadedManifest;
      } else {
        loaders.manifest = 'malformed';
        loaderCodes.unshift('MANIFEST_LOADER_MALFORMED');
      }
    }
    if (chunksOutcome.status === 'loaded') {
      if (Array.isArray(chunksOutcome.value) &&
          chunksOutcome.value.length <= MAX_LOADED_CHUNKS) {
        chunks = chunksOutcome.value;
      } else {
        loaders.chunks = 'malformed';
        loaderCodes.push('CHUNK_LOADER_MALFORMED');
      }
    }
    if (loaderCodes.length > 0) {
      // Deterministic order: manifest codes before chunk codes.
      const ordered = [
        ...loaderCodes.filter((code) => code.startsWith('MANIFEST_')),
        ...loaderCodes.filter((code) => code.startsWith('CHUNK_')),
      ];
      return abstain(language, ordered, loaders, citationCount);
    }

    // Caller-supplied chunks/manifest are deliberately not forwarded:
    // only loader output reaches the composed gate.
    const gate = evaluateRagAnswerGate({
      provider: 'off',
      manifest,
      language: rawLanguage,
      answerText,
      citations,
      chunks,
      ...(requireInlineMarkers !== undefined
        ? { requireInlineMarkers }
        : {}),
    });
    return {
      alert: gate.decision === 'allow' ? 'none' : classify(gate.reasonCodes),
      result: Object.freeze({
        ...gate,
        loaders: Object.freeze(loaders),
      }),
    };
  }

  async function dispatchAlert(
    pending: PendingResult,
    timeoutMs: number,
  ): Promise<RagGateAlertStatus> {
    if (pending.alert === 'none') return 'not_required';
    const codes = pending.result.reasonCodes.map(
      (code) => ALERT_CODE_MAP[code] ?? code,
    );
    const dispatcher = dispatcherDep as AlertDispatcher | undefined;
    const send: Promise<AlertDispatchResult | null> = (async () => {
      try {
        if (pending.alert === 'immediate') {
          return await alertOnRagGateRejection(
            { operation, reasonCodes: codes },
            dispatcher,
          );
        }
        if (!spikeTracker) {
          spikeTracker =
            (spikeTrackerDep as RagPolicyAbstainSpikeTracker | undefined) ??
            createRagPolicyAbstainSpikeTracker(resolveRagPolicySpikeConfig());
        }
        const nowFn = typeof nowDep === 'function'
          ? (nowDep as () => Date)
          : undefined;
        return await alertOnRagPolicyDecision(
          {
            decision: 'abstain',
            reasonCodes: codes,
            language: pending.result.language,
            operation,
          },
          { dispatcher, tracker: spikeTracker, now: nowFn?.() },
        );
      } catch {
        return null;
      }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bounded = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      const outcome = await Promise.race([send, bounded]);
      if (!outcome || !isRecord(outcome)) {
        return pending.alert === 'spike' ? 'below_spike_threshold' : 'failed';
      }
      // Read the status exactly once; bogus statuses are failures,
      // never dispatched/suppressed claims.
      const outcomeStatus: unknown = outcome.status;
      switch (outcomeStatus) {
        case 'recorded': return 'dispatched';
        case 'suppressed_cooldown': return 'suppressed_cooldown';
        case 'no_send_provider_off': return 'no_send_provider_off';
        default: return 'failed';
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  return {
    async evaluate(request: unknown): Promise<RagAnswerGateServiceResult> {
      let pending: PendingResult;
      try {
        pending = await evaluateInner(request);
      } catch {
        // Untrusted input (e.g. throwing getters) fails closed; the
        // error value is never inspected or echoed.
        const language: RagLanguage = 'en';
        pending = abstain(
          language,
          ['SERVICE_INTERNAL_FAILURE'],
          { manifest: 'not_run', chunks: 'not_run' },
          0,
        );
      }
      const timeoutMs = config()?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      let alertStatus: RagGateAlertStatus;
      try {
        alertStatus = await dispatchAlert(pending, timeoutMs);
      } catch {
        alertStatus = pending.alert === 'none' ? 'not_required' : 'failed';
      }
      return Object.freeze({ ...pending.result, alertStatus });
    },
  };
}

import {
  validateGroundedAnswer,
  type GroundedAnswerResult,
  type GroundedClaim,
  type GroundedPassage,
  type RagLanguage,
} from './rag-grounding';
import {
  verifyAnswerCitations,
  type CitationVerificationResult,
} from './rag-citation-verification';
import {
  decideRagAnswer,
  type RagAnswerDecision,
} from './rag-answer-policy';
import {
  alertOnRagGateRejection,
  alertOnRagPolicyDecision,
  type AlertDispatcher,
  type RagPolicyAbstainSpikeTracker,
} from './ops-alerting.server';

/**
 * Ops-alerting wrappers for the RAG grounding / citation-verification
 * gates and the answer/abstain policy gate (server-only).
 *
 * Audit finding: the gates are pure validators with no route call site
 * yet (external AI OFF, no corpus integrated, Level A 0), so there is
 * no live rejection path to wire — and alerting must not be baked
 * into the pure validators. These wrappers are the integration point
 * for the future RAG route: a rejected/refused gate outcome raises a
 * reason-code/count-only ops alert (lib/ops-alerting.server.ts,
 * provider OFF, local log sink or fail-closed no-send,
 * cooldown-deduped), while verified/grounded and abstain outcomes —
 * abstention is the gate working as designed — never alert.
 *
 * The policy wrapper is the single alert path for a policy decision:
 * decideRagAnswer already composes the citation/grounding gates, so
 * a caller must use decideRagAnswerWithAlerting INSTEAD OF stacking
 * the wrappers below on the same answer, or one refusal would
 * double-alert. Allow and benign abstentions never alert; critical
 * abstentions (fabricated/unsupported citation, cited Level D /
 * quarantined chunk, provider-not-off, ...) alert immediately once;
 * language-grounding/script and mismatch abstentions alert only as a
 * spike (see lib/ops-alerting.server.ts).
 *
 * Hostile options (throwing/flipping getters, bogus operation /
 * dispatcher / tracker / clock types, unknown keys) are
 * snapshotted by descriptor and default per-option, so they can
 * neither throw nor suppress an alert; malformed grounded input
 * is rejected and alerted, never thrown.
 *
 * Semantics are unchanged: the exact gate result object is returned
 * whether or not alerting succeeds, a throwing sink changes nothing,
 * and only allowlisted error codes reach the alert — never claim or
 * answer text, judgment text, passage/chunk/judgment ids, citation
 * strings, UIDs or emails. Quarantined (Level D) existence therefore
 * cannot leak through alerting either: a QUARANTINED_CHUNK code is
 * counted, its chunk id is dropped here.
 */

export interface RagGateAlertingOptions {
  /** Coarse call-site label for the alert, e.g. 'rag-answer'. */
  operation?: string;
  /** Injectable for tests; defaults to the provider-OFF local dispatcher. */
  alertDispatcher?: AlertDispatcher;
}

const OPERATION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

interface ParsedAlertingOptions {
  operation: string;
  alertDispatcher?: AlertDispatcher;
  spikeTracker?: RagPolicyAbstainSpikeTracker;
  now?: Date;
}

/** Capture a method once; a bogus/flipping/throwing member is absent. */
function captureMethod<T extends (...args: never[]) => unknown>(
  value: unknown,
  method: string,
): T | undefined {
  try {
    if (
      (typeof value !== 'object' || value === null) &&
      typeof value !== 'function'
    ) {
      return undefined;
    }
    const fn: unknown = (value as Record<string, unknown>)[method];
    if (typeof fn !== 'function') return undefined;
    return ((...args: never[]) => fn.apply(value, args)) as T;
  } catch {
    return undefined;
  }
}

/**
 * Snapshot alerting options by descriptor so hostile options can
 * neither throw nor suppress the alert: accessor properties are
 * never read (that option defaults, the rest still apply), a
 * bogus operation label defaults, a dispatcher/tracker without a
 * callable method is dropped to the provider-OFF default, an
 * invalid clock is dropped, and a non-record / non-plain /
 * unknown-or-symbol-key options value defaults entirely. The gate
 * result/decision is preserved exactly either way.
 */
function parseAlertingOptions(
  options: unknown,
  allowedKeys: readonly string[],
  defaultOperation: string,
): ParsedAlertingOptions {
  const parsed: ParsedAlertingOptions = { operation: defaultOperation };
  try {
    if (options === undefined) return parsed;
    if (typeof options !== 'object' || options === null || Array.isArray(options)) {
      return parsed;
    }
    const proto: unknown = Object.getPrototypeOf(options);
    if (proto !== Object.prototype && proto !== null) return parsed;
    if (Object.getOwnPropertySymbols(options).length > 0) return parsed;
    const descriptors = Object.getOwnPropertyDescriptors(options);
    if (Object.keys(descriptors).some((key) => !allowedKeys.includes(key))) {
      return parsed;
    }
    const read = (key: string): unknown => {
      const descriptor = descriptors[key];
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        return undefined;
      }
      return descriptor.value;
    };
    const operation = read('operation');
    if (typeof operation === 'string' && OPERATION_RE.test(operation)) {
      parsed.operation = operation;
    }
    const dispatch = captureMethod<AlertDispatcher['dispatch']>(
      read('alertDispatcher'),
      'dispatch',
    );
    if (dispatch) parsed.alertDispatcher = { dispatch };
    const recordDecision = captureMethod<
      RagPolicyAbstainSpikeTracker['recordDecision']
    >(read('spikeTracker'), 'recordDecision');
    if (recordDecision) parsed.spikeTracker = { recordDecision };
    const now = read('now');
    if (now instanceof Date) {
      try {
        const ms = now.getTime();
        if (Number.isFinite(ms)) parsed.now = new Date(ms);
      } catch {
        // Invalid/hostile clock: dropped, alerting uses its default.
      }
    }
    return parsed;
  } catch {
    return { operation: defaultOperation };
  }
}

export async function verifyAnswerCitationsWithAlerting(
  input: unknown,
  options?: RagGateAlertingOptions
): Promise<CitationVerificationResult> {
  const result = verifyAnswerCitations(input);
  if (result.status === 'refused') {
    const parsed = parseAlertingOptions(
      options,
      ['operation', 'alertDispatcher'],
      'rag-citation-verification',
    );
    try {
      await alertOnRagGateRejection(
        {
          operation: parsed.operation,
          // Codes only: chunkId is deliberately dropped, and the
          // underlying grounding code is counted alongside its wrapper.
          reasonCodes: result.errors.flatMap((error) =>
            error.groundingCode ? [error.code, error.groundingCode] : [error.code]
          ),
        },
        parsed.alertDispatcher
      );
    } catch {
      // Alerting must never change the refusal.
    }
  }
  return result;
}

export async function validateGroundedAnswerWithAlerting(
  input: {
    language: RagLanguage;
    passages: GroundedPassage[];
    claims: GroundedClaim[];
  },
  options?: RagGateAlertingOptions
): Promise<GroundedAnswerResult> {
  // The pure validator assumes a record; malformed input (or a
  // hostile getter inside it) is a rejection here, never a throw,
  // matching the citation/policy wrappers' unknown-input contract.
  let result: GroundedAnswerResult;
  try {
    result =
      typeof input === 'object' && input !== null && !Array.isArray(input)
        ? validateGroundedAnswer(input)
        : { status: 'rejected', errors: [{ code: 'INVALID_INPUT' }], resolvedCitations: [] };
  } catch {
    result = {
      status: 'rejected',
      errors: [{ code: 'INVALID_INPUT' }],
      resolvedCitations: [],
    };
  }
  if (result.status === 'rejected') {
    const parsed = parseAlertingOptions(
      options,
      ['operation', 'alertDispatcher'],
      'rag-grounding',
    );
    try {
      await alertOnRagGateRejection(
        {
          operation: parsed.operation,
          // Codes only: passageId is deliberately dropped.
          reasonCodes: result.errors.map((error) => error.code),
        },
        parsed.alertDispatcher
      );
    } catch {
      // Alerting must never change the rejection.
    }
  }
  return result;
}

export interface RagPolicyAlertingOptions extends RagGateAlertingOptions {
  /** Injectable for tests; defaults to the shared env-configured tracker. */
  spikeTracker?: RagPolicyAbstainSpikeTracker;
  /** Injectable clock for spike-window tests. */
  now?: Date;
}

export async function decideRagAnswerWithAlerting(
  input: unknown,
  options?: RagPolicyAlertingOptions
): Promise<RagAnswerDecision> {
  const decision = decideRagAnswer(input);
  const parsed = parseAlertingOptions(
    options,
    ['operation', 'alertDispatcher', 'spikeTracker', 'now'],
    'rag-answer-policy',
  );
  try {
    await alertOnRagPolicyDecision(
      {
        decision: decision.decision,
        // Codes/language only: the decision carries no chunk/answer
        // text, ids or citation strings, and none are added here.
        reasonCodes: decision.reasonCodes,
        language: decision.language,
        operation: parsed.operation,
      },
      {
        dispatcher: parsed.alertDispatcher,
        tracker: parsed.spikeTracker,
        now: parsed.now,
      }
    );
  } catch {
    // Alerting must never change the decision.
  }
  return decision;
}

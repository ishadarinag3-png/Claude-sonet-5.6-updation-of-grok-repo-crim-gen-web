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
  alertOnRagGateRejection,
  type AlertDispatcher,
} from './ops-alerting.server';

/**
 * Ops-alerting wrappers for the RAG grounding / citation-verification
 * gates (server-only).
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

export async function verifyAnswerCitationsWithAlerting(
  input: unknown,
  options?: RagGateAlertingOptions
): Promise<CitationVerificationResult> {
  const result = verifyAnswerCitations(input);
  if (result.status === 'refused') {
    try {
      await alertOnRagGateRejection(
        {
          operation: options?.operation ?? 'rag-citation-verification',
          // Codes only: chunkId is deliberately dropped, and the
          // underlying grounding code is counted alongside its wrapper.
          reasonCodes: result.errors.flatMap((error) =>
            error.groundingCode ? [error.code, error.groundingCode] : [error.code]
          ),
        },
        options?.alertDispatcher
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
  const result = validateGroundedAnswer(input);
  if (result.status === 'rejected') {
    try {
      await alertOnRagGateRejection(
        {
          operation: options?.operation ?? 'rag-grounding',
          // Codes only: passageId is deliberately dropped.
          reasonCodes: result.errors.map((error) => error.code),
        },
        options?.alertDispatcher
      );
    } catch {
      // Alerting must never change the rejection.
    }
  }
  return result;
}

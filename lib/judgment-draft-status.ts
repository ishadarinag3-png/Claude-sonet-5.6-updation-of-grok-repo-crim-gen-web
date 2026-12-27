/**
 * Slim draft-status predicate (perf5), moved verbatim from
 * lib/judgments-archive.ts so client surfaces can label a record without
 * statically importing the archive (and, through it, the phase07
 * precedent corpus) into First Load JS. lib/judgments-archive re-exports
 * it for existing importers.
 */
import type { JudgmentRecord } from './sample-judgments';

/** True when a record is a J-01 draft awaiting Sole-Owner legal verification. */
export function isDraftVerificationPending(j: Pick<JudgmentRecord, 'status' | 'isSample'>): boolean {
  // Own data properties with exact values only: prototype-carried or
  // accessor-carried declarations, and truthy/falsy non-boolean
  // isSample values, are not a draft declaration.
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return false;
  try {
    const proto = Object.getPrototypeOf(j);
    if (proto !== Object.prototype && proto !== null) return false;
    const status = Object.getOwnPropertyDescriptor(j, 'status');
    const isSample = Object.getOwnPropertyDescriptor(j, 'isSample');
    return !!status && 'value' in status && status.value === 'draft' &&
      !!isSample && 'value' in isSample && isSample.value === false;
  } catch { return false; }
}

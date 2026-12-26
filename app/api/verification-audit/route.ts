import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { ownerGate } from '@/lib/professional-gate.server';
import {
  GovernanceAuditError,
  withGovernanceAudit,
} from '@/lib/audit-wire.server';
import { AuditLogUnavailableError } from '@/lib/audit-log.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  AUDIT_MODULE_KEYS,
  VERIFICATION_AUDIT_POLICY,
  compilePrintableAuditReport,
  evaluateEditorialReviewDecision,
  listEditorialReviewQueue,
  runLegalVerificationAudit,
  type AuditModuleKey,
  type CompileAuditReportInput,
  type EditorialReviewDecisionInput,
} from '@/lib/verification-audit-queue';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

function governanceEntityId(body: Record<string, unknown>, fallback: string): string {
  for (const key of ['itemId', 'revisionId', 'targetId', 'id']) {
    const value = body[key];
    if (typeof value === 'string' && value.trim()) {
      const cleaned = value.trim().replace(/[^A-Za-z0-9._:-]+/g, '-').slice(0, 128);
      if (cleaned && !cleaned.includes('@')) return cleaned;
    }
  }
  return fallback;
}

/**
 * Governance actions run under the audit hash chain (fail-closed
 * preview): the evaluated result is released only after its chain
 * entry appends. Actor reference is a constant — ownerGate above
 * already verified the sole owner and recorded the gate entry with
 * the hashed uid; no token or email enters the chain here.
 */
async function auditedGovernance<T>(
  action: string,
  entityId: string,
  summary: string,
  work: () => T,
): Promise<{ result: T } | { denied: NextResponse }> {
  try {
    const { result } = await withGovernanceAudit(
      {
        actorRef: 'verified-sole-owner',
        action,
        entityType: 'contentRevision',
        entityId,
        summary,
      },
      work,
    );
    return { result };
  } catch (error) {
    if (
      error instanceof GovernanceAuditError ||
      error instanceof AuditLogUnavailableError
    ) {
      return {
        denied: NextResponse.json(
          {
            ok: false,
            error:
              'Governance audit log unavailable; action refused unaudited (fail-closed preview).',
            code: 'GOVERNANCE_AUDIT_UNAVAILABLE',
            approvalGranted: false,
          },
          { status: 503, headers: NO_STORE_HEADERS },
        ),
      };
    }
    // Unexpected failures also fail closed with a generic response;
    // internals/secrets never leak and no result is released unaudited.
    return {
      denied: NextResponse.json(
        {
          ok: false,
          error: 'Governance action unavailable; action refused (fail-closed preview).',
          code: 'GOVERNANCE_ACTION_UNAVAILABLE',
          approvalGranted: false,
        },
        { status: 503, headers: NO_STORE_HEADERS },
      ),
    };
  }
}

async function handleGET(request: NextRequest) {
  const denied = await ownerGate(request); if (denied) return denied;
  const { searchParams } = new URL(request.url);
  const rawModule = searchParams.get('module')?.trim() || 'all';

  if (
    rawModule !== 'all' &&
    !AUDIT_MODULE_KEYS.includes(rawModule as AuditModuleKey)
  ) {
    return NextResponse.json(
      {
        ok: false,
        // No raw echo of the caller-supplied filter (unbounded query).
        error: `Invalid module filter. Expected 'all' or one of: ${AUDIT_MODULE_KEYS.join(', ')}.`,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const moduleFilter = rawModule as AuditModuleKey | 'all';
  try {
    const report = runLegalVerificationAudit();
    const queue = listEditorialReviewQueue({ module: moduleFilter });

    return NextResponse.json(
      {
        ok: true,
        moduleFilter,
        report,
        queue,
        queueCount: queue.length,
        policy: VERIFICATION_AUDIT_POLICY,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Verification audit unavailable.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}

async function handlePOST(request: NextRequest) {
  const denied = await ownerGate(request); if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  // Bounded declared fields: the lib echoes moduleKey/targetStatus/
  // moduleFilter/recordId in its messages and result, so oversized
  // values are refused generically here (no raw echo) before any
  // governance evaluation runs.
  const boundedField = (key: string, max: number): boolean => {
    const value = body[key];
    return value === undefined || (typeof value === 'string' && value.length <= max);
  };
  const paragraphRefs = body.paragraphRefs;
  const boundedInput =
    boundedField('moduleKey', 64) &&
    boundedField('targetStatus', 64) &&
    boundedField('moduleFilter', 64) &&
    boundedField('recordId', 512) &&
    boundedField('reviewerId', 512) &&
    boundedField('sourceReference', 512) &&
    boundedField('officialSourceUrl', 600) &&
    boundedField('reviewedAt', 64) &&
    boundedField('recordType', 64) &&
    (paragraphRefs === undefined ||
      (Array.isArray(paragraphRefs) &&
        paragraphRefs.length <= 50 &&
        paragraphRefs.every((ref) => typeof ref === 'string' && ref.length <= 256)));
  if (!boundedInput) {
    return NextResponse.json(
      {
        ok: false,
        status: 422,
        error: 'Governance input fields exceed their maximum lengths.',
        violatedRules: ['Governance input fields exceed their maximum lengths.'],
        approvalGranted: false,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'evaluate_review') {
    const audited = await auditedGovernance(
      'governance.review.evaluate',
      governanceEntityId(body, 'editorial-review'),
      'Evaluated editorial review decision; approval not granted by evaluation',
      () =>
        evaluateEditorialReviewDecision(
          body as unknown as EditorialReviewDecisionInput
        ),
    );
    if ('denied' in audited) return audited.denied;
    const result = audited.result;
    if (!result.ok) {
      return NextResponse.json({ ...result, approvalGranted: false }, {
        status: result.status,
        headers: NO_STORE_HEADERS,
      });
    }
    return NextResponse.json({ ...result, approvalGranted: false }, { status: 200, headers: NO_STORE_HEADERS });
  }

  if (action === 'compile_audit_report') {
    const audited = await auditedGovernance(
      'governance.report.compile',
      governanceEntityId(body, 'audit-report'),
      'Compiled printable verification audit report',
      () =>
        compilePrintableAuditReport(
          body as unknown as CompileAuditReportInput
        ),
    );
    if ('denied' in audited) return audited.denied;
    const result = audited.result;
    if (!result.ok) {
      return NextResponse.json({ ...result, approvalGranted: false }, {
        status: result.status,
        headers: NO_STORE_HEADERS,
      });
    }
    return NextResponse.json({ ...result, approvalGranted: false }, { status: 200, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json(
    {
      ok: false,
      error: "Unsupported action. Expected 'evaluate_review' or 'compile_audit_report'.",
    },
    { status: 422, headers: NO_STORE_HEADERS }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: NextRequest) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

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
    throw error;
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
        error: `Invalid module filter '${rawModule}'. Expected 'all' or one of: ${AUDIT_MODULE_KEYS.join(', ')}.`,
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const moduleFilter = rawModule as AuditModuleKey | 'all';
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
      return NextResponse.json(result, {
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
      return NextResponse.json(result, {
        status: result.status,
        headers: NO_STORE_HEADERS,
      });
    }
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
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
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: NextRequest) {
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

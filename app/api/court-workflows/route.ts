import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { featureGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  COURT_WORKFLOWS_ALERTS_POLICY,
  COURT_WORKFLOWS_DISCLAIMER,
  DEFAULT_CITATION_ALERT_RULES,
  PUNJAB_COURT_WORKFLOWS,
  compileCourtWorkflowChecklist,
  evaluateCitationAlertRule,
  getPunjabCourtWorkflow,
  type AlertCadence,
  type AlertTargetType,
  type WorkflowLanguageMode,
} from '@/lib/court-workflows-alerts';
import type { LegalUpdateCourt } from '@/lib/punjab-legal-updates';
import type { OfflineStorageRecordType } from '@/lib/legal-verification';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

function parseLanguage(raw: unknown): WorkflowLanguageMode {
  if (raw === 'pa' || raw === 'hi' || raw === 'en-pa') return raw;
  return 'en';
}

async function handleGET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const workflowParam = (searchParams.get('workflow')?.trim() || '').slice(0, 120);
  const watchParam = (searchParams.get('watch')?.trim() || '').slice(0, 200);
  const language = parseLanguage(searchParams.get('lang'));

  const defaultAlertEvaluations = DEFAULT_CITATION_ALERT_RULES.map((rule) =>
    evaluateCitationAlertRule(rule)
  );

  const selectedWorkflow =
    (workflowParam ? getPunjabCourtWorkflow(workflowParam) : undefined) ??
    PUNJAB_COURT_WORKFLOWS[0];

  const watchEvaluation = watchParam
    ? evaluateCitationAlertRule({
        id: 'query-watch',
        targetType: 'statute',
        watchQuery: watchParam,
        cadence: 'immediate_demo',
      })
    : null;

  return NextResponse.json(
    {
      ok: true,
      policy: COURT_WORKFLOWS_ALERTS_POLICY,
      disclaimer: COURT_WORKFLOWS_DISCLAIMER,
      language,
      defaultAlertRules: DEFAULT_CITATION_ALERT_RULES,
      defaultAlertEvaluations,
      workflows: PUNJAB_COURT_WORKFLOWS,
      selectedWorkflow,
      watchEvaluation,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const denied = await featureGate(request, 'court.workflows'); if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'] },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'evaluate_alert') {
    const rawRule =
      body.rule && typeof body.rule === 'object'
        ? (body.rule as Record<string, unknown>)
        : body;

    const evaluation = evaluateCitationAlertRule({
      id: typeof rawRule.id === 'string' ? rawRule.id : 'custom-alert-rule',
      targetType: (typeof rawRule.targetType === 'string'
        ? rawRule.targetType
        : 'statute') as AlertTargetType,
      watchQuery: typeof rawRule.watchQuery === 'string' ? rawRule.watchQuery : '',
      courtFilter: (typeof rawRule.courtFilter === 'string'
        ? rawRule.courtFilter
        : 'all') as LegalUpdateCourt | 'all',
      cadence: (typeof rawRule.cadence === 'string'
        ? rawRule.cadence
        : 'daily') as AlertCadence,
      treatmentStatus:
        typeof rawRule.treatmentStatus === 'string'
          ? rawRule.treatmentStatus
          : typeof body.treatmentStatus === 'string'
            ? body.treatmentStatus
            : undefined,
      recordType: (rawRule.recordType ?? body.recordType) as
        | OfflineStorageRecordType
        | undefined,
      // Raw flag pass-through: Boolean('false') must not claim
      // encryption, and truthy strings are malformed in the lib.
      containsConfidentialClientData: (rawRule.containsConfidentialClientData ??
        body.containsConfidentialClientData) as boolean | undefined,
      containsConfidentialClientNotes: (rawRule.containsConfidentialClientNotes ??
        body.containsConfidentialClientNotes) as boolean | undefined,
      isEncrypted: (rawRule.isEncrypted ?? body.isEncrypted) as boolean | undefined,
      paidAiEnabled: (rawRule.paidAiEnabled ?? body.paidAiEnabled) as boolean | undefined,
      filingReady: (rawRule.filingReady ?? body.filingReady) as boolean | undefined,
    });

    if (!evaluation.ok) {
      return NextResponse.json(
        { ok: false, errors: evaluation.errors, policy: COURT_WORKFLOWS_ALERTS_POLICY },
        { status: evaluation.statusCode, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, policy: COURT_WORKFLOWS_ALERTS_POLICY, evaluation },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'compile_workflow') {
    const workflowId =
      typeof body.workflowId === 'string' ? body.workflowId : '';
    if (Array.isArray(body.checkedStepIds) && body.checkedStepIds.length > 200) {
      return NextResponse.json(
        { ok: false, errors: ['checkedStepIds is bounded to 200 entries.'], policy: COURT_WORKFLOWS_ALERTS_POLICY },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    const checkedStepIds = Array.isArray(body.checkedStepIds)
      ? body.checkedStepIds.filter((s): s is string => typeof s === 'string')
      : [];

    const compiled = compileCourtWorkflowChecklist(workflowId, checkedStepIds, {
      language: parseLanguage(body.language),
      treatmentStatus:
        typeof body.treatmentStatus === 'string' ? body.treatmentStatus : undefined,
      recordType: body.recordType as OfflineStorageRecordType | undefined,
      containsConfidentialClientData: body.containsConfidentialClientData as
        | boolean
        | undefined,
      containsConfidentialClientNotes: body.containsConfidentialClientNotes as
        | boolean
        | undefined,
      isEncrypted: body.isEncrypted as boolean | undefined,
      paidAiEnabled: body.paidAiEnabled as boolean | undefined,
      filingReady: body.filingReady as boolean | undefined,
    });

    if (!compiled.ok) {
      return NextResponse.json(
        { ok: false, errors: compiled.errors, policy: COURT_WORKFLOWS_ALERTS_POLICY },
        { status: compiled.statusCode, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, policy: COURT_WORKFLOWS_ALERTS_POLICY, compiled },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      errors: [
        'Unsupported action. Expected "evaluate_alert" or "compile_workflow".',
      ],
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

import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { requireSoleOwner, ownerAuthorizationError } from '@/lib/ai-route-guard.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  JUDGMENT_SEARCH_DISCLAIMER,
  searchJudgments,
  validateJudgmentVerificationSubmission,
  type BenchStrengthKey,
  type CourtFacetKey,
} from '@/lib/judgment-search';
import type { EditorialStage } from '@/lib/legal-verification';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

const VALID_COURTS = new Set<string>(['all', 'supreme_court', 'phhc', 'district_sessions']);
const VALID_BENCHES = new Set<string>([
  'all',
  'single_bench',
  'division_bench',
  'full_constitution_bench',
  'unspecified',
]);

const VerificationSubmissionSchema = z.object({
  recordId: z.string().min(1),
  fromStage: z.enum(['draft', 'legal_review', 'verified']),
  toStage: z.enum(['draft', 'legal_review', 'verified']),
  actorIsSoleOwner: z.boolean().optional(),
  precedentTreatment: z.string().min(1),
  verification: z
    .object({
      officialSourceUrl: z.string(),
      documentVerified: z.boolean(),
      caseIdentityVerified: z.boolean(),
      relevantParagraphsVerified: z.boolean(),
      subsequentTreatmentChecked: z.boolean(),
      verifiedParagraphRefs: z.array(z.string()),
      reviewerId: z.string(),
      reviewedAt: z.string(),
    })
    .optional(),
  precedentRelationships: z
    .array(
      z.object({
        citingCaseId: z.string(),
        targetCaseId: z.string(),
        relationshipType: z.enum([
          'positively_verified_with_evidence',
          'distinguished',
          'doubted',
          'overruled_in_part',
          'overruled',
        ]),
        sourceReference: z.string(),
        paragraphOrExcerptRef: z.string(),
        verificationRecordId: z.string(),
        reviewerId: z.string(),
        reviewedAt: z.string(),
      })
    )
    .default([]),
});

async function handleGET(request: Request) {
  if (isKillSwitchActive('judgmentSearch')) {
    return NextResponse.json(
      { ok: false, code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q') ?? undefined;
  const courtRaw = searchParams.get('court') ?? 'all';
  const benchRaw = searchParams.get('bench') ?? 'all';
  const yearFromRaw = searchParams.get('yearFrom');
  const yearToRaw = searchParams.get('yearTo');
  const statute = searchParams.get('statute') ?? undefined;
  const treatment = searchParams.get('treatment') ?? undefined;
  const editorialStage = (searchParams.get('editorialStage') ?? undefined) as
    | EditorialStage
    | 'all'
    | undefined;

  if (!VALID_COURTS.has(courtRaw)) {
    return NextResponse.json(
      { ok: false, error: `Unsupported court facet "${courtRaw}".` },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!VALID_BENCHES.has(benchRaw)) {
    return NextResponse.json(
      { ok: false, error: `Unsupported bench facet "${benchRaw}".` },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const yearFrom = yearFromRaw ? Number(yearFromRaw) : undefined;
  const yearTo = yearToRaw ? Number(yearToRaw) : undefined;
  if (
    (yearFromRaw && (!Number.isInteger(yearFrom) || (yearFrom as number) < 1950)) ||
    (yearToRaw && (!Number.isInteger(yearTo) || (yearTo as number) < 1950))
  ) {
    return NextResponse.json(
      { ok: false, error: 'yearFrom and yearTo must be valid integer years >= 1950.' },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const result = searchJudgments({
    q,
    court: courtRaw as CourtFacetKey | 'all',
    bench: benchRaw as BenchStrengthKey | 'all',
    yearFrom,
    yearTo,
    statute,
    treatment,
    editorialStage,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        storagePolicy: result.storagePolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ...result,
      disclaimer: JUDGMENT_SEARCH_DISCLAIMER,
      verificationPolicy: {
        goodLawForbidden: true,
        officialUrlAloneInsufficient: true,
        fourPartVerificationRequired: true,
        soleOwnerApprovalRequired: true,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

async function handlePOST(request: Request) {
  let body: unknown;
  try {
    body = await readJsonObject(request);
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsed = VerificationSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Validation failed for judgment verification submission.',
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // First validate the proposed transition. This is a dry-run, not approval.
  const proposed = { ...parsed.data, actorIsSoleOwner: true };
  let verdict = validateJudgmentVerificationSubmission(proposed);
  if (verdict.ok && (proposed.toStage === 'verified' || proposed.fromStage === 'verified' || verdict.isPositivelyVerified)) {
    try {
      await requireSoleOwner(request);
    } catch (error) {
      return ownerAuthorizationError(error);
    }
  }
  if (proposed.toStage !== 'verified' && !verdict.isPositivelyVerified) {
    verdict = validateJudgmentVerificationSubmission({ ...proposed, actorIsSoleOwner: false });
  }
  return NextResponse.json(
    {
      ...verdict,
      stagingOnly: true,
      approvalGranted: false,
      recordId: parsed.data.recordId,
      goodLawForbidden: true,
      officialUrlAloneInsufficient: true,
    },
    {
      status: verdict.ok ? 200 : 422,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: Request) {
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: Request) {
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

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
import {
  EDITORIAL_STAGES,
  PRECEDENT_TREATMENT_STATUSES,
  type EditorialStage,
} from '@/lib/legal-verification';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

const VALID_COURTS = new Set<string>(['all', 'supreme_court', 'phhc', 'district_sessions']);
const VALID_BENCHES = new Set<string>([
  'all',
  'single_bench',
  'division_bench',
  'full_constitution_bench',
  'unspecified',
]);

// Strict, bounded submission shape: unknown keys (approvalGranted,
// isOwner, ...) and unbounded strings/arrays are malformed, never
// stripped or evaluated.
const VerificationSubmissionSchema = z
  .object({
    recordId: z.string().min(1).max(128),
    fromStage: z.enum(['draft', 'legal_review', 'verified']),
    toStage: z.enum(['draft', 'legal_review', 'verified']),
    actorIsSoleOwner: z.boolean().optional(),
    precedentTreatment: z.string().min(1).max(64),
    verification: z
      .object({
        officialSourceUrl: z.string().max(2048),
        documentVerified: z.boolean(),
        caseIdentityVerified: z.boolean(),
        relevantParagraphsVerified: z.boolean(),
        subsequentTreatmentChecked: z.boolean(),
        verifiedParagraphRefs: z.array(z.string().max(128)).max(50),
        reviewerId: z.string().max(128),
        reviewedAt: z.string().max(64),
      })
      .strict()
      .optional(),
    precedentRelationships: z
      .array(
        z
          .object({
            citingCaseId: z.string().max(128),
            targetCaseId: z.string().max(128),
            relationshipType: z.enum([
              'positively_verified_with_evidence',
              'distinguished',
              'doubted',
              'overruled_in_part',
              'overruled',
            ]),
            sourceReference: z.string().max(2048),
            paragraphOrExcerptRef: z.string().max(128),
            verificationRecordId: z.string().max(128),
            reviewerId: z.string().max(128),
            reviewedAt: z.string().max(64),
          })
          .strict()
      )
      .max(50)
      .default([]),
  })
  .strict();

const ALLOWED_GET_PARAMS: ReadonlySet<string> = new Set([
  'q',
  'court',
  'bench',
  'yearFrom',
  'yearTo',
  'statute',
  'treatment',
  'editorialStage',
]);
const MAX_QUERY_CHARS = 500;

function invalidQuery(error: string) {
  return NextResponse.json(
    { ok: false, error },
    { status: 422, headers: { 'Cache-Control': 'no-store' } }
  );
}

async function handleGET(request: Request) {
  if (isKillSwitchActive('judgmentSearch')) {
    return NextResponse.json(
      { ok: false, code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const { searchParams } = new URL(request.url);
  // Unknown or duplicated parameters fail closed generically: raw
  // parameter names/values are never echoed back.
  const seenParams = new Set<string>();
  for (const key of searchParams.keys()) {
    if (!ALLOWED_GET_PARAMS.has(key) || seenParams.has(key)) {
      return invalidQuery('Unsupported search parameter.');
    }
    seenParams.add(key);
  }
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
    return invalidQuery('Unsupported court facet.');
  }

  if (!VALID_BENCHES.has(benchRaw)) {
    return invalidQuery('Unsupported bench facet.');
  }

  if (
    (q !== undefined && q.length > MAX_QUERY_CHARS) ||
    (statute !== undefined && statute.length > MAX_QUERY_CHARS)
  ) {
    return invalidQuery('Search query is too long.');
  }
  if (
    treatment !== undefined &&
    treatment !== 'all' &&
    !(PRECEDENT_TREATMENT_STATUSES as readonly string[]).includes(treatment)
  ) {
    // Includes good_law: that classification is never available, and the
    // raw value is never echoed.
    return invalidQuery('Unsupported precedent treatment filter.');
  }
  if (
    editorialStage !== undefined &&
    editorialStage !== 'all' &&
    !(EDITORIAL_STAGES as readonly string[]).includes(editorialStage)
  ) {
    return invalidQuery('Unsupported editorial stage filter.');
  }

  // Strict four-digit years only: hex/exponent/whitespace forms that
  // Number() would coerce are malformed.
  const parseYear = (raw: string | null): number | undefined | null =>
    raw === null ? undefined : /^\d{4}$/.test(raw) ? Number(raw) : null;
  const yearFrom = parseYear(yearFromRaw);
  const yearTo = parseYear(yearToRaw);
  if (
    yearFrom === null ||
    yearTo === null ||
    (yearFrom !== undefined && (yearFrom < 1950 || yearFrom > 2100)) ||
    (yearTo !== undefined && (yearTo < 1950 || yearTo > 2100))
  ) {
    return invalidQuery('yearFrom and yearTo must be valid integer years >= 1950.');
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
  if (isKillSwitchActive('judgmentSearch')) {
    return NextResponse.json(
      { ok: false, code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  let body: unknown;
  try {
    body = await readJsonObject(request, 64 * 1024);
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
        // Bounded: unrecognised-key issues name caller-supplied keys and
        // oversized arrays yield an issue per element — never echo either
        // unbounded (daily-judgments/intake pattern).
        issues: parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`.slice(0, 200)),
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Owner authorisation precedes any evaluation of a verified-involved
  // submission (to/from verified, positively-verified treatment or
  // relationship): an anonymous caller gets 401 with no evaluation detail,
  // whether the proof is complete or not. This is a dry-run, not approval.
  const verifiedInvolved =
    parsed.data.toStage === 'verified' ||
    parsed.data.fromStage === 'verified' ||
    parsed.data.precedentTreatment === 'positively_verified_with_evidence' ||
    parsed.data.precedentRelationships.some(
      (rel) => rel.relationshipType === 'positively_verified_with_evidence'
    );
  if (verifiedInvolved) {
    try {
      await requireSoleOwner(request);
    } catch (error) {
      return ownerAuthorizationError(error);
    }
  }
  const verdict = validateJudgmentVerificationSubmission({
    ...parsed.data,
    actorIsSoleOwner: verifiedInvolved,
  });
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
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET(request));
}

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return NextResponse.json(
      { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

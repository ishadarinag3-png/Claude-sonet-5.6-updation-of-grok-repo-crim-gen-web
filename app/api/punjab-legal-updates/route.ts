import { NextResponse } from 'next/server';
import {
  evaluateLegalUpdatePublication,
  queryPunjabLegalUpdates,
  type LegalUpdatePublicationPayload,
} from '@/lib/punjab-legal-updates';
import { readJsonObject } from '@/lib/json-body.server';
import { isSoleOwnerRequest } from '@/lib/sole-owner.server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const result = queryPunjabLegalUpdates({
    q: searchParams.get('q') ?? undefined,
    court: searchParams.get('court') ?? undefined,
    topic: searchParams.get('topic') ?? undefined,
    editorialStage: searchParams.get('editorialStage') ?? undefined,
    statutoryMappingId: searchParams.get('statutoryMappingId') ?? undefined,
    caseId: searchParams.get('caseId') ?? undefined,
    treatment: searchParams.get('treatment') ?? undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        errors: result.errors,
        storagePolicy: result.storagePolicy,
        editorialPolicy: result.editorialPolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      items: result.items,
      totalCount: result.totalCount,
      facets: result.facets,
      storagePolicy: result.storagePolicy,
      editorialPolicy: result.editorialPolicy,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: Request) {
  let body: LegalUpdatePublicationPayload;
  try {
    body = (await readJsonObject(request)) as unknown as LegalUpdatePublicationPayload;
  } catch {
    return NextResponse.json(
      { ok: false, errors: ['Invalid JSON request body.'] },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const evaluation = evaluateLegalUpdatePublication({
    ...body,
    actorIsSoleOwner: Boolean(body.actorIsSoleOwner) && (await isSoleOwnerRequest(request)),
  });
  if (!evaluation.ok) {
    return NextResponse.json(
      {
        ok: false,
        errors: evaluation.errors,
        resultingStage: evaluation.resultingStage,
        storagePolicy: evaluation.storagePolicy,
      },
      { status: 422, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      resultingStage: evaluation.resultingStage,
      storagePolicy: evaluation.storagePolicy,
      editorialPolicy: {
        goodLawForbidden: true,
        officialUrlAloneInsufficient: true,
        soleOwnerRequiredForVerification: true,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

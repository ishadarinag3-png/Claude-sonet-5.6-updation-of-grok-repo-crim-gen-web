import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { featureGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  DIARY_COURT_FORUMS,
  SEEDED_DIARY_MATTERS,
  addPracticeTask,
  assertDiaryStorageSafety,
  createSyntheticDiaryMatter,
  recordMatterAdjournment,
  validateDiaryPersistenceRequest,
  type DiaryCourtForumId,
  type PracticeTaskCategory,
} from '@/lib/advocate-diary';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      storagePolicy: assertDiaryStorageSafety(),
      forums: DIARY_COURT_FORUMS,
      matters: SEEDED_DIARY_MATTERS,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const denied = await featureGate(request, 'advocate.diary'); if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, errors: ['Malformed JSON request body.'] },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Strictly block any attempt to persist confidential client notes to
  // unencrypted localStorage. Flags pass through raw: the lib treats
  // anything other than strict false as a confidential/persist
  // declaration and anything other than strict true as non-synthetic,
  // so truthy strings ('yes'/'false') fail closed instead of being
  // dropped by `=== true` coercion in this route.
  const persistenceCheck = validateDiaryPersistenceRequest({
    containsConfidentialClientData: body.containsConfidentialClientData as boolean | undefined,
    persistToUnencryptedLocalStorage: body.persistToUnencryptedLocalStorage as
      | boolean
      | undefined,
    syntheticPracticeRecord: body.syntheticPracticeRecord as boolean | undefined,
    recordType: body.recordType as 'client_note' | undefined,
  });
  if (!persistenceCheck.ok) {
    return NextResponse.json(
      { ok: false, errors: persistenceCheck.errors, storagePolicy: assertDiaryStorageSafety() },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Absent action keeps the legacy create_matter default; a present
  // non-string action is malformed and falls through to unsupported.
  const action =
    body.action === undefined
      ? 'create_matter'
      : typeof body.action === 'string'
        ? body.action
        : '';

  if (action === 'create_matter') {
    const result = createSyntheticDiaryMatter({
      caseRefPlaceholder: typeof body.caseRefPlaceholder === 'string' ? body.caseRefPlaceholder : '',
      caseTitle: typeof body.caseTitle === 'string' ? body.caseTitle : '',
      forumId: (typeof body.forumId === 'string' ? body.forumId : 'sangrur-sessions') as DiaryCourtForumId,
      stage: typeof body.stage === 'string' ? body.stage : '',
      nextHearingDate: typeof body.nextHearingDate === 'string' ? body.nextHearingDate : '',
      linkedStatutoryId: typeof body.linkedStatutoryId === 'string' ? body.linkedStatutoryId : '',
      practiceNote: typeof body.practiceNote === 'string' ? body.practiceNote : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(
      { ok: true, matter: result.matter, storagePolicy: assertDiaryStorageSafety() },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'record_adjournment') {
    const matterId = typeof body.matterId === 'string' ? body.matterId : '';
    const baseMatter = SEEDED_DIARY_MATTERS.find((m) => m.id === matterId);
    if (!baseMatter) {
      return NextResponse.json(
        { ok: false, errors: [`Unknown seeded practice matterId "${matterId.slice(0, 80)}".`] },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const result = recordMatterAdjournment(baseMatter, {
      previousDate: typeof body.previousDate === 'string' ? body.previousDate : baseMatter.nextHearingDate,
      nextDate: typeof body.nextDate === 'string' ? body.nextDate : '',
      courtDirection: typeof body.courtDirection === 'string' ? body.courtDirection : '',
      updatedStage: typeof body.updatedStage === 'string' ? body.updatedStage : baseMatter.stage,
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(
      { ok: true, matter: result.matter, storagePolicy: assertDiaryStorageSafety() },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'add_task') {
    const matterId = typeof body.matterId === 'string' ? body.matterId : '';
    const baseMatter = SEEDED_DIARY_MATTERS.find((m) => m.id === matterId);
    if (!baseMatter) {
      return NextResponse.json(
        { ok: false, errors: [`Unknown seeded practice matterId "${matterId.slice(0, 80)}".`] },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const result = addPracticeTask(baseMatter, {
      title: typeof body.title === 'string' ? body.title : '',
      dueDate: typeof body.dueDate === 'string' ? body.dueDate : '',
      category: (typeof body.category === 'string'
        ? body.category
        : 'limitation_reminder') as PracticeTaskCategory,
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 422, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(
      { ok: true, matter: result.matter, storagePolicy: assertDiaryStorageSafety() },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: false, errors: [`Unsupported diary action "${action.slice(0, 80)}".`] },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, () => handleGET());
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

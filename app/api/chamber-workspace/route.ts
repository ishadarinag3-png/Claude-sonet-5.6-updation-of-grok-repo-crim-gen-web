import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { featureGate } from '@/lib/professional-gate.server';
import { NextResponse } from 'next/server';
import {
  COMMERCIAL_SAFETY_POLICY,
  DEFAULT_COMMERCIAL_TIERS,
  SEEDED_CHAMBER_MEMBERS,
  SEEDED_CHAMBER_TASKS,
  SEEDED_RESEARCH_FOLDERS,
  compilePrintableResearchBrief,
  validateCommercialTierConfig,
  validateFolderStoragePolicy,
} from '@/lib/chamber-workspace';
import type { LanguageMode } from '@/lib/legal-data';
import type { OfflineStorageRecordType } from '@/lib/legal-verification';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

const VALID_LANGUAGES: readonly LanguageMode[] = ['en', 'pa', 'hi', 'bilingual'];
const VALID_STORAGE_TYPES: readonly OfflineStorageRecordType[] = [
  'public_bookmark',
  'folder_id',
  'ui_preference',
  'client_note',
  'case_file_note',
];

async function handleGET() {
  return NextResponse.json(
    {
      ok: true,
      policy: COMMERCIAL_SAFETY_POLICY,
      folders: SEEDED_RESEARCH_FOLDERS,
      chamberMembers: SEEDED_CHAMBER_MEMBERS,
      chamberTasks: SEEDED_CHAMBER_TASKS,
      tiers: DEFAULT_COMMERCIAL_TIERS,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(request)) as Record<string, unknown>;
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request payload.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'compile_brief') {
    const denied = await featureGate(request, 'chamber.workspace'); if (denied) return denied;
    if (body.filingReady === true) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Printable research briefs can never be marked filingReady: true. Independent advocate verification is mandatory.',
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const folderId = typeof body.folderId === 'string' ? body.folderId : '';
    const folder = SEEDED_RESEARCH_FOLDERS.find((f) => f.id === folderId);
    if (!folder) {
      return NextResponse.json(
        { ok: false, error: 'Requested research folder was not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const rawLang = typeof body.language === 'string' ? body.language : 'en';
    const language: LanguageMode = VALID_LANGUAGES.includes(rawLang as LanguageMode)
      ? (rawLang as LanguageMode)
      : 'en';
    const customPracticeNote =
      typeof body.customPracticeNote === 'string' ? body.customPracticeNote.slice(0, 1000) : undefined;

    const brief = compilePrintableResearchBrief(folder, { language, customPracticeNote });
    return NextResponse.json(
      {
        ok: true,
        policy: COMMERCIAL_SAFETY_POLICY,
        brief,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'validate_storage') {
    const rawType = typeof body.recordType === 'string' ? body.recordType : 'client_note';
    const recordType: OfflineStorageRecordType = VALID_STORAGE_TYPES.includes(
      rawType as OfflineStorageRecordType
    )
      ? (rawType as OfflineStorageRecordType)
      : 'client_note';
    const containsConfidentialClientData = Boolean(body.containsConfidentialClientData);
    const isEncrypted = Boolean(body.isEncrypted);

    const decision = validateFolderStoragePolicy({
      recordType,
      containsConfidentialClientData,
      isEncrypted,
    });

    if (!decision.allowed) {
      return NextResponse.json(
        {
          ok: false,
          allowed: false,
          reason: decision.reason,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        allowed: true,
        reason: decision.reason,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === 'validate_tier_config') {
    const config =
      body.config && typeof body.config === 'object' && !Array.isArray(body.config)
        ? (body.config as Record<string, unknown>)
        : {};

    const result = validateCommercialTierConfig(config);
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          errors: result.errors,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        tier: result.tier,
        policyNotice: result.policyNotice,
        policy: COMMERCIAL_SAFETY_POLICY,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      error: 'Unsupported action. Expected compile_brief, validate_storage, or validate_tier_config.',
    },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(request: Request) {
  return withApiRateLimit(request, {}, () => handleGET());
}

export async function POST(request: Request) {
  return withApiRateLimit(request, {}, () => handlePOST(request));
}

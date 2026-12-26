import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { featureGate } from '@/lib/professional-gate.server';
import { NextRequest, NextResponse } from 'next/server';
import {
  CATEGORY_LABELS,
  CONTRADICTION_CATEGORIES,
  FICTIONAL_CASE_DOSSIERS,
  PUNJABI_CRIMINAL_GLOSSARY,
  SEVERITY_LABELS,
  analyzeCaseContradictions,
  assertAnalysisStorageSafety,
  buildContradictionBriefExport,
  getDossierById,
  type ContradictionCategory,
  type ContradictionSeverity,
} from '@/lib/fir-evidence-analysis';
import { canPersistToUnencryptedLocalStorage } from '@/lib/legal-verification';
import { STATUTORY_MAPPINGS } from '@/lib/statutory-comparison';
import type { LanguageMode } from '@/lib/legal-data';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function handleGET() {
  const storagePolicy = assertAnalysisStorageSafety();
  const linkedMappingIds = new Set<string>();
  for (const dossier of FICTIONAL_CASE_DOSSIERS) {
    for (const d of dossier.baselineDiscrepancies) {
      for (const id of d.linkedStatutoryMappingIds) {
        linkedMappingIds.add(id);
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      unencryptedClientNotesAllowed: false,
      filingReadyAllowed: false,
      storagePolicy,
      categories: CONTRADICTION_CATEGORIES,
      categoryLabels: CATEGORY_LABELS,
      severityLabels: SEVERITY_LABELS,
      dossiers: FICTIONAL_CASE_DOSSIERS,
      glossary: PUNJABI_CRIMINAL_GLOSSARY,
      statutoryLinks: STATUTORY_MAPPINGS.filter((m) => linkedMappingIds.has(m.id)),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const denied = await featureGate(request, 'evidence.workbench'); if (denied) return denied;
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

  // Fail-closed declarations: present flags must be strict booleans
  // (truthy strings are declarations, never dropped by `=== true` or
  // inverted by `!== false`), present category/severity/language must
  // be valid (never downgraded to 'all'/'en'), and the echoed
  // dossierId is bounded before the lib sees it.
  if (
    (body.filingReady !== undefined && typeof body.filingReady !== 'boolean') ||
    (body.bypassVerification !== undefined &&
      typeof body.bypassVerification !== 'boolean') ||
    (body.persistToUnencryptedLocalStorage !== undefined &&
      typeof body.persistToUnencryptedLocalStorage !== 'boolean') ||
    (body.includeBriefExport !== undefined &&
      typeof body.includeBriefExport !== 'boolean') ||
    (body.category !== undefined &&
      body.category !== 'all' &&
      !(CONTRADICTION_CATEGORIES as readonly string[]).includes(body.category as string)) ||
    (body.severity !== undefined &&
      !(['all', 'high', 'medium', 'check'] as string[]).includes(body.severity as string)) ||
    (body.language !== undefined &&
      !(['en', 'pa', 'hi', 'bilingual'] as string[]).includes(body.language as string)) ||
    (body.dossierId !== undefined &&
      (typeof body.dossierId !== 'string' || body.dossierId.length > 128)) ||
    (body.customNote !== undefined && typeof body.customNote !== 'string')
  ) {
    return NextResponse.json(
      {
        ok: false,
        errors: [
          'Flags must be strict booleans; category, severity, language, dossierId and customNote must be valid and bounded.',
        ],
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Correction #6: Never allow filingReady: true or verification bypass
  if (body.filingReady === true || body.bypassVerification === true) {
    return NextResponse.json(
      {
        ok: false,
        errors: [
          'FIR/evidence contradiction summaries can never be marked filingReady: true or bypass advocate verification.',
        ],
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  // Correction #4: Block unencrypted localStorage persistence of confidential client/case-file notes
  if (body.persistToUnencryptedLocalStorage === true) {
    const verdict = canPersistToUnencryptedLocalStorage({
      recordType: 'case_file_note',
      containsConfidentialClientData: body.containsConfidentialClientData !== false,
      isEncrypted: false,
    });
    if (!verdict.allowed) {
      return NextResponse.json(
        {
          ok: false,
          errors: [verdict.reason],
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
  }

  const dossierId = typeof body.dossierId === 'string' ? body.dossierId.trim() : '';
  const dossier = getDossierById(dossierId);
  if (!dossier) {
    return NextResponse.json(
      {
        ok: false,
        errors: [`Unknown fictional training dossierId: "${dossierId}".`],
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }

  const rawCategory = typeof body.category === 'string' ? body.category : 'all';
  const category: ContradictionCategory | 'all' =
    (CONTRADICTION_CATEGORIES as readonly string[]).includes(rawCategory)
      ? (rawCategory as ContradictionCategory)
      : 'all';

  const rawSeverity = typeof body.severity === 'string' ? body.severity : 'all';
  const severity: ContradictionSeverity | 'all' =
    rawSeverity === 'high' || rawSeverity === 'medium' || rawSeverity === 'check'
      ? rawSeverity
      : 'all';

  const customNote = typeof body.customNote === 'string' ? body.customNote.slice(0, 600) : '';
  const language: LanguageMode =
    body.language === 'pa' || body.language === 'hi' || body.language === 'bilingual'
      ? body.language
      : 'en';

  const analysis = analyzeCaseContradictions(dossier, {
    category,
    severity,
    customNote,
  });

  const includeBriefExport = body.includeBriefExport !== false;
  const briefExport = includeBriefExport
    ? buildContradictionBriefExport(dossier, analysis, language)
    : undefined;

  return NextResponse.json(
    {
      ok: true,
      unencryptedClientNotesAllowed: false,
      filingReadyAllowed: false,
      dossier: {
        id: dossier.id,
        syntheticCaseFile: dossier.syntheticCaseFile,
        editorialStage: dossier.editorialStage,
        verificationStatus: dossier.verificationStatus,
      },
      analysis,
      ...(briefExport ? { briefExport } : {}),
    },
    { status: 200, headers: NO_STORE_HEADERS }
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

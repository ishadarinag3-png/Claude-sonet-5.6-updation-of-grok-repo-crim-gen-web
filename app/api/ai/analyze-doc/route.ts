import { withApiObservability } from '@/lib/api-observability.server';
import { NextRequest } from 'next/server';
import {
  getGeminiClient,
  formatGeminiError,
  alertOnAiRouteProviderFailure,
  requireAiProviderText,
} from '@/lib/gemini';
import {
  acquireAiQuotaLease,
  guardErrorToResponse,
  jsonNoStore,
  readBoundedRequestBytes,
  requireAiEntitlement,
  reserveAiRouteUsage,
  requireVerifiedAiCaller,
  runAiWorkWithTimeout,
  type AiUsageHandle,
  type QuotaLease,
} from '@/lib/ai-route-guard.server';
import { MAX_AI_UPLOAD_BYTES, validateAiUpload } from '@/lib/ai-upload-security.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

const MAX_MULTIPART_REQUEST_BYTES = 13 * 1024 * 1024;

const ANALYZE_DOC_QUOTA = {
  routeKey: 'ai:analyze-doc',
  maxRequestsPerWindow: 6,
  windowMs: 60_000,
  maxConcurrentPerUser: 1,
  timeoutMs: 60_000,
};

async function handlePOST(req: NextRequest) {
  let lease: QuotaLease | null = null;
  let usage: AiUsageHandle | null = null;
  try {
    // Upload kill switch first: no auth, quota or upload bytes are
    // consumed while killed (invalid kill value also kills).
    if (isKillSwitchActive('uploads')) {
      return jsonNoStore(
        { error: 'Document uploads are temporarily disabled.', code: 'UPLOADS_DISABLED' },
        { status: 503 }
      );
    }
    const caller = await requireVerifiedAiCaller(req);
    const entitlement = await requireAiEntitlement(caller, 'ai.analyze_doc');
    lease = acquireAiQuotaLease(caller, ANALYZE_DOC_QUOTA);

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return jsonNoStore(
        { error: 'Expected multipart/form-data document upload.' },
        { status: 400 }
      );
    }

    const rawBytes = await readBoundedRequestBytes(req, MAX_MULTIPART_REQUEST_BYTES);
    const boundedRequest = new Request(req.url, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: Buffer.from(rawBytes),
    });

    let formData: FormData;
    try {
      formData = await boundedRequest.formData();
    } catch {
      // Malformed multipart is a client error, never a provider 500.
      return jsonNoStore(
        { error: 'Malformed multipart/form-data request body.' },
        { status: 400 }
      );
    }
    const file = formData.get('file');
    // Text fields must actually be text: a File part coerced via
    // String() ('[object File]') must never reach the provider, and a
    // present-but-invalid lens/language is refused instead of being
    // downgraded to case-audit/en.
    const textField = (name: string): string | null => {
      const value = formData.get(name);
      return value === null ? '' : typeof value === 'string' ? value : null;
    };
    const promptRaw = textField('prompt');
    const lensRaw = textField('lens');
    const languageRaw = textField('language');
    if (promptRaw === null) {
      return jsonNoStore({ error: 'prompt must be a text field.' }, { status: 400 });
    }
    const promptInput = promptRaw.trim().slice(0, 2000);
    const lens = (lensRaw ?? '').trim() || 'case-audit';
    if (
      lensRaw === null ||
      !['case-audit', 'judgment-headnote', 'cross-exam', 'custom'].includes(lens)
    ) {
      return jsonNoStore(
        { error: 'lens must be one of case-audit, judgment-headnote, cross-exam, custom.' },
        { status: 400 }
      );
    }
    const language = (languageRaw ?? '').trim() || 'en';
    if (
      languageRaw === null ||
      !['en', 'pa', 'hi', 'bilingual'].includes(language)
    ) {
      return jsonNoStore(
        { error: 'language must be one of en, pa, hi, bilingual.' },
        { status: 400 }
      );
    }

    if (!(file instanceof File)) {
      return jsonNoStore(
        { error: 'Please upload a PDF, DOCX, XLSX, PPTX, or TXT legal document.' },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_AI_UPLOAD_BYTES) {
      return jsonNoStore(
        { error: 'File must be non-empty and under 12 MB.', code: 'AI_UPLOAD_TOO_LARGE' },
        { status: 413 }
      );
    }

    // Magic-byte/MIME/extension agreement, size, PII scan and explicit
    // external-AI consent + no-confidential-PII attestation all fail closed
    // BEFORE usage reservation or any external AI call.
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateAiUpload({
      bytes: fileBytes,
      fileName: file.name.slice(0, 128),
      declaredMime: file.type,
      prompt: promptInput,
      externalAiConsent: String(formData.get('externalAiConsent') || ''),
      piiAttestation: String(formData.get('piiAttestation') || ''),
    });
    if (!validation.ok) {
      return jsonNoStore(
        { error: validation.error, code: validation.code },
        { status: validation.status }
      );
    }
    const resolvedMime = validation.mimeType;

    usage = await reserveAiRouteUsage(req, caller, entitlement, 'ai.analyze_doc');
    const base64Data = Buffer.from(fileBytes).toString('base64');

    const lensInstruction: Record<string, string> = {
      'case-audit':
        'Extract structured case metadata (FIR/Case No., Court, Parties, Dates, Sections invoked), check transitional BNS/BNSS/BSA vs IPC/CrPC/IEA applicability if dates appear, identify procedural compliance gaps, and list practical next steps.',
      'judgment-headnote':
        'Extract strictly from the uploaded judgment: Case Title, Citation (only if explicitly printed), Court & Bench, Decision Date, Statutes Considered, Ratio Decidendi / Headnote, and Practical Takeaways for Punjab Trial Advocates.',
      'cross-exam':
        'Identify chronological inconsistencies, missing links, documentary gaps, and draft structured, court-ready cross-examination topics strictly grounded in the uploaded file.',
      custom: 'Answer the user’s specific question strictly grounded in the uploaded file.',
    };

    const langDirective =
      language === 'pa'
        ? 'Present headings and key findings in Punjabi (Gurmukhi) alongside exact English legal terms/sections.'
        : language === 'hi'
          ? 'Present headings and key findings in Hindi (Devanagari) alongside exact English legal terms/sections.'
          : language === 'bilingual'
            ? 'Provide authoritative English analysis followed by a concise Punjabi (Gurmukhi) chamber summary.'
            : 'Provide clear, authoritative Indian legal English.';

    const combinedPrompt = `${lensInstruction[lens] || lensInstruction['case-audit']}

${langDirective}

STRICT GROUNDING RULE:
- Base EVERY extracted fact, date, section number, and citation strictly on the uploaded file.
- If a detail (e.g., citation, date, signature, FSL report) is NOT present in the uploaded file, explicitly state "Not stated in uploaded document" rather than guessing or fabricating.

User Specific Instruction / Question:
${promptInput || 'Provide a comprehensive structured legal analysis and procedural checklist.'}`;

    const ai = getGeminiClient();
    const response = await runAiWorkWithTimeout(
      { lease, timeoutMs: ANALYZE_DOC_QUOTA.timeoutMs, label: 'Document analysis', clientSignal: req.signal, usage },
      (signal) => ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: resolvedMime,
                data: base64Data,
              },
            },
            {
              text: combinedPrompt,
            },
          ],
        },
        config: { abortSignal: signal },
      })
    );

    // Missing/whitespace-only provider text is a 502 provider
    // failure (alerted), never an HTTP 200 pseudo-analysis. Usage
    // was already committed inside runAiWorkWithTimeout and stands.
    const providerText = await requireAiProviderText({
      text: response.text,
      operation: 'ai-analyze-doc',
      method: req.method,
      pathname: '/api/ai/analyze-doc',
      error: 'The AI provider returned no analysis for this file. Please try again.',
    });
    if (!providerText.ok) {
      return jsonNoStore(
        { error: providerText.error, code: providerText.code },
        { status: providerText.status }
      );
    }

    return jsonNoStore({
      fileName: file.name.slice(0, 128),
      mimeType: resolvedMime,
      fileSizeBytes: file.size,
      modelUsed: 'gemini-4-hydrogen',
      analysis: providerText.text,
    });
  } catch (error: unknown) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    const guardResp = guardErrorToResponse(error);
    if (guardResp) {
      // Provider time-budget timeouts alert here (claiming the generic
      // 5xx slot); expected OFF/auth/quota guard outcomes stay silent.
      await alertOnAiRouteProviderFailure(error, {
        operation: 'ai-analyze-doc', method: req.method, pathname: '/api/ai/analyze-doc', status: guardResp.status,
      });
      return guardResp;
    }
    const formatted = formatGeminiError(error);
    // Reason-coded provider alert: the 403/429/404 mappings are
    // invisible to the generic 5xx alert; 500 claims its slot.
    await alertOnAiRouteProviderFailure(error, {
      operation: 'ai-analyze-doc', method: req.method, pathname: '/api/ai/analyze-doc', status: formatted.status,
    });
    return jsonNoStore({ error: formatted.message }, { status: formatted.status });
  } finally {
    lease?.release();
  }
}

// Observability wiring: request ID + coarse completion log, provider OFF.
export async function POST(req: NextRequest) {
  if (req.method !== 'POST') {
    return jsonNoStore(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { Allow: 'POST' } }
    );
  }
  return withApiObservability(req, () => handlePOST(req));
}

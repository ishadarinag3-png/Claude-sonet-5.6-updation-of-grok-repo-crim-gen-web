import { withApiObservability } from '@/lib/api-observability.server';
import { NextRequest } from 'next/server';
import { ImageTask, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import {
  getGeminiClient,
  getGeminiBetaImageClient,
  formatGeminiError,
  alertOnAiRouteProviderFailure,
  alertOnAiEmptyProviderResponse,
} from '@/lib/gemini';
import {
  acquireAiQuotaLease,
  assertJsonContentType,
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
import { sanitizeAiSvg } from '@/lib/ai-upload-security.server';

const MAX_JSON_BODY_BYTES = 16 * 1024;

const DIAGRAM_QUOTA = {
  routeKey: 'ai:diagram-layers',
  maxRequestsPerWindow: 6,
  windowMs: 60_000,
  maxConcurrentPerUser: 1,
  timeoutMs: 60_000,
};

const diagramSchema = z.object({
  prompt: z.string().min(5).max(1200),
  engine: z.enum(['standard-svg', 'nano-banana-3']).default('standard-svg'),
});

async function handlePOST(req: NextRequest) {
  let lease: QuotaLease | null = null;
  let usage: AiUsageHandle | null = null;
  try {
    const caller = await requireVerifiedAiCaller(req);
    const entitlement = await requireAiEntitlement(caller, 'ai.diagram');
    lease = acquireAiQuotaLease(caller, DIAGRAM_QUOTA);

    assertJsonContentType(req);
    const rawBytes = await readBoundedRequestBytes(req, MAX_JSON_BODY_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(rawBytes).toString('utf8'));
    } catch {
      return jsonNoStore({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const parsed = diagramSchema.safeParse(body);
    if (!parsed.success) {
      return jsonNoStore(
        { error: 'Please describe the legal procedural diagram to generate (5–1200 characters).' },
        { status: 400 }
      );
    }

    const { prompt, engine } = parsed.data;
    usage = await reserveAiRouteUsage(req, caller, entitlement, 'ai.diagram');

    if (engine === 'nano-banana-3') {
      const imageBetaAi = getGeminiBetaImageClient();
      const response = await runAiWorkWithTimeout(
        { lease, timeoutMs: DIAGRAM_QUOTA.timeoutMs, label: 'Nano Banana 3 SVG layering', clientSignal: req.signal, usage },
        (signal) => imageBetaAi.models.generateContent({
          model: 'gemini-nano-banana-3',
          contents: {
            parts: [
              {
                text: `Create a clean, authoritative Roman-legal editorial layered vector SVG diagram (colors: Marble Ivory #F8F4EA background, Imperial Burgundy #782C3C accent, Imperial Navy #17263D headings, Antique Gold #D6B477 connectors, Dark Ink #202124 labels) for Indian Criminal Law education: ${prompt}. Organize distinct <g> layers for Background, Connectors, Stage Boxes, and Text Labels.`,
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            imageConfig: {
              task: ImageTask.SVG_LAYERING,
            },
            abortSignal: signal,
          },
        })
      );

      let svgMarkup = '';
      let previewDataUrl = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? '';
          if (mime === 'image/svg+xml') {
            svgMarkup = Buffer.from(part.inlineData.data, 'base64').toString('utf-8');
          } else if (['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
            previewDataUrl = `data:${mime};base64,${part.inlineData.data}`;
          }
        }
      }

      if (!svgMarkup) {
        await alertOnAiEmptyProviderResponse({
          operation: 'ai-diagram', method: req.method, pathname: '/api/ai/diagram-layers', status: 502,
        });
        return jsonNoStore(
          { error: 'Nano Banana 3 did not return an SVG layer payload. Try Standard SVG Layer mode.' },
          { status: 502 }
        );
      }

      const sanitized = sanitizeAiSvg(svgMarkup);
      if (!sanitized.ok) {
        return jsonNoStore({ error: sanitized.error, code: sanitized.code }, { status: sanitized.status });
      }
      return jsonNoStore({
        svg: sanitized.svg,
        previewDataUrl: previewDataUrl || null,
        engineUsed: 'gemini-nano-banana-3',
      });
    }

    const ai = getGeminiClient();
    const svgPrompt = `Generate ONLY valid, clean, standalone SVG markup with viewBox="0 0 960 540" (no markdown fences, no commentary) illustrating this Indian Criminal Law procedural diagram:
"${prompt}"

Strict Structural Requirements for Interactive Layer Editing:
1. Root <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">.
2. Include EXACTLY 4 top-level <g> layers with clear id and data-layer-name attributes:
   - <g id="layer-backdrop" data-layer-name="Archival Canvas & Border"> (Marble Ivory #F8F4EA fill, subtle Travertine #DAD1C1 border frame)
   - <g id="layer-connectors" data-layer-name="Procedural Flow Arrows"> (Clean orthogonal lines & arrowheads in #B48A47 Antique Gold or #782C3C)
   - <g id="layer-nodes" data-layer-name="Court & Stage Cards"> (Rounded rectangles in #FFFFFF with #DAD1C1 stroke and #17263D / #782C3C header strips)
   - <g id="layer-labels" data-layer-name="Statutory & Stage Text"> (Crisp editable <text> elements with readable font-size 12-20, no overlapping text, accurate Indian criminal law terms, zero fabricated case citations)
3. Do NOT include <script>, event handlers, or external image hrefs.`;

    const response = await runAiWorkWithTimeout(
      { lease, timeoutMs: DIAGRAM_QUOTA.timeoutMs, label: 'Procedural diagram generation', clientSignal: req.signal, usage },
      (signal) => ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: svgPrompt,
        config: { abortSignal: signal },
      })
    );

    const raw = (response.text ?? '').trim();
    const match = raw.match(/<svg[\s\S]*<\/svg>/i);
    if (!match) {
      await alertOnAiEmptyProviderResponse({
        operation: 'ai-diagram', method: req.method, pathname: '/api/ai/diagram-layers', status: 502,
      });
      return jsonNoStore(
        { error: 'Could not extract valid layered SVG markup. Please try rephrasing the diagram request.' },
        { status: 502 }
      );
    }

    const sanitized = sanitizeAiSvg(match[0]);
    if (!sanitized.ok) {
      return jsonNoStore({ error: sanitized.error, code: sanitized.code }, { status: sanitized.status });
    }
    return jsonNoStore({
      svg: sanitized.svg,
      previewDataUrl: null,
      engineUsed: 'gemini-4-hydrogen',
    });
  } catch (error: unknown) {
    try { await usage?.release(); } catch { /* TTL reconciles */ }
    const guardResp = guardErrorToResponse(error);
    if (guardResp) {
      // Provider time-budget timeouts alert here (claiming the generic
      // 5xx slot); expected OFF/auth/quota guard outcomes stay silent.
      await alertOnAiRouteProviderFailure(error, {
        operation: 'ai-diagram', method: req.method, pathname: '/api/ai/diagram-layers', status: guardResp.status,
      });
      return guardResp;
    }
    const formatted = formatGeminiError(error);
    // Reason-coded provider alert: the 403/429/404 mappings are
    // invisible to the generic 5xx alert; 500 claims its slot.
    await alertOnAiRouteProviderFailure(error, {
      operation: 'ai-diagram', method: req.method, pathname: '/api/ai/diagram-layers', status: formatted.status,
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

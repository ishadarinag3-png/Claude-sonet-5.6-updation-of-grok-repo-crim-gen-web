import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { readJsonObject, bodyTooLargeResponse } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  evaluateCourtroomSubmission,
  listPublicCourtroomEvents,
  type CourtroomEventId,
} from '@/lib/practice-lab/courtroom-rubrics.server';
import { rejectRealFileUpload } from '@/lib/practice-lab/matter-workflow';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

const EvaluatePayloadSchema = z.object({
  eventId: z.enum([
    'remand',
    'appearance',
    'bail',
    'examination-in-chief',
    'cross-examination',
    'evidentiary-objections',
    'arguments',
    'compliance',
  ]),
  scenarioRevision: z.string().min(3).max(64),
  rubricRevision: z.string().min(3).max(64),
  choiceId: z.string().min(3).max(80),
  operationId: z.string().min(3).max(120).optional(),
  // Explicitly detect and block any real-file upload field smuggled in JSON
  uploadedFile: z.unknown().optional(),
  fileData: z.unknown().optional(),
});

async function handleGET() {
  // Returns ONLY public scenario metadata (never answer keys or unreleased branches)
  return NextResponse.json(
    {
      events: listPublicCourtroomEvents(),
      notice:
        'Versioned courtroom scenarios evaluated strictly on the server. Answer keys and unreleased branches are excluded from client responses.',
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

async function handlePOST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      if (isKillSwitchActive('uploads')) {
        return NextResponse.json(
          { ok: false, code: 'UPLOADS_DISABLED', error: 'Uploads are temporarily disabled.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      return NextResponse.json(rejectRealFileUpload(), {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const rawBody = await readJsonObject(req);
    const parsed = EvaluatePayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid courtroom evaluation payload.',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (parsed.data.uploadedFile !== undefined || parsed.data.fileData !== undefined) {
      if (isKillSwitchActive('uploads')) {
        return NextResponse.json(
          { ok: false, code: 'UPLOADS_DISABLED', error: 'Uploads are temporarily disabled.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      return NextResponse.json(rejectRealFileUpload(), {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const result = evaluateCourtroomSubmission({
      eventId: parsed.data.eventId as CourtroomEventId,
      scenarioRevision: parsed.data.scenarioRevision,
      rubricRevision: parsed.data.rubricRevision,
      choiceId: parsed.data.choiceId,
    });

    if (!result.ok) {
      return NextResponse.json(result, {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const oversized = bodyTooLargeResponse(error);
    if (oversized) return oversized;
    return NextResponse.json(
      { ok: false, error: 'Malformed JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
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

export async function POST(req: NextRequest) {
  if (req.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(req, {}, () => handlePOST(req));
}

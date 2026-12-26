import { readJsonObject } from '@/lib/request-body.server';
import { NextRequest, NextResponse } from 'next/server';
import { rejectRealFileUpload } from '@/lib/practice-lab/matter-workflow';
import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

/**
 * Explicit server-side enforcement of P06.13 (Real client uploads strictly excluded).
 * Any attempt to POST external/client case files is rejected with HTTP 403.
 * Exact POST is exempt in the rate-limit classifier so this deterministic
 * refusal is never masked by a rate-limit identity/store 503; no upload,
 * storage, search or AI work is performed here.
 */
export async function POST(req: NextRequest) {
  if (req.method !== 'POST') {
    return NextResponse.json(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'POST' } }
    );
  }
  return withApiRateLimit(req, {}, async () => {
    // Upload kill switch before any body read; not killed keeps the
    // deterministic 403 refusal below.
    if (isKillSwitchActive('uploads')) {
      return NextResponse.json(
        { ok: false, code: 'UPLOADS_DISABLED', error: 'Uploads are temporarily disabled.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    let fileHint: string | undefined;
    try {
      const ct = req.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const body = (await readJsonObject(req, 16 * 1024)) as { fileName?: unknown };
        if (typeof body?.fileName === 'string') {
          fileHint = body.fileName;
        }
      }
    } catch {
      // Ignore parse error — still reject unconditionally
    }

    return NextResponse.json(rejectRealFileUpload(fileHint), {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  });
}

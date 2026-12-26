import { withVerifiedUidApiRateLimit } from '@/lib/authenticated-api-rate-limit.server';
import type { NextRequest } from 'next/server';
import { ACADEMY_IDENTITY } from '@/lib/env';
import { guardErrorToResponse, jsonNoStore, type VerifiedAiCaller } from '@/lib/ai-route-guard.server';
import source from './source.json';

async function handleGET(caller: VerifiedAiCaller) {
  try {
    // Verified-token email only, exact (case-insensitive) sole-owner
    // match; a malformed/empty caller identity is refused, never
    // coerced or trimmed into a match.
    const callerEmail = typeof caller?.email === 'string' ? caller.email : '';
    const ownerEmail = ACADEMY_IDENTITY.soleOwnerEmail;
    if (!callerEmail || !ownerEmail || callerEmail.toLowerCase() !== ownerEmail.toLowerCase())
      return jsonNoStore({error:'Owner only'}, {status:403});
    return jsonNoStore(source);
  } catch (err) {
    return guardErrorToResponse(err) ?? jsonNoStore({error:'Unavailable'}, {status:503});
  }
}

// Verified uid keys the rate limiter; production fails closed without a
// durable shared store.
export async function GET(req: NextRequest) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonNoStore(
      { code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { Allow: 'GET' } }
    );
  }
  return withVerifiedUidApiRateLimit(req, {}, (caller) => handleGET(caller));
}

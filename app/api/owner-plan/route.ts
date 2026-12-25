import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import type { NextRequest } from 'next/server';
import { ACADEMY_IDENTITY } from '@/lib/env';
import { requireVerifiedAiCaller, guardErrorToResponse, jsonNoStore } from '@/lib/ai-route-guard.server';
import source from './source.json';

async function handleGET(req: NextRequest) {
  try {
    const caller = await requireVerifiedAiCaller(req);
    if (caller.email.toLowerCase() !== ACADEMY_IDENTITY.soleOwnerEmail.toLowerCase())
      return jsonNoStore({error:'Owner only'}, {status:403});
    return jsonNoStore(source);
  } catch (err) {
    return guardErrorToResponse(err) ?? jsonNoStore({error:'Unavailable'}, {status:503});
  }
}

// Rate-limit guard wraps every exported handler before handler work
// (lib/api-rate-limit.server.ts; production fails closed without a
// durable shared store / trusted proxy identity).
export async function GET(req: NextRequest) {
  return withApiRateLimit(req, {}, () => handleGET(req));
}

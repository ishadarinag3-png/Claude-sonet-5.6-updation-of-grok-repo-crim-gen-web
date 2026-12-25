import { withVerifiedUidApiRateLimit } from '@/lib/authenticated-api-rate-limit.server';
import type { NextRequest } from 'next/server';
import { ACADEMY_IDENTITY } from '@/lib/env';
import { guardErrorToResponse, jsonNoStore, type VerifiedAiCaller } from '@/lib/ai-route-guard.server';
import source from './source.json';

async function handleGET(caller: VerifiedAiCaller) {
  try {
    if (caller.email.toLowerCase() !== ACADEMY_IDENTITY.soleOwnerEmail.toLowerCase())
      return jsonNoStore({error:'Owner only'}, {status:403});
    return jsonNoStore(source);
  } catch (err) {
    return guardErrorToResponse(err) ?? jsonNoStore({error:'Unavailable'}, {status:503});
  }
}

// Verified uid keys the rate limiter; production fails closed without a
// durable shared store.
export async function GET(req: NextRequest) {
  return withVerifiedUidApiRateLimit(req, {}, (caller) => handleGET(caller));
}

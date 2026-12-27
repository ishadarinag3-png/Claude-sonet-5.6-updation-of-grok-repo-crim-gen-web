import type { NextRequest } from 'next/server';
import { AiGuardError, requireVerifiedAiCaller } from '@/lib/ai-route-guard.server';
import { ACADEMY_IDENTITY } from '@/lib/env';

export async function isSoleOwnerRequest(req: Request): Promise<boolean> {
  try {
    const caller = await requireVerifiedAiCaller(req as NextRequest);
    return caller.email === ACADEMY_IDENTITY.soleOwnerEmail;
  } catch (error) {
    if (error instanceof AiGuardError) return false;
    throw error;
  }
}

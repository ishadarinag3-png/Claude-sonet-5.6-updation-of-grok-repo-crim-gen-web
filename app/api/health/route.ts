import { NextResponse } from 'next/server';
import { evaluateOpsHealth } from '@/lib/ops-health.server';
import { withApiObservability } from '@/lib/api-observability.server';

export const dynamic = 'force-dynamic';

/**
 * Public liveness/readiness probe. Returns only coarse gate posture
 * (no secrets or env values). 503 when serving configuration is unsafe;
 * commercialReady remains false until Gate 0, rules deployment and
 * Level A verification evidence exist.
 */
export async function GET(request?: Request) {
  return withApiObservability(
    request ?? new Request('http://localhost/api/health'),
    async () => handleGet()
  );
}

async function handleGet() {
  const health = evaluateOpsHealth();
  return NextResponse.json(health, {
    status: health.servingReady ? 200 : 503,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

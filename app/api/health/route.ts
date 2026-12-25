import { NextResponse } from 'next/server';
import { evaluateOpsHealth } from '@/lib/ops-health.server';
import { withApiObservability } from '@/lib/api-observability.server';
import { alertOnHealthDegradation } from '@/lib/ops-alerting.server';

export const dynamic = 'force-dynamic';

/**
 * Public liveness/readiness probe. Returns only coarse gate posture
 * (no secrets or env values). 503 when serving configuration is unsafe;
 * commercialReady remains false until Gate 0, rules deployment and
 * Level A verification evidence exist. A not-serving-ready probe also
 * raises a critical health_degradation ops alert through
 * lib/ops-alerting.server.ts (provider OFF, local log sink by default,
 * cooldown-deduped so probe polling cannot spam, never throws and
 * never changes the probe response); a healthy probe stays silent.
 */
export async function GET(request: Request) {
  return withApiObservability(
    request,
    async () => handleGet()
  );
}

async function handleGet() {
  const health = evaluateOpsHealth();
  if (!health.servingReady) {
    await alertOnHealthDegradation(health);
  }
  return NextResponse.json(health, {
    status: health.servingReady ? 200 : 503,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

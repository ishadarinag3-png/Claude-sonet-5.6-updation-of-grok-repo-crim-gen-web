import { NextResponse } from 'next/server';
import { groupedJudgmentSearch } from '@/lib/judgment-search-grouped';
import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { isKillSwitchActive } from '@/lib/staging-readiness.server';

/**
 * Grouped judgment search prototype.
 * Fixture records only; metadata + short sample passage, never full text.
 * Errors return state:'error' with no results field, structurally distinct
 * from state:'empty', so failure can never render as "no judgments found".
 */
export async function GET(request: Request) {
  return withApiRateLimit(request, {}, async () => {
    if (isKillSwitchActive('judgmentSearch')) {
      return NextResponse.json(
        { ok: false, state: 'error', code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const p = new URL(request.url).searchParams;
    try {
      const result = groupedJudgmentSearch({
        q: p.get('q') ?? '',
        court: (p.get('court') as 'all' | 'supreme_court' | 'phhc' | null) ?? 'all',
        dateFrom: p.get('dateFrom') ?? undefined,
        dateTo: p.get('dateTo') ?? undefined,
        level: (p.get('level') as 'all' | 'A' | 'B' | 'C' | null) ?? 'all',
        limit: p.get('limit') ? Number(p.get('limit')) : undefined,
      });
      return NextResponse.json(result, {
        status: result.ok ? 200 : 422,
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch {
      return NextResponse.json(
        { ok: false, state: 'error', error: 'Judgment search failed. Please retry; this is not an empty result set.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  });
}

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
const ALLOWED_PARAMS: ReadonlySet<string> = new Set([
  'q',
  'court',
  'dateFrom',
  'dateTo',
  'level',
  'limit',
]);
const MAX_QUERY_CHARS = 500;

function paramError(error: string) {
  return NextResponse.json(
    { ok: false, state: 'error', error },
    { status: 422, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function GET(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { ok: false, state: 'error', code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET' } }
    );
  }
  return withApiRateLimit(request, {}, async () => {
    if (isKillSwitchActive('judgmentSearch')) {
      return NextResponse.json(
        { ok: false, state: 'error', code: 'SEARCH_DISABLED', error: 'Judgment search is temporarily disabled.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const p = new URL(request.url).searchParams;
    // Unknown or duplicated parameters fail closed generically: raw
    // parameter names/values are never echoed, and a duplicated parameter
    // cannot smuggle a second value past validation.
    const seen = new Set<string>();
    for (const key of p.keys()) {
      if (!ALLOWED_PARAMS.has(key) || seen.has(key)) {
        return paramError('Unsupported search parameter.');
      }
      seen.add(key);
    }
    const q = p.get('q') ?? '';
    if (q.length > MAX_QUERY_CHARS) {
      return paramError('Search query is too long.');
    }
    // Strict decimal limit only: hex/exponent/fraction/sign forms that
    // Number() would coerce are malformed, never a widened page size
    // (the engine still caps the accepted value).
    const limitRaw = p.get('limit');
    if (limitRaw !== null && !/^\d{1,6}$/.test(limitRaw)) {
      return paramError('Limit must be a positive integer.');
    }
    try {
      const result = groupedJudgmentSearch({
        q,
        court: (p.get('court') as 'all' | 'supreme_court' | 'phhc' | null) ?? 'all',
        dateFrom: p.get('dateFrom') ?? undefined,
        dateTo: p.get('dateTo') ?? undefined,
        level: (p.get('level') as 'all' | 'A' | 'B' | 'C' | null) ?? 'all',
        limit: limitRaw ? Number(limitRaw) : undefined,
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

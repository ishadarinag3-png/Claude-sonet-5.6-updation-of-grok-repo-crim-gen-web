import { handleSearchRequest } from '@/lib/search/search-route.server';
import { withApiRateLimit } from '@/lib/api-rate-limit.server';
import { NextResponse } from 'next/server';

/**
 * Judgment search over the search index adapter boundary.
 * Production fails closed (typed 503) until a durable adapter is
 * injected by an owner-approved wiring change; non-production serves
 * clearly-labelled sample fixtures only. See
 * lib/search/search-route.server.ts for the full contract.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };
// Mirrors the GET parameter allowlist in lib/search/search-route.server.ts.
const GET_PARAMS: ReadonlySet<string> = new Set([
  'q',
  'court',
  'dateFrom',
  'dateTo',
  'levels',
  'limit',
  'offset',
  'cursor',
  'facets',
]);

function methodNotAllowed(allow: string) {
  return NextResponse.json(
    { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
    { status: 405, headers: { ...NO_STORE_HEADERS, Allow: allow } }
  );
}

export async function GET(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return methodNotAllowed('GET');
  }
  // Unknown or duplicated query parameters fail closed generically at the
  // route boundary: the raw parameter name is never echoed back, and a
  // duplicated parameter cannot smuggle a second value past validation.
  const seen = new Set<string>();
  for (const key of new URL(request.url).searchParams.keys()) {
    if (!GET_PARAMS.has(key) || seen.has(key)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_QUERY', error: 'Unsupported search parameter.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    seen.add(key);
  }
  return withApiRateLimit(request, {}, () => handleSearchRequest(request));
}

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST');
  }
  return withApiRateLimit(request, {}, () => handleSearchRequest(request));
}

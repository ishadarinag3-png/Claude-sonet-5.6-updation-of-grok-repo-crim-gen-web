import { handleSearchRequest } from '@/lib/search/search-route.server';
import { withApiRateLimit } from '@/lib/api-rate-limit.server';

/**
 * Judgment search over the search index adapter boundary.
 * Production fails closed (typed 503) until a durable adapter is
 * injected by an owner-approved wiring change; non-production serves
 * clearly-labelled sample fixtures only. See
 * lib/search/search-route.server.ts for the full contract.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withApiRateLimit(request, {}, () => handleSearchRequest(request));
}

export async function POST(request: Request) {
  return withApiRateLimit(request, {}, () => handleSearchRequest(request));
}

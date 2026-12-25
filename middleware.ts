import { NextResponse, type NextRequest } from 'next/server';
import { getOrCreateRequestId } from './lib/request-id';

/**
 * Request-ID propagation for API routes. Middleware runs on the edge
 * runtime, so this stays free of Node imports and of the server logger:
 * it only validates/mints the correlation ID, forwards it to the route
 * handler via the request headers (so lib/api-observability.server.ts
 * logs under the same ID), and echoes it on the response so clients and
 * support can quote it. No body, query, cookie or auth data is read or
 * logged here; external observability sending remains OFF.
 */
export function middleware(request: NextRequest): NextResponse {
  const requestId = getOrCreateRequestId(request.headers);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-request-id', requestId);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('x-request-id', requestId);
  return response;
}

export const config = {
  matcher: ['/api/:path*'],
};

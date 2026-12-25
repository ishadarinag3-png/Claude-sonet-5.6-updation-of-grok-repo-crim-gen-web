import net from 'node:net';

/**
 * Trusted client-IP extraction (server-only).
 *
 * Forwarded headers are spoofable unless a trusted proxy sets/appends them,
 * so they are honoured only when the deployment explicitly opts in with
 * CLPA_TRUST_PROXY_HEADERS=true. A proxy appends the address it saw on the
 * right of X-Forwarded-For; entries left of the trusted proxies are
 * client-supplied. With N trusted hops (CLPA_TRUSTED_PROXY_HOPS, default 1,
 * bounded 1-5) the client address is the entry N places from the right. A
 * chain shorter than the configured hops, or a non-IP at that position,
 * fails closed to 'unknown' rather than trusting a spoofable value.
 */
export function extractClientIp(
  req: Request,
  env: Record<string, string | undefined> = process.env
): string {
  if (env.CLPA_TRUST_PROXY_HEADERS !== 'true') return 'unknown';
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const hopsRaw = Number(env.CLPA_TRUSTED_PROXY_HOPS ?? '1');
    const hops = Number.isInteger(hopsRaw) && hopsRaw >= 1 && hopsRaw <= 5 ? hopsRaw : 1;
    const entries = forwarded.split(',').map((v) => v.trim());
    const candidate = entries[entries.length - hops] ?? '';
    return candidate && net.isIP(candidate) ? candidate.slice(0, 64) : 'unknown';
  }
  const realIp = req.headers.get('x-real-ip')?.trim() ?? '';
  return realIp && net.isIP(realIp) ? realIp.slice(0, 64) : 'unknown';
}

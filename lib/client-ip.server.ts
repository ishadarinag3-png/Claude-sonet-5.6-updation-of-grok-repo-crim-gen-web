import net from 'node:net';

/**
 * Trusted client-IP extraction (server-only).
 *
 * Forwarded headers are spoofable unless a trusted proxy sets/appends them,
 * so they are honoured only when the deployment explicitly opts in with
 * CLPA_TRUST_PROXY_HEADERS=true (exact string only; truthy values such as
 * boolean true, "TRUE" or "yes" never opt in). A proxy appends the address
 * it saw on the right of X-Forwarded-For; entries left of the trusted
 * proxies are client-supplied. With N trusted hops
 * (CLPA_TRUSTED_PROXY_HOPS, default 1, bounded 1-5, strict decimal integer
 * string only) the client address is the entry N places from the right.
 * Every entry from that position to the right must be a well-formed IP:
 * a real proxy chain appends IPs, so a malformed/empty entry in the
 * trusted suffix means the chain was not produced by the trusted proxies
 * and fails closed to 'unknown' rather than trusting a spoofable value.
 * X-Real-IP is honoured only for a single trusted hop and only when no
 * X-Forwarded-For header is present at all (a present-but-empty/malformed
 * XFF never falls back to a second, independently spoofable header).
 * Returned addresses are canonicalised (IPv6 compressed/lowercase,
 * IPv4-mapped IPv6 folded to IPv4, zone ids rejected) so one client
 * cannot split its rate-limit/quota bucket across representations.
 * Malformed request/header/env declarations fail closed to 'unknown'
 * instead of throwing into request handling. Inheritance direction
 * (grant decision): trust is never inherited into a partial env
 * object — CLPA_TRUST_PROXY_HEADERS=true and a trusted-hop count
 * above the default 1 must be explicitly declared in the supplied
 * env (with no env argument, process.env itself is that
 * declaration). An omitted key inherits only the restrictive process
 * value (trust not opted in, hops at the default). An explicitly
 * declared value, including explicit undefined, always wins.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveEnvValue(env: unknown, key: string): unknown {
  // A malformed (non-record) env declaration never enables trust.
  if (!isRecord(env)) return undefined;
  try {
    if (key in env) return env[key];
  } catch {
    return undefined;
  }
  const processValue = process.env[key];
  if (key === 'CLPA_TRUST_PROXY_HEADERS') {
    return processValue === 'true' ? undefined : processValue;
  }
  if (key === 'CLPA_TRUSTED_PROXY_HOPS') {
    return typeof processValue === 'string' && processValue.trim() === '1'
      ? processValue
      : undefined;
  }
  return processValue;
}

function headerValue(req: unknown, name: string): string | null {
  try {
    const headers = (req as { headers?: unknown } | null)?.headers;
    if (!headers || typeof (headers as { get?: unknown }).get !== 'function') {
      return null;
    }
    const value = (headers as { get: (n: string) => unknown }).get(name);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** Canonical bucket form of a validated IP, or null if not a plain IP. */
function canonicalIp(candidate: string): string | null {
  if (!candidate || candidate.includes('%')) return null;
  const version = net.isIP(candidate);
  if (version === 4) return candidate;
  if (version !== 6) return null;
  let hostname: string;
  try {
    hostname = new URL(`http://[${candidate}]`).hostname;
  } catch {
    return null;
  }
  const inner = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  // Fold IPv4-mapped IPv6 (::ffff:a.b.c.d, canonicalised by URL to
  // ::ffff:xxxx:xxxx) back to the IPv4 form so both spellings share
  // one bucket.
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(inner);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
  }
  return inner;
}

export function extractClientIp(
  req: Request,
  env: Record<string, string | undefined> = process.env
): string {
  if (resolveEnvValue(env, 'CLPA_TRUST_PROXY_HEADERS') !== 'true') {
    return 'unknown';
  }
  const hopsRaw = resolveEnvValue(env, 'CLPA_TRUSTED_PROXY_HOPS');
  const hops =
    typeof hopsRaw === 'string' && /^[1-5]$/.test(hopsRaw.trim())
      ? Number(hopsRaw.trim())
      : 1;
  const forwarded = headerValue(req, 'x-forwarded-for');
  if (forwarded !== null) {
    const entries = forwarded.split(',').map((v) => v.trim());
    const candidateIndex = entries.length - hops;
    if (candidateIndex < 0) return 'unknown';
    // The whole trusted suffix (candidate plus every proxy-appended
    // entry to its right) must be well-formed IPs.
    let candidate: string | null = null;
    for (let i = candidateIndex; i < entries.length; i += 1) {
      const canonical = canonicalIp(entries[i]);
      if (canonical === null) return 'unknown';
      if (i === candidateIndex) candidate = canonical;
    }
    return candidate ?? 'unknown';
  }
  if (hops !== 1) return 'unknown';
  const realIp = headerValue(req, 'x-real-ip')?.trim() ?? '';
  return canonicalIp(realIp) ?? 'unknown';
}

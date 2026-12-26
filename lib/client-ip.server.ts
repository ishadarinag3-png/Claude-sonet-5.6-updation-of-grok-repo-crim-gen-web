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
 * XFF — including a throwing/non-string header read — never falls back
 * to a second, independently spoofable header). Oversized chains
 * (>4096 chars or >64 entries) fail closed before parsing, and the
 * headers object/getter are snapshotted once so flipping getters
 * cannot swap the header source mid-decision.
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

type HeaderRead =
  | { kind: 'absent' }
  | { kind: 'malformed' }
  | { kind: 'value'; value: string };

interface HeaderSnapshot {
  headers: unknown;
  get: ((name: string) => unknown) | null;
}

/**
 * Snapshot req.headers and headers.get exactly once: flipping getters
 * must not swap the header source between the X-Forwarded-For and
 * X-Real-IP reads, or between the typeof check and the call. A
 * present-but-malformed header (throwing getter/get, non-string value)
 * is distinguished from an absent one so it can never fall back to a
 * second, independently spoofable header.
 */
function snapshotHeaders(req: unknown): HeaderSnapshot {
  try {
    const headers: unknown = (req as { headers?: unknown } | null)?.headers;
    if (!headers || (typeof headers !== 'object' && typeof headers !== 'function')) {
      return { headers: null, get: null };
    }
    const get: unknown = (headers as { get?: unknown }).get;
    return {
      headers,
      get: typeof get === 'function' ? (get as (n: string) => unknown) : null,
    };
  } catch {
    return { headers: null, get: null };
  }
}

function headerValue(snapshot: HeaderSnapshot, name: string): HeaderRead {
  if (!snapshot.get) return { kind: 'malformed' };
  let value: unknown;
  try {
    value = snapshot.get.call(snapshot.headers, name);
  } catch {
    return { kind: 'malformed' };
  }
  if (value === null || value === undefined) return { kind: 'absent' };
  return typeof value === 'string'
    ? { kind: 'value', value }
    : { kind: 'malformed' };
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
  const snapshot = snapshotHeaders(req);
  const forwarded = headerValue(snapshot, 'x-forwarded-for');
  if (forwarded.kind === 'malformed') return 'unknown';
  if (forwarded.kind === 'value') {
    // Bound the chain before splitting: an oversized header is not a
    // proxy chain this deployment can trust, however valid its suffix.
    if (forwarded.value.length > 4096) return 'unknown';
    const entries = forwarded.value.split(',').map((v) => v.trim());
    if (entries.length > 64) return 'unknown';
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
  const realIp = headerValue(snapshot, 'x-real-ip');
  if (realIp.kind !== 'value') return 'unknown';
  return canonicalIp(realIp.value.trim()) ?? 'unknown';
}

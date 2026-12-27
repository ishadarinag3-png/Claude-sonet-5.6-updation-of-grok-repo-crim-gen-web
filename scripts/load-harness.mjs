#!/usr/bin/env node
/**
 * Local-only load-test harness for ops readiness evidence.
 *
 * HARD SAFETY GUARD: the target host must be exactly 127.0.0.1, localhost
 * or ::1. Anything else (production, staging, LAN, lookalike hostnames,
 * credentials in the URL, non-http(s) schemes) is refused before any
 * request is made, so this tool can never be pointed at a live site.
 * Redirects are never followed (redirect: 'manual'), so a local page
 * cannot bounce the harness off-host either. GET only, no auth headers,
 * no request bodies.
 *
 * Bounded by design: hard caps on concurrency, duration, total requests,
 * per-request timeout and path count. Out-of-range values are refused,
 * not clamped. Node built-ins only; no new dependencies.
 *
 * Output: one JSON report on stdout (p50/p95/p99 latency, error rate,
 * status histogram). Diagnostics go to stderr. An optional
 * --max-error-rate gate (owner-set posture; unset = report only, the
 * historical behaviour) makes a breached run exit 1 instead of 0, so
 * a wrapper trusting the exit code cannot silently pass total
 * failure. Ctrl-C / SIGTERM stops
 * scheduling new requests, lets in-flight requests settle (bounded by
 * the per-request timeout) and still prints a partial report.
 *
 * This proves local behaviour only. Staging/production load evidence
 * remains owner-gated; see reports/LOAD-HARNESS.md.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Local copies of the script-guards helpers: this harness stays
// Node-built-ins-only by design (no relative imports either).
function safeArgLabel(value) {
  return typeof value === 'string' && /^--[a-z][a-z0-9-]{0,40}$/.test(value)
    ? value
    : '(value not echoed)';
}
function isInvokedDirectly(importMetaUrl, argv1) {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}

export const ALLOWED_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '::1']);

export const CAPS = Object.freeze({
  maxConcurrency: 50,
  maxDurationMs: 120_000,
  maxRequests: 5_000,
  maxTimeoutMs: 30_000,
  maxPaths: 20,
  maxResponseBytes: 8 * 1024 * 1024,
});

export const DEFAULTS = Object.freeze({
  concurrency: 5,
  durationMs: 10_000,
  requests: 200,
  timeoutMs: 5_000,
  paths: Object.freeze(['/']),
});

/**
 * Validate a target URL against the localhost allowlist.
 * Returns the parsed URL; throws on anything else (fail closed).
 */
export function assertLocalTarget(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    // Never echo the raw value: an unparseable URL can still carry a password.
    throw new Error('refused: target is not a valid absolute URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('refused: only http/https targets are allowed');
  }
  if (url.username || url.password) {
    throw new Error('refused: credentials in the target URL are not allowed');
  }
  // URL keeps IPv6 brackets in hostname on some runtimes; normalise.
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase();
  if (!ALLOWED_HOSTS.includes(host)) {
    throw new Error(
      `refused: target host is not localhost; ` +
        `this harness only ever loads ${ALLOWED_HOSTS.join(', ')}`,
    );
  }
  return url;
}

function requireBoundedInt(name, value, max) {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max} (value not echoed)`);
  }
  return value;
}

function validatePaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new Error('paths must be a non-empty list');
  }
  if (paths.length > CAPS.maxPaths) {
    throw new Error(`paths is capped at ${CAPS.maxPaths} entries`);
  }
  for (const path of paths) {
    // Single leading slash only: '//host' is protocol-relative and could
    // escape the guarded origin; absolute URLs and relative paths refuse.
    if (
      typeof path !== 'string' ||
      path.length > 2048 ||
      !path.startsWith('/') ||
      path.startsWith('//') ||
      path.includes('\\') ||
      /[\s\u0000-\u001f\u007f]/.test(path)
    ) {
      throw new Error("refused path (value not echoed): paths must start with a single '/'");
    }
    // Paths are echoed in the JSON report: a credential query parameter
    // would land in logs, so refuse it instead of redacting silently.
    if (/[?&#](?:access[_-]?token|refresh[_-]?token|token|client[_-]?secret|secret|password|passwd|api[_-]?key|auth|session|cookie)=/i.test(path)) {
      throw new Error('refused path (value not echoed): credential query parameters are not allowed');
    }
  }
  return [...paths];
}

/**
 * Validate the optional error-rate gate. Unset (undefined) means no
 * gate — report only. Anything supplied must be a finite number in
 * [0, 1]: NaN, infinities, negatives, >1, strings and an explicit
 * null all refuse, so a malformed threshold can never silently drop
 * or widen the gate the operator asked for.
 */
function validateMaxErrorRate(value) {
  if (value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('--max-error-rate (maxErrorRate) must be a number between 0 and 1 (value not echoed)');
  }
  return value;
}

/** Validate + normalise run options. Throws on any cap/guard violation. */
export function validateOptions(options = {}) {
  return validateOptionsInternal(options, false);
}

function validateOptionsInternal(options, allowNullMaxErrorRate) {
  if (!options || typeof options !== 'object') {
    throw new Error('options must be an object (value not echoed)');
  }
  if (!options.url) throw new Error('--url is required (localhost target, e.g. http://127.0.0.1:3000)');
  const target = assertLocalTarget(options.url);
  // Only `undefined` means unset: an explicit null must refuse like a
  // null --max-error-rate does, not silently fall back to the default
  // the operator did not ask for.
  const orDefault = (value, fallback) => (value === undefined ? fallback : value);
  return {
    url: target.origin,
    concurrency: requireBoundedInt('concurrency', orDefault(options.concurrency, DEFAULTS.concurrency), CAPS.maxConcurrency),
    durationMs: requireBoundedInt('durationMs', orDefault(options.durationMs, DEFAULTS.durationMs), CAPS.maxDurationMs),
    requests: requireBoundedInt('requests', orDefault(options.requests, DEFAULTS.requests), CAPS.maxRequests),
    timeoutMs: requireBoundedInt('timeoutMs', orDefault(options.timeoutMs, DEFAULTS.timeoutMs), CAPS.maxTimeoutMs),
    paths: validatePaths(orDefault(options.paths, [...DEFAULTS.paths])),
    // Normalized options carry maxErrorRate: null for "no gate" (the
    // report representation). runLoad re-validates its input, so it
    // must accept that form; the public validator stays strict so an
    // explicit null from a caller still refuses (ops4). CLI parsing
    // never produces null, so no operator-set gate can be dropped.
    maxErrorRate:
      allowNullMaxErrorRate && options.maxErrorRate === null
        ? null
        : validateMaxErrorRate(options.maxErrorRate),
  };
}

const VALUE_FLAGS = {
  '--url': 'url',
  '--concurrency': 'concurrency',
  '--duration-ms': 'durationMs',
  '--requests': 'requests',
  '--timeout-ms': 'timeoutMs',
  '--paths': 'paths',
  '--max-error-rate': 'maxErrorRate',
};

/** Strict CLI parsing: unknown flags / missing values refuse.
 * @returns {Record<string, any>} */
export function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const key = VALUE_FLAGS[flag];
    if (!key) throw new Error(`unknown argument ${safeArgLabel(flag)} (see --help)`);
    if (key in options) throw new Error(`duplicate argument ${flag}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${flag} requires a value`);
    }
    i += 1;
    if (key === 'url') {
      options.url = value;
    } else if (key === 'maxErrorRate') {
      // Plain decimal in [0, 1] only: Number() would silently accept
      // 'NaN' (comparisons always false = gate never trips), '1e-2',
      // '.5', '5%' spellings and '' — none is the rate typed.
      if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) {
        throw new Error('--max-error-rate (maxErrorRate) must be a plain decimal between 0 and 1 (value not echoed)');
      }
      options.maxErrorRate = Number(value);
    } else if (key === 'paths') {
      options.paths = value.split(',').map((p) => p.trim()).filter(Boolean);
    } else {
      // Plain decimal only: Number() would silently accept 0x10, 1e2,
      // ' 5' and '' (as 0), none of which the operator typed as a count.
      if (!/^\d+$/.test(value)) {
        throw new Error(`${flag} (${key}) must be a decimal integer (value not echoed)`);
      }
      options[key] = Number(value);
    }
  }
  if (!options.url) throw new Error('--url is required (localhost target, e.g. http://127.0.0.1:3000)');
  return options;
}

/** Nearest-rank percentile of an ascending-sorted sample; null if empty. */
export function percentile(sortedAsc, p) {
  if (!(p > 0 && p <= 100)) throw new Error(`percentile must be in (0, 100], got ${p}`);
  if (sortedAsc.length === 0) return null;
  const rank = Math.ceil((p / 100) * sortedAsc.length);
  return sortedAsc[Math.min(rank, sortedAsc.length) - 1];
}

/**
 * Summarise raw results [{status|null, latencyMs, bytes, error?}].
 * Errors = transport failures + 5xx. 3xx/4xx are reported in the
 * histogram but do not count as errors (a redirect or a 404 under load
 * is application behaviour to inspect, not harness failure).
 */
export function summarize(results, { durationMs = 0 } = {}) {
  /** @type {Record<string, number>} */
  const statusHistogram = {};
  let errors = 0;
  let bytes = 0;
  const latencies = [];
  for (const r of results) {
    // A malformed (NaN/non-finite/non-number) status is no evidence of
    // success: count it as a network error, never as a passing bucket
    // (NaN >= 500 is false, so it used to dodge the error rate).
    const key =
      typeof r.status === 'number' && Number.isFinite(r.status)
        ? String(r.status)
        : 'network_error';
    statusHistogram[key] = (statusHistogram[key] ?? 0) + 1;
    if (key === 'network_error' || r.status >= 500) errors += 1;
    bytes += Number.isFinite(r.bytes) && r.bytes > 0 ? r.bytes : 0;
    if (Number.isFinite(r.latencyMs)) latencies.push(r.latencyMs);
  }
  latencies.sort((a, b) => a - b);
  const total = results.length;
  const round = (n) => (n === null ? null : Math.round(n * 100) / 100);
  return {
    total,
    errors,
    errorRate: total === 0 ? 0 : errors / total,
    statusHistogram,
    bytes,
    durationMs: Math.round(durationMs),
    requestsPerSecond: durationMs > 0 ? Math.round((total / (durationMs / 1000)) * 100) / 100 : 0,
    latencyMs: {
      min: latencies.length ? round(latencies[0]) : null,
      mean: latencies.length ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      p50: round(percentile(latencies, 50)),
      p95: round(percentile(latencies, 95)),
      p99: round(percentile(latencies, 99)),
      max: latencies.length ? round(latencies[latencies.length - 1]) : null,
    },
  };
}

/**
 * Error-rate gate verdict: null when no threshold is set (report
 * only), otherwise true only when at least one request completed and
 * the error rate is at or below the maximum. Zero completed requests
 * is no evidence and fails a set gate; malformed summary values fail
 * too — a set gate must never pass on NaN comparisons.
 */
export function evaluateErrorThreshold(summary, maxErrorRate) {
  if (maxErrorRate === null || maxErrorRate === undefined) return null;
  // A malformed threshold (NaN, >1, a string that would coerce) fails
  // the gate; it must never widen or silently drop it.
  if (typeof maxErrorRate !== 'number' || !Number.isFinite(maxErrorRate) || maxErrorRate < 0 || maxErrorRate > 1) {
    return false;
  }
  const total = summary?.total;
  const errorRate = summary?.errorRate;
  if (!Number.isInteger(total) || total < 1) return false;
  if (typeof errorRate !== 'number' || !Number.isFinite(errorRate)) return false;
  if (errorRate < 0 || errorRate > 1) return false;
  return errorRate <= maxErrorRate;
}

/** Process exit code for a finished report: abort 130 wins, then a
 * breached error-rate gate exits 1, everything else 0. */
export function exitCodeForReport(report) {
  if (report?.aborted) return 130;
  if (report?.errorRateWithinThreshold === false) return 1;
  // Only an explicit verdict passes: true (gate met) or null (the
  // documented report-only mode, no gate set). A missing/malformed
  // verdict is a harness bug and must not exit 0.
  if (report?.errorRateWithinThreshold === true || report?.errorRateWithinThreshold === null) {
    return 0;
  }
  return 1;
}

/**
 * Read a response body with a hard byte cap. A localhost server (or a
 * bug in it) returning an unbounded body must not OOM the harness inside
 * the per-request timeout; exceeding the cap is a counted error.
 */
async function readBodyCapped(res) {
  const cap = CAPS.maxResponseBytes;
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > cap) {
    await res.body?.cancel?.().catch(() => {});
    const err = new Error('response_too_large');
    err.code = 'response_too_large';
    throw err;
  }
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value?.byteLength ?? 0;
      if (total > cap) {
        await reader.cancel().catch(() => {});
        const err = new Error('response_too_large');
        err.code = 'response_too_large';
        throw err;
      }
    }
    return total;
  }
  const body = await res.arrayBuffer();
  if (body.byteLength > cap) {
    const err = new Error('response_too_large');
    err.code = 'response_too_large';
    throw err;
  }
  return body.byteLength;
}

/**
 * Run the bounded load. `deps.signal` (AbortSignal) stops scheduling new
 * requests; in-flight requests settle within their per-request timeout.
 * `deps.fetchImpl` is injectable for tests; defaults to global fetch.
 */
export async function runLoad(options, deps = {}) {
  const opts = validateOptionsInternal(options ?? {}, true); // guard + caps before any request
  const fetchImpl = deps.fetchImpl ?? fetch;
  const signal = deps.signal;
  const results = [];
  const startedAt = performance.now();
  const deadline = startedAt + opts.durationMs;
  let claimed = 0;

  async function worker() {
    for (;;) {
      if (signal?.aborted) return;
      if (performance.now() >= deadline) return;
      const index = claimed;
      if (index >= opts.requests) return;
      claimed += 1;
      const path = opts.paths[index % opts.paths.length];
      const t0 = performance.now();
      try {
        const res = await fetchImpl(`${opts.url}${path}`, {
          method: 'GET',
          redirect: 'manual', // never follow a redirect off the guarded origin
          headers: { 'user-agent': 'clpa-load-harness (localhost only)', accept: '*/*' },
          signal: AbortSignal.timeout(opts.timeoutMs),
        });
        const bytes = await readBodyCapped(res);
        results.push({ status: res.status, latencyMs: performance.now() - t0, bytes });
      } catch (err) {
        results.push({
          status: null,
          latencyMs: performance.now() - t0,
          bytes: 0,
          error: err?.code ?? err?.cause?.code ?? err?.name ?? 'fetch_failed',
        });
      }
    }
  }

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
  const summary = summarize(results, { durationMs: performance.now() - startedAt });
  return {
    tool: 'clpa-load-harness',
    target: opts.url,
    paths: opts.paths,
    concurrency: opts.concurrency,
    requestedRequests: opts.requests,
    aborted: Boolean(signal?.aborted),
    ...summary,
    maxErrorRate: opts.maxErrorRate,
    errorRateWithinThreshold: evaluateErrorThreshold(summary, opts.maxErrorRate),
  };
}

const HELP = `Local-only load harness (refuses any non-localhost target).

Usage:
  node scripts/load-harness.mjs --url http://127.0.0.1:3000 [options]

Options (hard caps in brackets; out-of-range values are refused):
  --url <url>           Required. Host must be 127.0.0.1, localhost or ::1.
  --concurrency <n>     Parallel workers        [default ${DEFAULTS.concurrency}, max ${CAPS.maxConcurrency}]
  --duration-ms <n>     Stop starting requests after n ms [default ${DEFAULTS.durationMs}, max ${CAPS.maxDurationMs}]
  --requests <n>        Total request cap       [default ${DEFAULTS.requests}, max ${CAPS.maxRequests}]
  --timeout-ms <n>      Per-request timeout     [default ${DEFAULTS.timeoutMs}, max ${CAPS.maxTimeoutMs}]
  --paths </a,/b>       Comma-separated paths   [default /, max ${CAPS.maxPaths} paths]
  --max-error-rate <r>  Optional error-rate gate, plain decimal 0..1
                        (e.g. 0, 0.05, 1). Unset = report only, exit 0.
                        Set: exit 1 when errorRate exceeds r, or when
                        no request completed. Invalid values refuse.
  --help                Show this help.

Prints one JSON report (p50/p95/p99, error rate, status histogram) to
stdout. Ctrl-C stops scheduling and prints a partial report (exit 130).
See reports/LOAD-HARNESS.md. Staging/production load stays owner-gated.`;

async function main(argv) {
  // --help only as the sole argument: anywhere else it must not mask a
  // malformed invocation with a success exit.
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    console.log(HELP);
    return 0;
  }
  let options;
  try {
    options = validateOptions(parseArgs(argv));
  } catch (err) {
    console.error(`load-harness: ${err.message}`);
    return 2;
  }
  const controller = new AbortController();
  const onSignal = () => {
    console.error('load-harness: abort requested; finishing in-flight requests…');
    controller.abort();
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    const report = await runLoad(options, { signal: controller.signal });
    console.log(JSON.stringify(report, null, 2));
    if (!report.aborted && report.errorRateWithinThreshold === false) {
      console.error(
        `load-harness: error-rate gate breached (errors ${report.errors}/${report.total}); exiting 1`,
      );
    }
    return exitCodeForReport(report);
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
}

if (isInvokedDirectly(import.meta.url, process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}

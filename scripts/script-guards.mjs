/**
 * Shared fail-closed guards for operator scripts (infra-scripts2).
 *
 * Pure helpers only: no I/O, no network, no side effects on import.
 * Scripts use these so that malformed arguments/env refuse instead of
 * running a default action, child processes never inherit secrets or
 * armed commercial flags, log lines never echo credential material, and
 * paths taken from build artefacts stay inside their root.
 */
import { isAbsolute, resolve, sep } from 'node:path';

/** Refuse any CLI argument for scripts that take none. */
export function assertNoArgs(argv, usage) {
  if (argv.length > 0) {
    throw new Error(`unknown argument ${JSON.stringify(argv[0])} (usage: ${usage})`);
  }
}

/**
 * Strict parsing for run-production-integration.mjs: only `--serve` and
 * `--port <1024-65534>`, each at most once. Anything else (including
 * `--port=3200`) refuses rather than being silently ignored.
 *
 * @returns {{ serveOnly: boolean, proxyPort: number }}
 */
export function parseIntegrationArgs(argv) {
  let serveOnly = false;
  let proxyPort = 3100;
  const seen = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag !== '--serve' && flag !== '--port') {
      throw new Error(
        `unknown argument ${JSON.stringify(flag)} ` +
          '(usage: node scripts/run-production-integration.mjs [--serve] [--port 3100])',
      );
    }
    if (seen.has(flag)) throw new Error(`duplicate argument ${flag}`);
    seen.add(flag);
    if (flag === '--serve') {
      serveOnly = true;
    } else {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error('--port requires a value');
      }
      i += 1;
      proxyPort = validatePort(value);
      if (proxyPort < 1024 || proxyPort > 65534) {
        throw new Error(`--port must be between 1024 and 65534, got ${JSON.stringify(value)}`);
      }
    }
  }
  return { serveOnly, proxyPort };
}

/** Validate a decimal port string (no whitespace/sign/fraction). */
export function validatePort(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new Error(`invalid port ${JSON.stringify(value)}: expected an integer 1-65535`);
  }
  const port = Number(value);
  if (port < 1 || port > 65535) {
    throw new Error(`invalid port ${JSON.stringify(value)}: expected an integer 1-65535`);
  }
  return port;
}

/**
 * Validate a bind hostname from the environment. Explicit values such as
 * 0.0.0.0 remain possible (a deliberate deployment choice); junk that
 * could smuggle a scheme, port, path or shell syntax refuses before any
 * copy or server start. Callers keep a loopback default.
 */
export function validateBindHost(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 253) {
    throw new Error('invalid bind host: expected a hostname or IP address');
  }
  if (value === '::1' || value === '::') return value;
  const labels = value.split('.');
  const ok = labels.every(
    (label) => /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
  );
  if (!ok) {
    throw new Error(`invalid bind host ${JSON.stringify(value)}: expected a hostname or IP address`);
  }
  return value;
}

/**
 * Resolve `relativePath` inside `root`, refusing absolute paths and any
 * traversal that escapes the root (e.g. chunk paths from a build manifest).
 */
export function resolveWithinRoot(root, relativePath) {
  if (!relativePath || typeof relativePath !== 'string' || isAbsolute(relativePath)) {
    throw new Error(`refusing absolute or empty path: ${JSON.stringify(relativePath)}`);
  }
  const resolvedRoot = resolve(root);
  const target = resolve(resolvedRoot, relativePath);
  if (!target.startsWith(resolvedRoot + sep)) {
    throw new Error(`refusing path outside its root: ${JSON.stringify(relativePath)}`);
  }
  return target;
}

const SECRET_KEY_PATTERN =
  /(SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE[_-]?KEY|API[_-]?KEY|ACCESS[_-]?KEY|AUTH)/i;

/** Commercial flags that must never be armed in a local harness child. */
const FORCED_OFF_ENV = Object.freeze({
  CLPA_COMMERCIAL_MODE: 'off',
  CLPA_PAYMENTS_ENABLED: 'false',
  CLPA_EXTERNAL_AI_ENABLED: 'false',
  CLPA_OWNER_LIVE_APPROVAL: 'false',
  CLPA_KILL_PAYMENTS: 'true',
});

/**
 * Build a child-process environment from a parent env without inheriting
 * secrets or armed commercial state: secret-shaped keys and the payment
 * provider selector are dropped, payments/external-AI/owner-approval are
 * forced off, then explicit caller overrides are applied last.
 *
 * @param {Record<string, string|undefined>} parentEnv
 * @param {Record<string, string>} [overrides]
 * @returns {Record<string, string>}
 */
export function sanitizeChildEnv(parentEnv, overrides = {}) {
  const env = {};
  for (const [key, value] of Object.entries(parentEnv ?? {})) {
    if (value === undefined) continue;
    if (SECRET_KEY_PATTERN.test(key)) continue;
    if (key === 'CLPA_PAYMENT_PROVIDER') continue;
    // A stale *_BASE_URL could point harness tests at a live site;
    // callers re-add the loopback URL explicitly via overrides.
    if (key.endsWith('_BASE_URL')) continue;
    env[key] = value;
  }
  Object.assign(env, FORCED_OFF_ENV, overrides);
  return env;
}

/**
 * Redact credential material from a value about to be logged: URL
 * userinfo and token/secret/password query parameters. Non-URL values
 * pass through unchanged (callers log names/specs, not secrets).
 */
export function redactForLog(value) {
  const text = String(value);
  return text
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@\s]+@/g, '$1[redacted]@')
    .replace(/([?&](?:token|secret|password|api[_-]?key|auth)=)[^&\s]+/gi, '$1[redacted]');
}

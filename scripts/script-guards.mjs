/**
 * Shared fail-closed guards for operator scripts (infra-scripts2,
 * hardened infra-scriptsresidual).
 *
 * No network and no side effects on import; the only I/O is filesystem
 * metadata (realpath) for symlink-aware path/invocation checks. Scripts
 * use these so that malformed arguments/env refuse instead of running a
 * default action, child processes never inherit secrets or armed
 * commercial flags, log lines never echo credential material (including
 * a secret pasted as a CLI argument), and paths taken from build
 * artefacts stay inside their root even through symlinks.
 */
import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Label a CLI argument for an error message without echoing its value:
 * only a plain `--flag-name` is shown; anything else (a positional value,
 * `--flag=value`, an overlong string) could be a pasted secret and is
 * never written to logs.
 */
export function safeArgLabel(value) {
  return typeof value === 'string' && /^--[a-z][a-z0-9-]{0,40}$/.test(value)
    ? value
    : '(value not echoed)';
}

/**
 * True when this module is the process entry point, resolving symlinks
 * on both sides. Comparing argv[1] verbatim against import.meta.url
 * silently no-ops (exit 0) when a script is invoked through a symlink.
 */
export function isInvokedDirectly(importMetaUrl, argv1) {
  if (!argv1 || typeof argv1 !== 'string') return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}

/** Refuse any CLI argument for scripts that take none. */
export function assertNoArgs(argv, usage) {
  if (argv.length > 0) {
    throw new Error(`unknown argument ${safeArgLabel(argv[0])} (usage: ${usage})`);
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
        `unknown argument ${safeArgLabel(flag)} ` +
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
        throw new Error('--port must be between 1024 and 65534 (value not echoed)');
      }
    }
  }
  return { serveOnly, proxyPort };
}

/** Validate a decimal port string (no whitespace/sign/fraction). */
export function validatePort(value) {
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value)) {
    throw new Error('invalid port (value not echoed): expected an integer 1-65535');
  }
  const port = Number(value);
  if (port < 1 || port > 65535) {
    throw new Error('invalid port (value not echoed): expected an integer 1-65535');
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
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
  );
  if (!ok) {
    throw new Error('invalid bind host (value not echoed): expected a hostname or IP address');
  }
  // An all-numeric value is an IPv4 attempt, not a hostname: 999.1.1.1,
  // 127.1 and 1.2.3.4.5 are malformed addresses, and accepting them as
  // "hostnames" defers the failure to a cryptic listen/DNS error.
  if (labels.every((label) => /^\d+$/.test(label))) {
    const ipv4 =
      labels.length === 4 &&
      labels.every((label) => label.length <= 3 && Number(label) <= 255);
    if (!ipv4) {
      throw new Error('invalid bind host (value not echoed): expected a hostname or IP address');
    }
  }
  return value;
}

/**
 * Resolve `relativePath` inside `root`, refusing absolute paths, any
 * traversal that escapes the root (e.g. chunk paths from a build
 * manifest), and — when the target exists — a symlink whose real path
 * escapes the root's real path. A not-yet-existing target stays lexical;
 * callers check existence themselves.
 */
export function resolveWithinRoot(root, relativePath) {
  if (!relativePath || typeof relativePath !== 'string' || relativePath.length > 4096 || isAbsolute(relativePath)) {
    throw new Error('refusing absolute, empty or overlong path (value not echoed)');
  }
  const resolvedRoot = resolve(root);
  const target = resolve(resolvedRoot, relativePath);
  if (!target.startsWith(resolvedRoot + sep)) {
    throw new Error('refusing path outside its root (value not echoed)');
  }
  let stat = null;
  try {
    stat = lstatSync(target);
  } catch {
    stat = null; // does not exist: lexical result, caller checks existence
  }
  if (stat) {
    let realTarget;
    let realRoot;
    try {
      realTarget = realpathSync(target);
      realRoot = realpathSync(resolvedRoot);
    } catch {
      throw new Error('refusing unresolvable path inside its root (value not echoed)');
    }
    if (realTarget !== realRoot && !realTarget.startsWith(realRoot + sep)) {
      throw new Error('refusing symlinked path outside its root (value not echoed)');
    }
  }
  return target;
}

const SECRET_KEY_PATTERN =
  /(SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE[_-]?KEY|API[_-]?KEY|ACCESS[_-]?KEY|AUTH|SESSION|COOKIE|SIGNING|SALT|PEPPER|WEBHOOK|DSN|CONNECTION[_-]?STRING)/i;

/** Credential-bearing connection URLs a harness child never needs. */
function isCredentialUrlKey(key) {
  return (
    key.endsWith('_DSN') ||
    key.endsWith('_URI') ||
    /^(DATABASE|REDIS|MONGO(DB)?|AMQP|SMTP|MYSQL|POSTGRES(QL)?|ELASTICSEARCH)_URL$/i.test(key)
  );
}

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
 * secrets or armed commercial state: secret-shaped keys, credential
 * connection URLs and the payment provider selector are dropped,
 * payments/external-AI/owner-approval are forced off, then explicit
 * caller overrides are applied — except that overrides can neither
 * re-arm a forced-off commercial flag nor inject a secret-shaped key
 * (payments/external AI stay OFF in harness children, unconditionally).
 *
 * @param {Record<string, string|undefined>} parentEnv
 * @param {Record<string, string>} [overrides]
 * @returns {Record<string, string>}
 */
export function sanitizeChildEnv(parentEnv, overrides = {}) {
  const env = {};
  for (const [key, value] of Object.entries(parentEnv ?? {})) {
    if (value === undefined) continue;
    if (SECRET_KEY_PATTERN.test(key) || isCredentialUrlKey(key)) continue;
    if (key === 'CLPA_PAYMENT_PROVIDER') continue;
    // A stale *_BASE_URL could point harness tests at a live site;
    // callers re-add the loopback URL explicitly via overrides.
    if (key.endsWith('_BASE_URL')) continue;
    env[key] = value;
  }
  Object.assign(env, FORCED_OFF_ENV);
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined) continue;
    if (key in FORCED_OFF_ENV) continue; // forced off wins, always
    if (SECRET_KEY_PATTERN.test(key) || isCredentialUrlKey(key)) continue;
    if (key === 'CLPA_PAYMENT_PROVIDER') continue;
    env[key] = value;
  }
  return env;
}

const CREDENTIAL_PARAM =
  '(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|client[_-]?secret|secret|password|passwd|api[_-]?key|auth|session|cookie|credential|signature|sig|key)';

/**
 * Redact credential material from a value about to be logged: URL
 * userinfo, credential query/fragment parameters, Authorization/Bearer
 * and api-key headers, and JSON credential fields. Non-credential
 * values (names/specs) pass through unchanged.
 */
export function redactForLog(value) {
  const text = String(value).slice(0, 8192);
  return text
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@\s]+@/g, '$1[redacted]@')
    .replace(new RegExp(`([?&#]${CREDENTIAL_PARAM}=)[^&\\s#]+`, 'gi'), '$1[redacted]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]')
    .replace(
      new RegExp(`((?:authorization|x-api-key|api[_-]?key)\\s*[:=]\\s*)[^\\s,;]+`, 'gi'),
      '$1[redacted]',
    )
    .replace(
      new RegExp(`(["']${CREDENTIAL_PARAM}["']\\s*:\\s*["'])[^"']*(["'])`, 'gi'),
      '$1[redacted]$2',
    );
}

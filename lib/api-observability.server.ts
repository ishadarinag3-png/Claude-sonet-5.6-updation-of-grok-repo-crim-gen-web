import {
  createObservabilityLogger,
  type ObservabilityLogger,
} from './observability.server';
import { getOrCreateRequestId } from './request-id';
import {
  alertOnApiServerError,
  getDefaultAlertDispatcher,
  type AlertDispatcher,
} from './ops-alerting.server';
import { isExpectedExternalAiOffOutcome } from './external-ai-disabled';

/**
 * API-route observability wiring (server-only).
 *
 * Every wrapped handler gets: a validated-or-minted x-request-id echoed
 * on the response, and one structured completion/failure log line via
 * the privacy-safe logger in lib/observability.server.ts. Context is
 * deliberately coarse — method, pathname only (query strings are never
 * logged: they carry search terms, emails and tokens), status and
 * duration. Headers, bodies, cookies, UIDs and IPs are never logged.
 * External provider sending remains OFF; the only sink is local
 * structured JSON, suppressed under NODE_ENV=test and when
 * CLPA_OBSERVABILITY_LOG=off so test output and quiet deployments stay
 * clean. Handler errors are logged (redacted by the logger) and
 * rethrown unchanged so existing error handling is preserved.
 *
 * Server errors also raise an ops alert through
 * lib/ops-alerting.server.ts (provider OFF, local structured-log sink
 * by default, cooldown-deduped, never throws into request handling):
 * warning on a 5xx response, critical on a handler throw. The health
 * probe's own 503 is exempt from the generic alert — the health route
 * raises the dedicated health_degradation alert for it instead, so one
 * degradation is not double-counted. The expected external-AI-OFF 503
 * on an AI route is likewise exempt (exact sole-key error marker, see
 * lib/external-ai-disabled.ts): AI being OFF pending owner
 * authorization is the designed state, not a server fault, and the
 * provider-failure hook already stays silent for it. Every other 5xx
 * — including quota/guard 503s on the same AI routes — alerts as
 * before. Client errors raise no alert. Logger/dispatcher methods
 * and the response status/headers are snapshotted once (flipping
 * getters cannot swap the sink or present 503 to validation and 200
 * to the alert decision), and only a bounded HTTP-token method is
 * logged — anything else is UNKNOWN.
 */

export interface ApiObservabilityOptions {
  logger?: ObservabilityLogger;
  now?: () => number;
  /** Injectable for tests; defaults to the provider-OFF local dispatcher. */
  alertDispatcher?: AlertDispatcher;
}

let defaultLogger: ObservabilityLogger | null = null;
let defaultLoggerQuiet: boolean | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A supplied logger is used only when it actually implements the
 * logger contract; a malformed declaration falls back to the default
 * logger instead of breaking request handling. The default logger is
 * keyed by its quiet posture so a posture change (NODE_ENV /
 * CLPA_OBSERVABILITY_LOG=off — the only value that quiets; truthy
 * strings such as "false"/"0" never do) is never masked by a stale
 * cached logger.
 */
function resolveLogger(options?: ApiObservabilityOptions): ObservabilityLogger {
  let supplied: unknown;
  try {
    supplied = isRecord(options) ? options.logger : undefined;
  } catch {
    supplied = undefined;
  }
  if (isRecord(supplied)) {
    try {
      // Snapshot each method once and bind it: flipping method getters
      // must not swap the sink between validation and the log call.
      const debug: unknown = supplied.debug;
      const info: unknown = supplied.info;
      const warn: unknown = supplied.warn;
      const error: unknown = supplied.error;
      if (
        typeof info === 'function' &&
        typeof warn === 'function' &&
        typeof error === 'function'
      ) {
        const boundInfo = (info as (...args: unknown[]) => void).bind(supplied);
        return {
          debug:
            typeof debug === 'function'
              ? (debug as (...args: unknown[]) => void).bind(supplied)
              : boundInfo,
          info: boundInfo,
          warn: (warn as (...args: unknown[]) => void).bind(supplied),
          error: (error as (...args: unknown[]) => void).bind(supplied),
        } as ObservabilityLogger;
      }
    } catch {
      // Malformed logger declaration: fall back to the default below.
    }
  }
  const quiet =
    process.env.NODE_ENV === 'test' ||
    (process.env.CLPA_OBSERVABILITY_LOG ?? '').trim().toLowerCase() === 'off';
  if (!defaultLogger || defaultLoggerQuiet !== quiet) {
    defaultLogger = createObservabilityLogger(
      quiet ? { sink: () => {} } : undefined
    );
    defaultLoggerQuiet = quiet;
  }
  return defaultLogger;
}

/** Logging must never break serving or mask the handler outcome. */
function safeLog(
  logger: ObservabilityLogger,
  level: 'info' | 'warn' | 'error',
  event: string,
  message: string,
  options: { requestId: string; context: unknown; error?: unknown }
): void {
  try {
    const pending: unknown = logger[level](event, message, options);
    if (
      pending !== null &&
      (typeof pending === 'object' || typeof pending === 'function')
    ) {
      const catchFn: unknown = (pending as { catch?: unknown }).catch;
      if (typeof catchFn === 'function') {
        void (catchFn as (fn: () => void) => unknown).call(pending, () => {});
      }
    }
  } catch {
    // Sink failure is an observability problem, not a request failure.
  }
}

function resolveNow(options?: ApiObservabilityOptions): () => number {
  let supplied: unknown;
  try {
    supplied = isRecord(options) ? options.now : undefined;
  } catch {
    supplied = undefined;
  }
  if (typeof supplied !== 'function') return Date.now;
  return () => {
    try {
      const value = (supplied as () => unknown)();
      return typeof value === 'number' && Number.isFinite(value) ? value : Date.now();
    } catch {
      return Date.now();
    }
  };
}

function resolveAlertDispatcher(
  options?: ApiObservabilityOptions
): AlertDispatcher {
  let supplied: unknown;
  try {
    supplied = isRecord(options) ? options.alertDispatcher : undefined;
  } catch {
    supplied = undefined;
  }
  if (isRecord(supplied)) {
    try {
      // Snapshot dispatch once and bind it (flipping getter defence).
      const dispatch: unknown = supplied.dispatch;
      if (typeof dispatch === 'function') {
        return {
          dispatch: (dispatch as (...args: unknown[]) => unknown).bind(
            supplied
          ),
        } as unknown as AlertDispatcher;
      }
    } catch {
      // Malformed dispatcher declaration: use the default below.
    }
  }
  return getDefaultAlertDispatcher();
}

/** Alerting must never break serving or mask the handler outcome. */
async function safeAlert(
  input: { method: string; pathname: string; status?: number; threw?: boolean },
  dispatcher: AlertDispatcher
): Promise<void> {
  try {
    await alertOnApiServerError(input, dispatcher);
  } catch {
    // Dispatcher failure is an observability problem, not a request failure.
  }
}

/**
 * True only for the exact expected external-AI-OFF 503 outcome. Reads a
 * clone so the caller's response body is never consumed or changed;
 * any clone/parse failure fails toward alerting (not exempt).
 */
async function isExpectedAiOffResponse(
  pathname: string,
  response: Response,
  status: number
): Promise<boolean> {
  if (status !== 503 || !pathname.startsWith('/api/ai/')) {
    return false;
  }
  try {
    // Snapshot clone/json once; any malformed shape alerts generically.
    const clone: unknown = (response as { clone?: unknown }).clone;
    if (typeof clone !== 'function') return false;
    const cloned: unknown = (clone as () => unknown).call(response);
    if (!isRecord(cloned) && typeof cloned !== 'function') return false;
    const json: unknown = (cloned as { json?: unknown }).json;
    if (typeof json !== 'function') return false;
    const body: unknown = await (json as () => Promise<unknown>).call(cloned);
    return isExpectedExternalAiOffOutcome(pathname, status, body);
  } catch {
    return false;
  }
}

function pathnameOf(req: Request): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return '/api/unknown';
  }
}

function requestIdOf(req: Request): string {
  try {
    return getOrCreateRequestId(req.headers);
  } catch {
    return getOrCreateRequestId(null);
  }
}

interface ResponseSnapshot {
  status: number;
  headers: unknown;
  setHeader: (name: string, value: string) => unknown;
}

/**
 * Snapshot status/headers/set exactly once: a flipping status getter
 * must not present 503 to validation and 200 to the alert decision
 * (or vice versa), and a flipping headers getter must not redirect
 * the request-id echo.
 */
function snapshotResponse(value: unknown): ResponseSnapshot | null {
  if (!isRecord(value)) return null;
  try {
    const status: unknown = value.status;
    const headers: unknown = value.headers;
    if (
      !Number.isInteger(status) ||
      (status as number) < 100 ||
      (status as number) > 599 ||
      (!isRecord(headers) && typeof headers !== 'function')
    ) {
      return null;
    }
    const set: unknown = (headers as { set?: unknown }).set;
    if (typeof set !== 'function') return null;
    return {
      status: status as number,
      headers,
      setHeader: set as (name: string, value: string) => unknown,
    };
  } catch {
    return null;
  }
}

export async function withApiObservability(
  req: Request,
  handler: () => Promise<Response>,
  options?: ApiObservabilityOptions
): Promise<Response> {
  const logger = resolveLogger(options);
  const now = resolveNow(options);
  const alertDispatcher = resolveAlertDispatcher(options);
  const requestId = requestIdOf(req);
  let rawMethod: unknown;
  try {
    rawMethod = isRecord(req) ? req.method : undefined;
  } catch {
    rawMethod = undefined;
  }
  // Only a bounded HTTP token is logged/alerted; anything else
  // (control characters, emoji, overlong) is UNKNOWN, never raw.
  const method =
    typeof rawMethod === 'string' &&
    /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,16}$/.test(rawMethod)
      ? rawMethod.toUpperCase()
      : 'UNKNOWN';
  const pathname = pathnameOf(req);
  const startedAt = now();
  const duration = () => {
    const elapsed = now() - startedAt;
    return Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  };
  try {
    if (typeof handler !== 'function') {
      throw new Error('API handler declaration is malformed; failing closed.');
    }
    const response = await handler();
    const snapshot = snapshotResponse(response);
    if (!snapshot) {
      // A handler that resolves to a non-response is a server fault,
      // never a pass-through: alert and fail closed.
      throw new Error('API handler returned a malformed response; failing closed.');
    }
    const durationMs = duration();
    try {
      snapshot.setHeader.call(snapshot.headers, 'x-request-id', requestId);
    } catch {
      // Immutable response headers: middleware already echoed the ID.
    }
    const context = { method, pathname, status: snapshot.status, durationMs };
    if (snapshot.status >= 500) {
      safeLog(logger, 'error', 'api.request.completed', 'API request completed with server error', {
        requestId,
        context,
      });
      if (
        pathname !== '/api/health' &&
        !(await isExpectedAiOffResponse(pathname, response, snapshot.status))
      ) {
        await safeAlert({ method, pathname, status: snapshot.status }, alertDispatcher);
      }
    } else if (snapshot.status >= 400) {
      safeLog(logger, 'warn', 'api.request.completed', 'API request completed with client error', {
        requestId,
        context,
      });
    } else {
      safeLog(logger, 'info', 'api.request.completed', 'API request completed', {
        requestId,
        context,
      });
    }
    return response;
  } catch (error) {
    const durationMs = duration();
    safeLog(logger, 'error', 'api.request.failed', 'API request handler threw', {
      requestId,
      context: { method, pathname, durationMs },
      error,
    });
    // Alerting is fail-closed and non-throwing: the original handler
    // error below is always the one that propagates.
    await safeAlert({ method, pathname, threw: true }, alertDispatcher);
    throw error;
  }
}

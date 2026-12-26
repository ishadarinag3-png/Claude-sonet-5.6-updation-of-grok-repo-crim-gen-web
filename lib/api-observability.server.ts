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
 * before. Client errors raise no alert.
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
  const supplied: unknown = isRecord(options) ? options.logger : undefined;
  if (
    isRecord(supplied) &&
    typeof supplied.info === 'function' &&
    typeof supplied.warn === 'function' &&
    typeof supplied.error === 'function'
  ) {
    return supplied as unknown as ObservabilityLogger;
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
    logger[level](event, message, options);
  } catch {
    // Sink failure is an observability problem, not a request failure.
  }
}

function resolveNow(options?: ApiObservabilityOptions): () => number {
  const supplied: unknown = isRecord(options) ? options.now : undefined;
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
  const supplied: unknown = isRecord(options) ? options.alertDispatcher : undefined;
  if (isRecord(supplied) && typeof supplied.dispatch === 'function') {
    return supplied as unknown as AlertDispatcher;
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
  response: Response
): Promise<boolean> {
  if (response.status !== 503 || !pathname.startsWith('/api/ai/')) {
    return false;
  }
  try {
    const body: unknown = await response.clone().json();
    return isExpectedExternalAiOffOutcome(pathname, response.status, body);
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

function isResponseLike(value: unknown): value is Response {
  return (
    isRecord(value) &&
    Number.isInteger(value.status) &&
    (value.status as number) >= 100 &&
    (value.status as number) <= 599 &&
    isRecord(value.headers) &&
    typeof (value.headers as Record<string, unknown>).set === 'function'
  );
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
  const rawMethod: unknown = isRecord(req) ? req.method : undefined;
  const method = (typeof rawMethod === 'string' && rawMethod ? rawMethod : 'GET')
    .toUpperCase()
    .slice(0, 16);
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
    if (!isResponseLike(response)) {
      // A handler that resolves to a non-response is a server fault,
      // never a pass-through: alert and fail closed.
      throw new Error('API handler returned a malformed response; failing closed.');
    }
    const durationMs = duration();
    try {
      response.headers.set('x-request-id', requestId);
    } catch {
      // Immutable response headers: middleware already echoed the ID.
    }
    const context = { method, pathname, status: response.status, durationMs };
    if (response.status >= 500) {
      safeLog(logger, 'error', 'api.request.completed', 'API request completed with server error', {
        requestId,
        context,
      });
      if (
        pathname !== '/api/health' &&
        !(await isExpectedAiOffResponse(pathname, response))
      ) {
        await safeAlert({ method, pathname, status: response.status }, alertDispatcher);
      }
    } else if (response.status >= 400) {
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

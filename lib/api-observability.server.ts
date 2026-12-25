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

function resolveLogger(options?: ApiObservabilityOptions): ObservabilityLogger {
  if (options?.logger) return options.logger;
  if (!defaultLogger) {
    const quiet =
      process.env.NODE_ENV === 'test' ||
      (process.env.CLPA_OBSERVABILITY_LOG ?? '').trim().toLowerCase() === 'off';
    defaultLogger = createObservabilityLogger(
      quiet ? { sink: () => {} } : undefined
    );
  }
  return defaultLogger;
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

export async function withApiObservability(
  req: Request,
  handler: () => Promise<Response>,
  options?: ApiObservabilityOptions
): Promise<Response> {
  const logger = resolveLogger(options);
  const now = options?.now ?? Date.now;
  const requestId = getOrCreateRequestId(req.headers);
  const method = (req.method || 'GET').toUpperCase().slice(0, 16);
  const pathname = pathnameOf(req);
  const startedAt = now();
  try {
    const response = await handler();
    const durationMs = Math.max(0, now() - startedAt);
    try {
      response.headers.set('x-request-id', requestId);
    } catch {
      // Immutable response headers: middleware already echoed the ID.
    }
    const context = { method, pathname, status: response.status, durationMs };
    if (response.status >= 500) {
      logger.error('api.request.completed', 'API request completed with server error', {
        requestId,
        context,
      });
      if (
        pathname !== '/api/health' &&
        !(await isExpectedAiOffResponse(pathname, response))
      ) {
        await alertOnApiServerError(
          { method, pathname, status: response.status },
          options?.alertDispatcher ?? getDefaultAlertDispatcher()
        );
      }
    } else if (response.status >= 400) {
      logger.warn('api.request.completed', 'API request completed with client error', {
        requestId,
        context,
      });
    } else {
      logger.info('api.request.completed', 'API request completed', {
        requestId,
        context,
      });
    }
    return response;
  } catch (error) {
    const durationMs = Math.max(0, now() - startedAt);
    logger.error('api.request.failed', 'API request handler threw', {
      requestId,
      context: { method, pathname, durationMs },
      error,
    });
    // Alerting is fail-closed and non-throwing: the original handler
    // error below is always the one that propagates.
    await alertOnApiServerError(
      { method, pathname, threw: true },
      options?.alertDispatcher ?? getDefaultAlertDispatcher()
    );
    throw error;
  }
}

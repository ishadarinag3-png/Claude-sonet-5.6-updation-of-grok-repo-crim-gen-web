import { createHash } from 'node:crypto';
import {
  generateRequestId,
  sanitizeRequestId,
} from './request-id';

export {
  generateRequestId,
  getOrCreateRequestId,
  requestIdHeaders,
  sanitizeRequestId,
} from './request-id';

/**
 * Privacy-safe observability infrastructure.
 *
 * External error reporting is OFF: naming a provider in the environment
 * does not enable network sending, because no provider SDK, DSN handling,
 * retention agreement or owner approval is wired. The only sink is a
 * local structured-JSON line (stdout by default), and every event is
 * redacted and bounded before it reaches that sink. Request IDs are
 * correlation identifiers only; incoming values are accepted only when
 * they match a strict bounded charset, otherwise a fresh ID is minted.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ObservabilityConfig {
  provider: 'off';
  externalSendingEnabled: false;
  requestedProviderBlocked: boolean;
}

export interface LogEventError {
  name: string;
  message: string;
  fingerprint: string;
}

export interface LogEvent {
  timestamp: string;
  level: LogLevel;
  event: string;
  message: string;
  requestId: string;
  provider: 'off';
  externalSendingEnabled: false;
  context?: unknown;
  error?: LogEventError;
}

export interface LogEventInput {
  level: LogLevel;
  event: string;
  message: string;
  requestId?: string | null;
  context?: unknown;
  error?: unknown;
  now?: Date;
}

export interface ObservabilityLogger {
  debug(event: string, message: string, options?: LogCallOptions): void;
  info(event: string, message: string, options?: LogCallOptions): void;
  warn(event: string, message: string, options?: LogCallOptions): void;
  error(event: string, message: string, options?: LogCallOptions): void;
}

export interface LogCallOptions {
  requestId?: string | null;
  context?: unknown;
  error?: unknown;
}

const REDACTED = '[redacted]';
const MAX_DEPTH = 5;
const MAX_KEYS = 50;
const MAX_ITEMS = 20;
const MAX_STRING = 500;

const SENSITIVE_KEY =
  /(pass(word|code)?|secret|token|authorization|cookie|api[-_]?key|credential|private|session|otp|pin|cvv|card|account|iban|aadhaar|aadhar|pan|ssn|dob|date[-_]?of[-_]?birth|email|phone|mobile|address|full[-_]?name|user[-_]?name|uid|user[-_]?id|client[-_]?id|ip[-_]?address|forwarded[-_]?for)/i;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a field without letting a throwing getter break logging. */
function safeField(value: unknown, key: string): unknown {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) {
    return undefined;
  }
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

const MALFORMED_ENV_VALUE = Symbol('malformed-env-value');

/**
 * Fail-closed env resolution (mirrors ops-health): a supplied env object
 * that omits a safety key inherits the actual process value, so env:{}
 * can never mask a production process declaration. An explicitly
 * declared value (including explicit undefined) always wins. A
 * non-record env or a throwing getter resolves against process.env; a
 * non-string declared value is malformed, never coerced.
 */
function resolveEnvValue(
  env: unknown,
  key: string
): string | undefined | typeof MALFORMED_ENV_VALUE {
  if (isRecord(env)) {
    let declared: boolean;
    try {
      declared = key in env;
    } catch {
      return MALFORMED_ENV_VALUE;
    }
    if (declared) {
      const value = safeField(env, key);
      if (value === undefined || typeof value === 'string') return value;
      return MALFORMED_ENV_VALUE;
    }
  }
  return process.env[key];
}

function validDateOrNow(value: unknown): Date {
  return value instanceof Date && Number.isFinite(value.getTime())
    ? value
    : new Date();
}

export function resolveObservabilityConfig(
  env: Record<string, string | undefined> = process.env
): ObservabilityConfig {
  const raw = resolveEnvValue(env, 'CLPA_OBSERVABILITY_PROVIDER');
  const requested =
    raw === MALFORMED_ENV_VALUE
      ? null
      : typeof raw === 'string'
        ? raw.trim().toLowerCase()
        : '';
  return {
    provider: 'off',
    externalSendingEnabled: false,
    // A malformed (non-string) provider declaration is a blocked
    // request, never silently treated as "no provider requested".
    requestedProviderBlocked:
      requested === null || (requested !== '' && requested !== 'off'),
  };
}

function redactString(value: string): string {
  let out = value;
  // Drop URL query strings entirely: they routinely carry tokens/PII.
  out = out.replace(/(\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)\?[^\s"'<>]*/g, '$1?[redacted]');
  out = out.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, REDACTED);
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  out = out.replace(/\bBasic\s+[A-Za-z0-9+/=_-]{8,}/gi, `Basic ${REDACTED}`);
  // Provider secrets use underscores as often as hyphens (Stripe
  // sk_live_/rk_test_/whsec_, Razorpay rzp_live_); Google API keys and
  // AWS access-key IDs have fixed prefixes with no separator at all.
  out = out.replace(/\b(?:sk|rk|pk|whsec)[-_][A-Za-z0-9_-]{8,}\b/g, REDACTED);
  out = out.replace(/\brzp_(?:live|test)_[A-Za-z0-9_-]{8,}\b/g, REDACTED);
  out = out.replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, REDACTED);
  out = out.replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, REDACTED);
  out = out.replace(/\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{8,}\b/g, REDACTED);
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, REDACTED);
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED);
  // UPI handles (name@bank, no dot/TLD) are payment identifiers.
  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z][A-Za-z0-9-]{1,}\b/g, REDACTED);
  // Indian PAN: five letters, four digits, one letter.
  out = out.replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, REDACTED);
  out = out.replace(
    /\b(?:token|secret|password|api[-_]?key|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi,
    (match) => `${match.split(/[:=]/)[0]}=${REDACTED}`
  );
  // IP addresses (v4, v4-mapped and v6) are client identifiers and must
  // never reach a log line, even embedded in a message.
  out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, REDACTED);
  out = out.replace(
    /\b(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}\b/g,
    (match) => (match.includes('::') || match.split(':').length >= 4 ? REDACTED : match)
  );
  // Indian mobile and long digit runs (phone/card/account shaped).
  out = out.replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, REDACTED);
  out = out.replace(/\b\d(?:[ -]?\d){11,18}\b/g, REDACTED);
  if (out.length > MAX_STRING) out = `${out.slice(0, MAX_STRING)}...`;
  return out;
}

export function redactForLogging(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet<object>());
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return redactString(value);
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : '[invalid-date]';
  }
  if (value instanceof Error) {
    const name = safeField(value, 'name');
    const message = safeField(value, 'message');
    return {
      name: redactString(typeof name === 'string' ? name : 'Error'),
      message: redactString(typeof message === 'string' ? message : REDACTED),
    };
  }
  if (typeof value !== 'object') return REDACTED;
  if (seen.has(value)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[truncated]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items: unknown[] = [];
      const length = Math.min(value.length, MAX_ITEMS);
      for (let i = 0; i < length; i += 1) {
        let item: unknown;
        try {
          item = value[i];
        } catch {
          items.push(REDACTED);
          continue;
        }
        items.push(redactValue(item, depth + 1, seen));
      }
      return items;
    }
    let keys: string[];
    try {
      keys = Object.keys(value).slice(0, MAX_KEYS);
    } catch {
      return REDACTED;
    }
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (DANGEROUS_KEYS.has(key)) continue;
      if (SENSITIVE_KEY.test(key)) {
        out[key] = REDACTED;
        continue;
      }
      let entry: unknown;
      try {
        entry = (value as Record<string, unknown>)[key];
      } catch {
        out[key] = REDACTED;
        continue;
      }
      out[key] = redactValue(entry, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function sanitizeEventName(event: unknown): string {
  if (typeof event !== 'string') return 'unknown_event';
  const cleaned = event
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || 'unknown_event';
}

function describeError(error: unknown): LogEventError | undefined {
  if (error === undefined || error === null) return undefined;
  const rawName = error instanceof Error ? safeField(error, 'name') : undefined;
  const name =
    typeof rawName === 'string'
      ? rawName
      : typeof error === 'object'
        ? 'Error'
        : 'ThrownValue';
  const rawErrorMessage =
    error instanceof Error ? safeField(error, 'message') : undefined;
  const rawMessage =
    typeof rawErrorMessage === 'string'
      ? rawErrorMessage
      : typeof error === 'string'
        ? error
        : 'Non-error value thrown';
  const message = redactString(rawMessage);
  const fingerprint = createHash('sha256')
    .update(`${name}\n${message}`)
    .digest('hex')
    .slice(0, 16);
  // Stack traces are deliberately omitted: they leak filesystem paths and
  // can embed argument values. Name + redacted message + fingerprint are
  // enough to group occurrences until an approved provider is wired.
  return { name: redactString(name).slice(0, 80), message, fingerprint };
}

const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];

export function createLogEvent(input: LogEventInput): LogEvent {
  // Malformed declarations fail closed to a visible error-level event
  // instead of throwing (which would drop the log line entirely) or
  // downgrading a bogus level to a quiet one.
  const rawLevel = safeField(input, 'level');
  const rawMessage = safeField(input, 'message');
  const event: LogEvent = {
    timestamp: validDateOrNow(safeField(input, 'now')).toISOString(),
    level: LOG_LEVELS.includes(rawLevel as LogLevel)
      ? (rawLevel as LogLevel)
      : 'error',
    event: sanitizeEventName(safeField(input, 'event')),
    message:
      typeof rawMessage === 'string'
        ? redactString(rawMessage)
        : '[non-string message redacted]',
    requestId: sanitizeRequestId(safeField(input, 'requestId')) ?? generateRequestId(),
    provider: 'off',
    externalSendingEnabled: false,
  };
  const context = safeField(input, 'context');
  if (context !== undefined) event.context = redactForLogging(context);
  const error = describeError(safeField(input, 'error'));
  if (error) event.error = error;
  return event;
}

export function createObservabilityLogger(options?: {
  env?: Record<string, string | undefined>;
  sink?: (line: string, event: LogEvent) => void;
  now?: () => Date;
}): ObservabilityLogger {
  // Config is resolved for its gate semantics; external sending stays off
  // regardless of env until a provider is owner-approved and wired.
  resolveObservabilityConfig(
    safeField(options, 'env') as Record<string, string | undefined> | undefined
  );
  // A malformed sink/clock declaration falls back to the default sink /
  // wall clock instead of silently swallowing every log line.
  const declaredSink = safeField(options, 'sink');
  const sink: (line: string, event: LogEvent) => void =
    typeof declaredSink === 'function'
      ? (declaredSink as (line: string, event: LogEvent) => void)
      : (line: string) => {
          console.log(line);
        };
  const declaredNow = safeField(options, 'now');
  const clock = (): Date => {
    if (typeof declaredNow !== 'function') return new Date();
    try {
      return validDateOrNow((declaredNow as () => unknown)());
    } catch {
      return new Date();
    }
  };
  const emit = (level: LogLevel) => (event: string, message: string, call?: LogCallOptions) => {
    try {
      const logEvent = createLogEvent({
        level,
        event,
        message,
        requestId: safeField(call, 'requestId') as string | null | undefined,
        context: safeField(call, 'context'),
        error: safeField(call, 'error'),
        now: clock(),
      });
      sink(JSON.stringify(logEvent), logEvent);
    } catch {
      // Logging must never break request handling.
    }
  };
  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
  };
}

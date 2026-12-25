import { createHash, randomUUID } from 'node:crypto';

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
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

const SENSITIVE_KEY =
  /(pass(word|code)?|secret|token|authorization|cookie|api[-_]?key|credential|private|session|otp|pin|cvv|card|account|iban|aadhaar|aadhar|pan|ssn|dob|date[-_]?of[-_]?birth|email|phone|mobile|address|full[-_]?name|user[-_]?name|uid|user[-_]?id|client[-_]?id|ip[-_]?address|forwarded[-_]?for)/i;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveObservabilityConfig(
  env: Record<string, string | undefined> = process.env
): ObservabilityConfig {
  const requested = (env.CLPA_OBSERVABILITY_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  return {
    provider: 'off',
    externalSendingEnabled: false,
    requestedProviderBlocked: requested !== '' && requested !== 'off',
  };
}

export function sanitizeRequestId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export function generateRequestId(): string {
  return randomUUID();
}

export function getOrCreateRequestId(headers?: Headers | null): string {
  return sanitizeRequestId(headers?.get('x-request-id')) ?? generateRequestId();
}

export function requestIdHeaders(requestId: string): Record<string, string> {
  return { 'x-request-id': sanitizeRequestId(requestId) ?? generateRequestId() };
}

function redactString(value: string): string {
  let out = value;
  // Drop URL query strings entirely: they routinely carry tokens/PII.
  out = out.replace(/(\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)\?[^\s"'<>]*/g, '$1?[redacted]');
  out = out.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, REDACTED);
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  out = out.replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/g, REDACTED);
  out = out.replace(/\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{8,}\b/g, REDACTED);
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, REDACTED);
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED);
  out = out.replace(
    /\b(?:token|secret|password|api[-_]?key|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi,
    (match) => `${match.split(/[:=]/)[0]}=${REDACTED}`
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
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: redactString(value.name), message: redactString(value.message) };
  }
  if (typeof value !== 'object') return REDACTED;
  if (seen.has(value)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[truncated]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_ITEMS)
        .map((item) => redactValue(item, depth + 1, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value).slice(0, MAX_KEYS)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key] = SENSITIVE_KEY.test(key)
        ? REDACTED
        : redactValue(entry, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function sanitizeEventName(event: string): string {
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
  const name =
    error instanceof Error ? error.name : typeof error === 'object' ? 'Error' : 'ThrownValue';
  const rawMessage =
    error instanceof Error
      ? error.message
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

export function createLogEvent(input: LogEventInput): LogEvent {
  const event: LogEvent = {
    timestamp: (input.now ?? new Date()).toISOString(),
    level: input.level,
    event: sanitizeEventName(input.event),
    message: redactString(input.message),
    requestId: sanitizeRequestId(input.requestId) ?? generateRequestId(),
    provider: 'off',
    externalSendingEnabled: false,
  };
  if (input.context !== undefined) event.context = redactForLogging(input.context);
  const error = describeError(input.error);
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
  resolveObservabilityConfig(options?.env);
  const sink =
    options?.sink ??
    ((line: string) => {
      console.log(line);
    });
  const emit = (level: LogLevel) => (event: string, message: string, call?: LogCallOptions) => {
    try {
      const logEvent = createLogEvent({
        level,
        event,
        message,
        requestId: call?.requestId,
        context: call?.context,
        error: call?.error,
        now: options?.now?.(),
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

/**
 * Structured JSON logger with automatic redaction and correlation IDs.
 * Security: never logs Authorization, Cookie, Set-Cookie, secrets, or news content.
 */

type LogLevel = 'info' | 'warn' | 'error';

const REDACTED_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  'currentpassword',
  'newpassword',
  'secret',
  'apikey',
  'token',
  'sessiontoken',
  'contenthtml',
  'summary',
  'rawpayload',
  'body',
]);

export function redactValue(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (/^Bearer\s+\S+/i.test(input)) return 'Bearer [REDACTED]';
    return input.length > 240 ? `${input.slice(0, 240)}...[truncated]` : input;
  }
  if (Array.isArray(input)) {
    return input.slice(0, 20).map(redactValue);
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactValue(val);
      }
    }
    return out;
  }
  return input;
}

export function formatLogEntry(
  level: LogLevel,
  event: string,
  correlationId: string,
  meta?: Record<string, unknown>
): string {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    correlationId,
    ...(meta ? { meta: redactValue(meta) } : {}),
  };
  return JSON.stringify(payload);
}

export function logEvent(
  level: LogLevel,
  event: string,
  correlationId: string,
  meta?: Record<string, unknown>
): void {
  const line = formatLogEntry(level, event, correlationId, meta);
  if (level === 'error') {
    process.stderr.write(`${line}\n`);
  } else if (process.env.NODE_ENV !== 'test') {
    process.stdout.write(`${line}\n`);
  }
}

export function getCorrelationId(headers?: Headers): string {
  const incoming = headers?.get('x-correlation-id');
  if (incoming && /^[a-f0-9-]{36}$/i.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

/**
 * Fixed-window rate limiter backed by the Redis-compatible counter map.
 * Returns standard X-RateLimit-* headers and raises RateLimitError on exhaustion.
 */

import { RateLimitError } from './errors';
import { getStore } from './store';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  headers: Record<string, string>;
}

export function checkRateLimit(
  scope: string,
  key: string,
  limit: number,
  windowSeconds: number,
  nowMs = Date.now()
): RateLimitResult {
  const store = getStore();
  const bucketKey = `ratelimit:${scope}:${key}`;
  const existing = store.rateLimits.get(bucketKey);

  if (!existing || existing.resetAtMs <= nowMs) {
    const resetAtMs = nowMs + windowSeconds * 1000;
    store.rateLimits.set(bucketKey, { count: 1, resetAtMs });
    const headers = {
      'X-RateLimit-Limit': String(limit),
      'X-RateLimit-Remaining': String(Math.max(0, limit - 1)),
      'X-RateLimit-Reset': String(Math.ceil(resetAtMs / 1000)),
    };
    return { allowed: true, limit, remaining: Math.max(0, limit - 1), resetSeconds: windowSeconds, headers };
  }

  existing.count += 1;
  const remaining = Math.max(0, limit - existing.count);
  const resetSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
  const headers = {
    'X-RateLimit-Limit': String(limit),
    'X-RateLimit-Remaining': String(remaining),
    'X-RateLimit-Reset': String(Math.ceil(existing.resetAtMs / 1000)),
  };

  return {
    allowed: existing.count <= limit,
    limit,
    remaining,
    resetSeconds,
    headers,
  };
}

export function enforceRateLimit(
  scope: string,
  key: string,
  limit: number,
  windowSeconds: number
): Record<string, string> {
  const result = checkRateLimit(scope, key, limit, windowSeconds);
  if (!result.allowed) {
    throw new RateLimitError(result.resetSeconds, result.headers);
  }
  return result.headers;
}

/**
 * CSRF protection for cookie-authenticated admin mutations.
 * Verifies same-origin Origin/Referer plus double-submit CSRF token when cookie auth is used.
 */

import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from './constants';
import { safeEqualString } from './crypto';
import { ForbiddenError } from './errors';
import { getConfig } from './config';

function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export function verifyCsrfRequest(request: Request, sessionCsrfToken: string | null): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const configuredOrigin = new URL(getConfig().appUrl).origin;

  const candidateUrl = origin ?? referer;
  if (candidateUrl) {
    let parsedOrigin: string;
    try {
      parsedOrigin = new URL(candidateUrl).origin;
    } catch {
      throw new ForbiddenError('Invalid request origin.');
    }
    const allowedOrigins = new Set([configuredOrigin]);
    if (host) {
      allowedOrigins.add(`http://${host}`);
      allowedOrigins.add(`https://${host}`);
    }
    if (!allowedOrigins.has(parsedOrigin)) {
      throw new ForbiddenError('Cross-origin mutation rejected.');
    }
  }

  // Require double-submit CSRF token matching the active session token.
  if (sessionCsrfToken) {
    const headerToken = request.headers.get(CSRF_HEADER_NAME);
    const cookieToken = extractCookieValue(request.headers.get('cookie'), CSRF_COOKIE_NAME);
    const provided = headerToken ?? cookieToken;
    if (!provided || !safeEqualString(provided, sessionCsrfToken)) {
      throw new ForbiddenError('Missing or invalid CSRF token.');
    }
  }
}

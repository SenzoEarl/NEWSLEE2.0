/**
 * Client-side in-memory admin session credentials helper.
 * Security: NEVER persists tokens in localStorage or sessionStorage; holds the
 * server-verified Bearer token and CSRF token strictly in JS memory for embedded
 * iframe reliability alongside HttpOnly cookies.
 */

'use client';

import { readCsrfCookieClient } from './format';

let memorySessionToken = '';
let memoryCsrfToken = '';

export function setAdminMemoryCredentials(params: {
  sessionToken?: string | null;
  csrfToken?: string | null;
}): void {
  if (typeof params.sessionToken === 'string') {
    memorySessionToken = params.sessionToken;
  }
  if (typeof params.csrfToken === 'string') {
    memoryCsrfToken = params.csrfToken;
  }
}

export function clearAdminMemoryCredentials(): void {
  memorySessionToken = '';
  memoryCsrfToken = '';
}

export function buildAdminAuthHeaders(csrfOverride?: string, includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  const csrf = csrfOverride || memoryCsrfToken || readCsrfCookieClient();
  if (csrf) {
    headers['x-csrf-token'] = csrf;
  }
  return headers;
}

export async function adminFetch(
  input: string,
  init: RequestInit = {},
  csrfOverride?: string
): Promise<Response> {
  const hasBody = init.body !== undefined && init.body !== null;
  const authHeaders = buildAdminAuthHeaders(csrfOverride, hasBody);
  return fetch(input, {
    ...init,
    cache: 'no-store',
    credentials: 'include',
    headers: {
      ...authHeaders,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}

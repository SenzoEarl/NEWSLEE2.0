/**
 * Authentication, session lifecycle, bootstrap initialization, MFA verification,
 * and inter-app API key scope enforcement.
 */

import { randomBytes, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { getConfig } from './config';
import {
  ADMIN_RATE_LIMIT,
  ADMIN_RATE_WINDOW_SECONDS,
  CSRF_COOKIE_NAME,
  LOGIN_LOCKOUT_SECONDS,
  LOGIN_MAX_FAILURES,
  LOGIN_RATE_LIMIT,
  LOGIN_RATE_WINDOW_SECONDS,
  MFA_CHALLENGE_TTL_SECONDS,
  PUBLIC_RATE_LIMIT,
  PUBLIC_RATE_WINDOW_SECONDS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from './constants';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashWithSalt,
  safeEqualHex,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyTotpCode,
} from './crypto';
import { verifyCsrfRequest } from './csrf';
import { ConflictError, ForbiddenError, UnauthorizedError } from './errors';
import { enforceRateLimit } from './rate-limit';
import { getStore, type AdminUserRow, type ClientApiKeyRow, type SessionRow } from './store';
import { writeAuditEvent } from './audit';
import { getConfig as readConfig, validateBootstrapPasswordPolicy } from './config';

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return request.headers.get('x-real-ip') ?? 'local';
}

export function hasAnyAdminUser(): boolean {
  return getStore().adminUsers.size > 0;
}

export function ensureEnvBootstrapIfConfigured(): void {
  const store = getStore();
  if (store.adminUsers.size > 0) return;
  const cfg = readConfig();
  if (!cfg.bootstrapEmail || !cfg.bootstrapPassword) return;
  validateBootstrapPasswordPolicy(cfg.bootstrapPassword, cfg.nodeEnv);
  const now = new Date().toISOString();
  const user: AdminUserRow = {
    id: randomUUID(),
    email: cfg.bootstrapEmail.toLowerCase(),
    passwordHash: hashPassword(cfg.bootstrapPassword),
    role: 'super_admin',
    mustChangePassword: true,
    mfaEnabled: false,
    mfaSecretEnc: null,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    createdAt: now,
    updatedAt: now,
  };
  store.adminUsers.set(user.id, user);
}

export function bootstrapFirstAdmin(params: {
  email: string;
  password: string;
  secret?: string;
  correlationId: string;
}): AdminUserRow {
  const store = getStore();
  if (store.adminUsers.size > 0) {
    throw new ConflictError('Bootstrap is disabled because an admin account already exists.');
  }
  const cfg = readConfig();
  if (cfg.bootstrapSecret && params.secret !== cfg.bootstrapSecret) {
    throw new ForbiddenError('Invalid bootstrap secret.');
  }
  validateBootstrapPasswordPolicy(params.password, cfg.nodeEnv);

  const now = new Date().toISOString();
  const user: AdminUserRow = {
    id: randomUUID(),
    email: params.email.trim().toLowerCase(),
    passwordHash: hashPassword(params.password),
    role: 'super_admin',
    mustChangePassword: false,
    mfaEnabled: false,
    mfaSecretEnc: null,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    createdAt: now,
    updatedAt: now,
  };
  store.adminUsers.set(user.id, user);
  writeAuditEvent({
    actor: user.email,
    action: 'admin.bootstrapped',
    target: user.id,
    correlationId: params.correlationId,
    metadata: { role: user.role },
  });
  return user;
}

export function findAdminByEmail(email: string): AdminUserRow | null {
  ensureEnvBootstrapIfConfigured();
  const normalized = email.trim().toLowerCase();
  for (const user of getStore().adminUsers.values()) {
    if (user.email === normalized) return user;
  }
  return null;
}

export function issueSessionForUser(user: AdminUserRow): {
  session: SessionRow;
  signedCookieValue: string;
} {
  const rawToken = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(24).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const nowMs = Date.now();
  const session: SessionRow = {
    id: randomUUID(),
    tokenHash,
    csrfToken,
    adminUserId: user.id,
    email: user.email,
    role: user.role,
    expiresAtMs: nowMs + SESSION_TTL_SECONDS * 1000,
    createdAt: new Date(nowMs).toISOString(),
  };
  getStore().sessions.set(session.id, session);
  const signedCookieValue = signSessionToken(rawToken, getConfig().sessionSecret);
  return { session, signedCookieValue };
}

export function revokeSessionsForUser(userId: string): void {
  const store = getStore();
  for (const [id, session] of store.sessions.entries()) {
    if (session.adminUserId === userId) {
      store.sessions.delete(id);
    }
  }
}

function isHttpsRequest(request?: Request): boolean {
  if (request) {
    const proto = request.headers.get('x-forwarded-proto');
    if (proto) return proto.split(',')[0]?.trim() === 'https';
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      // Fall through to NODE_ENV check.
    }
  }
  return process.env.NODE_ENV === 'production';
}

export async function attachSessionCookies(
  signedCookieValue: string,
  csrfToken: string,
  request?: Request
): Promise<void> {
  const store = await cookies();
  const useSecureIframeCookie = isHttpsRequest(request);
  store.set(SESSION_COOKIE_NAME, signedCookieValue, {
    httpOnly: true,
    secure: useSecureIframeCookie,
    sameSite: useSecureIframeCookie ? 'none' : 'lax',
    ...(useSecureIframeCookie ? { partitioned: true } : {}),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
  store.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: useSecureIframeCookie,
    sameSite: useSecureIframeCookie ? 'none' : 'lax',
    ...(useSecureIframeCookie ? { partitioned: true } : {}),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookies(request?: Request): Promise<void> {
  const store = await cookies();
  const useSecureIframeCookie = isHttpsRequest(request);
  const clearOpts = {
    secure: useSecureIframeCookie,
    sameSite: (useSecureIframeCookie ? 'none' : 'lax') as 'none' | 'lax',
    ...(useSecureIframeCookie ? { partitioned: true } : {}),
    path: '/',
    maxAge: 0,
  };
  store.set(SESSION_COOKIE_NAME, '', { ...clearOpts, httpOnly: true });
  store.set(CSRF_COOKIE_NAME, '', { ...clearOpts, httpOnly: false });
}

export function authenticateAdminPassword(params: {
  email: string;
  password: string;
  ip: string;
  correlationId: string;
}):
  | { status: 'authenticated'; user: AdminUserRow; session: SessionRow; signedCookieValue: string }
  | { status: 'mfa_required'; challengeId: string } {
  const emailNorm = params.email.trim().toLowerCase();
  enforceRateLimit('login_ip', params.ip, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_SECONDS);
  enforceRateLimit('login_email', emailNorm, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_SECONDS);

  const user = findAdminByEmail(emailNorm);
  if (!user) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const nowMs = Date.now();
  if (user.lockedUntilMs && nowMs < user.lockedUntilMs) {
    throw new UnauthorizedError('Account temporarily locked due to repeated failures.');
  }

  const valid = verifyPassword(params.password, user.passwordHash);
  if (!valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= LOGIN_MAX_FAILURES) {
      user.lockedUntilMs = nowMs + LOGIN_LOCKOUT_SECONDS * 1000;
    }
    user.updatedAt = new Date(nowMs).toISOString();
    writeAuditEvent({
      actor: emailNorm,
      action: 'auth.login_failed',
      target: user.id,
      correlationId: params.correlationId,
      metadata: { attempts: user.failedLoginAttempts },
    });
    throw new UnauthorizedError('Invalid email or password.');
  }

  user.failedLoginAttempts = 0;
  user.lockedUntilMs = null;
  user.updatedAt = new Date(nowMs).toISOString();

  if (user.mfaEnabled && user.mfaSecretEnc) {
    const challengeId = randomUUID();
    getStore().mfaChallenges.set(challengeId, {
      id: challengeId,
      adminUserId: user.id,
      expiresAtMs: nowMs + MFA_CHALLENGE_TTL_SECONDS * 1000,
    });
    return { status: 'mfa_required', challengeId };
  }

  const { session, signedCookieValue } = issueSessionForUser(user);
  writeAuditEvent({
    actor: user.email,
    action: 'auth.login_succeeded',
    target: session.id,
    correlationId: params.correlationId,
  });
  return { status: 'authenticated', user, session, signedCookieValue };
}

export function completeMfaLogin(params: {
  challengeId: string;
  code: string;
  correlationId: string;
}): { user: AdminUserRow; session: SessionRow; signedCookieValue: string } {
  const store = getStore();
  const challenge = store.mfaChallenges.get(params.challengeId);
  if (!challenge || Date.now() > challenge.expiresAtMs) {
    throw new UnauthorizedError('MFA challenge expired or invalid.');
  }
  const user = store.adminUsers.get(challenge.adminUserId);
  if (!user || !user.mfaSecretEnc) {
    throw new UnauthorizedError('MFA configuration invalid.');
  }
  const secret = decryptSecret(user.mfaSecretEnc, getConfig().encryptionKey);
  if (!verifyTotpCode(params.code, secret)) {
    throw new UnauthorizedError('Invalid authentication code.');
  }
  store.mfaChallenges.delete(params.challengeId);
  const { session, signedCookieValue } = issueSessionForUser(user);
  writeAuditEvent({
    actor: user.email,
    action: 'auth.mfa_verified',
    target: session.id,
    correlationId: params.correlationId,
  });
  return { user, session, signedCookieValue };
}

function resolveSessionFromRawCookie(signedCookie: string | null): SessionRow | null {
  if (!signedCookie) return null;
  const rawToken = verifySessionToken(signedCookie, getConfig().sessionSecret);
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const nowMs = Date.now();
  const store = getStore();
  for (const session of store.sessions.values()) {
    if (safeEqualHex(session.tokenHash, tokenHash)) {
      if (session.expiresAtMs <= nowMs) {
        store.sessions.delete(session.id);
        return null;
      }
      return session;
    }
  }
  return null;
}

export function getAdminSessionFromRequest(request: Request): SessionRow | null {
  const cookieHeader = request.headers.get('cookie') ?? '';
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE_NAME) {
      const fromCookie = resolveSessionFromRawCookie(decodeURIComponent(rest.join('=')));
      if (fromCookie) return fromCookie;
    }
  }
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return resolveSessionFromRawCookie(token);
  }
  return null;
}

export async function getAdminSessionFromCookies(): Promise<SessionRow | null> {
  const store = await cookies();
  return resolveSessionFromRawCookie(store.get(SESSION_COOKIE_NAME)?.value ?? null);
}

export function requireAdminSession(
  request: Request,
  options?: { requireCsrf?: boolean; requireRole?: 'super_admin' | 'editor' }
): { session: SessionRow; user: AdminUserRow; rateHeaders: Record<string, string> } {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    throw new UnauthorizedError('Admin sign-in required.');
  }
  const user = getStore().adminUsers.get(session.adminUserId);
  if (!user) {
    throw new UnauthorizedError('Admin account not found.');
  }
  if (options?.requireRole === 'super_admin' && user.role !== 'super_admin') {
    throw new ForbiddenError('Super-admin privileges required.');
  }
  if (options?.requireCsrf !== false && request.method !== 'GET' && request.method !== 'HEAD') {
    verifyCsrfRequest(request, session.csrfToken);
  }
  const rateHeaders = enforceRateLimit(
    'admin',
    session.id,
    ADMIN_RATE_LIMIT,
    ADMIN_RATE_WINDOW_SECONDS
  );
  return { session, user, rateHeaders };
}

export function verifyApiKey(
  rawKey: string,
  requiredScope: 'news:read' | 'sources:read' | 'ai:recommend'
): { keyRecord: ClientApiKeyRow; rateHeaders: Record<string, string> } {
  const prefix = rawKey.slice(0, 8);
  const store = getStore();
  let matched: ClientApiKeyRow | null = null;
  for (const row of store.clientApiKeys.values()) {
    if (row.prefix !== prefix) continue;
    const candidateHash = hashWithSalt(rawKey, row.salt);
    if (safeEqualHex(candidateHash, row.keyHash)) {
      matched = row;
      break;
    }
  }
  if (!matched) {
    throw new UnauthorizedError('Invalid API key.');
  }
  if (matched.revokedAt) {
    throw new UnauthorizedError('API key has been revoked.');
  }
  if (matched.expiresAt && Date.parse(matched.expiresAt) <= Date.now()) {
    throw new UnauthorizedError('API key has expired.');
  }
  if (!matched.scopes.includes(requiredScope)) {
    throw new ForbiddenError(`API key lacks required scope: ${requiredScope}.`);
  }
  matched.lastUsedAt = new Date().toISOString();
  const rateHeaders = enforceRateLimit(
    'api_key',
    matched.id,
    PUBLIC_RATE_LIMIT,
    PUBLIC_RATE_WINDOW_SECONDS
  );
  return { keyRecord: matched, rateHeaders };
}

export function authorizePublicRequest(
  request: Request,
  requiredScope: 'news:read' | 'sources:read' | 'ai:recommend'
): Record<string, string> {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const rawKey = auth.slice(7).trim();
    return verifyApiKey(rawKey, requiredScope).rateHeaders;
  }
  const ip = getClientIp(request);
  return enforceRateLimit('public_web', ip, PUBLIC_RATE_LIMIT, PUBLIC_RATE_WINDOW_SECONDS);
}

export function encryptUserMfaSecret(secret: string): string {
  return encryptSecret(secret, getConfig().encryptionKey);
}

/**
 * POST /api/admin/auth/mfa — Setup, enable, or disable TOTP MFA (rotates sessions on change).
 */

import { writeAuditEvent } from '@/lib/audit';
import {
  attachSessionCookies,
  encryptUserMfaSecret,
  issueSessionForUser,
  requireAdminSession,
  revokeSessionsForUser,
} from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { createTotpSecret, decryptSecret, verifyTotpCode } from '@/lib/crypto';
import { ValidationError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { MfaActionSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = MfaActionSchema.parse(body);

    if (parsed.action === 'setup') {
      const { secret, uri } = createTotpSecret(user.email);
      user.mfaSecretEnc = encryptUserMfaSecret(secret);
      user.updatedAt = new Date().toISOString();
      return okResponse({ secret, uri, mfaEnabled: user.mfaEnabled }, correlationId, {
        headers: rateHeaders,
      });
    }

    if (parsed.action === 'enable') {
      if (!user.mfaSecretEnc || !parsed.code) {
        throw new ValidationError('Generate an MFA secret and provide a 6-digit code first.');
      }
      const secret = decryptSecret(user.mfaSecretEnc, getConfig().encryptionKey);
      if (!verifyTotpCode(parsed.code, secret)) {
        throw new ValidationError('Verification code did not match.');
      }
      user.mfaEnabled = true;
      user.updatedAt = new Date().toISOString();
      revokeSessionsForUser(user.id);
      const { session, signedCookieValue } = issueSessionForUser(user);
      await attachSessionCookies(signedCookieValue, session.csrfToken, request);
      writeAuditEvent({
        actor: user.email,
        action: 'auth.mfa_enabled',
        target: user.id,
        correlationId,
      });
      return okResponse(
        { mfaEnabled: true, csrfToken: session.csrfToken, sessionToken: signedCookieValue },
        correlationId,
        { headers: rateHeaders }
      );
    }

    user.mfaEnabled = false;
    user.mfaSecretEnc = null;
    user.updatedAt = new Date().toISOString();
    revokeSessionsForUser(user.id);
    const { session, signedCookieValue } = issueSessionForUser(user);
    await attachSessionCookies(signedCookieValue, session.csrfToken, request);
    writeAuditEvent({
      actor: user.email,
      action: 'auth.mfa_disabled',
      target: user.id,
      correlationId,
      metadata: { note: parsed.auditNote ?? null },
    });
    return okResponse(
      { mfaEnabled: false, csrfToken: session.csrfToken, sessionToken: signedCookieValue },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

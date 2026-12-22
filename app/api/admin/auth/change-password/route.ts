/**
 * POST /api/admin/auth/change-password — Update password, revoke old sessions, and rotate cookie.
 */

import { writeAuditEvent } from '@/lib/audit';
import {
  attachSessionCookies,
  issueSessionForUser,
  requireAdminSession,
  revokeSessionsForUser,
} from '@/lib/auth';
import { hashPassword, verifyPassword } from '@/lib/crypto';
import { UnauthorizedError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { ChangePasswordSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = ChangePasswordSchema.parse(body);

    if (!verifyPassword(parsed.currentPassword, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    user.passwordHash = hashPassword(parsed.newPassword);
    user.mustChangePassword = false;
    user.updatedAt = new Date().toISOString();
    revokeSessionsForUser(user.id);
    const { session, signedCookieValue } = issueSessionForUser(user);
    await attachSessionCookies(signedCookieValue, session.csrfToken, request);

    writeAuditEvent({
      actor: user.email,
      action: 'auth.password_changed',
      target: user.id,
      correlationId,
    });
    return okResponse(
      { changed: true, csrfToken: session.csrfToken, sessionToken: signedCookieValue },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

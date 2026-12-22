/**
 * POST /api/admin/auth/login — Password verification with rate limit, lockout, and MFA challenge.
 */

import {
  attachSessionCookies,
  authenticateAdminPassword,
  getClientIp,
} from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { LoginSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const body: unknown = await request.json();
    const parsed = LoginSchema.parse(body);
    const result = authenticateAdminPassword({
      email: parsed.email,
      password: parsed.password,
      ip: getClientIp(request),
      correlationId,
    });

    if (result.status === 'mfa_required') {
      return okResponse(
        { mfaRequired: true, challengeId: result.challengeId },
        correlationId
      );
    }

    await attachSessionCookies(result.signedCookieValue, result.session.csrfToken, request);
    return okResponse(
      {
        mfaRequired: false,
        csrfToken: result.session.csrfToken,
        sessionToken: result.signedCookieValue,
        user: {
          id: result.user.id,
          email: result.user.email,
          role: result.user.role,
          mustChangePassword: result.user.mustChangePassword,
          mfaEnabled: result.user.mfaEnabled,
        },
      },
      correlationId
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

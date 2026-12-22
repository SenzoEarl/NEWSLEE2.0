/**
 * POST /api/admin/auth/mfa/verify — Complete MFA challenge and issue session cookies.
 */

import { attachSessionCookies, completeMfaLogin } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { MfaVerifySchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const body: unknown = await request.json();
    const parsed = MfaVerifySchema.parse(body);
    const result = completeMfaLogin({
      challengeId: parsed.challengeId,
      code: parsed.code,
      correlationId,
    });
    await attachSessionCookies(result.signedCookieValue, result.session.csrfToken, request);
    return okResponse(
      {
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

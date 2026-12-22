/**
 * POST /api/internal/bootstrap — One-time admin initialization.
 * Self-disables permanently once an admin account exists.
 */

import { attachSessionCookies, bootstrapFirstAdmin, issueSessionForUser } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { BootstrapSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const body: unknown = await request.json();
    const parsed = BootstrapSchema.parse(body);
    const user = bootstrapFirstAdmin({
      email: parsed.email,
      password: parsed.password,
      secret: parsed.secret,
      correlationId,
    });
    const { session, signedCookieValue } = issueSessionForUser(user);
    await attachSessionCookies(signedCookieValue, session.csrfToken, request);

    return okResponse(
      {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
          mfaEnabled: user.mfaEnabled,
        },
        csrfToken: session.csrfToken,
        sessionToken: signedCookieValue,
      },
      correlationId,
      { status: 201 }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

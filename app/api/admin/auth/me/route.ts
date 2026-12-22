/**
 * GET /api/admin/auth/me — Current admin session and first-run setup status.
 */

import {
  ensureEnvBootstrapIfConfigured,
  getAdminSessionFromRequest,
  hasAnyAdminUser,
} from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    ensureEnvBootstrapIfConfigured();
    const needsSetup = !hasAnyAdminUser();
    const session = getAdminSessionFromRequest(request);
    const cfg = getConfig();

    if (!session) {
      return okResponse(
        {
          authenticated: false,
          needsSetup,
          bootstrapSecretRequired: Boolean(cfg.bootstrapSecret),
        },
        correlationId
      );
    }

    const user = getStore().adminUsers.get(session.adminUserId);
    if (!user) {
      return okResponse({ authenticated: false, needsSetup }, correlationId);
    }

    return okResponse(
      {
        authenticated: true,
        needsSetup: false,
        csrfToken: session.csrfToken,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
          mfaEnabled: user.mfaEnabled,
        },
      },
      correlationId
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

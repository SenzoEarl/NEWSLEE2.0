/**
 * POST /api/admin/auth/logout — Revoke active session row and clear auth cookies.
 */

import { writeAuditEvent } from '@/lib/audit';
import { clearSessionCookies, getAdminSessionFromRequest } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const session = getAdminSessionFromRequest(request);
    if (session) {
      getStore().sessions.delete(session.id);
      writeAuditEvent({
        actor: session.email,
        action: 'auth.logout',
        target: session.id,
        correlationId,
      });
    }
    await clearSessionCookies(request);
    return okResponse({ loggedOut: true }, correlationId);
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

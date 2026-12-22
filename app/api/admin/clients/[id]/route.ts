/**
 * PATCH /api/admin/clients/:id — Revoke an inter-app API key with audit note.
 */

import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { ClientKeyPatchSchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const { id } = await context.params;
    const client = getStore().clientApiKeys.get(id);
    if (!client) throw new NotFoundError('API key client not found.');

    const body: unknown = await request.json();
    const parsed = ClientKeyPatchSchema.parse(body);

    client.revokedAt = new Date().toISOString();
    writeAuditEvent({
      actor: user.email,
      action: 'client_key.revoked',
      target: id,
      correlationId,
      metadata: { name: client.name, note: parsed.auditNote },
    });

    return okResponse(
      {
        client: {
          id: client.id,
          name: client.name,
          prefix: client.prefix,
          scopes: client.scopes,
          expiresAt: client.expiresAt,
          revokedAt: client.revokedAt,
          lastUsedAt: client.lastUsedAt,
          createdAt: client.createdAt,
        },
      },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

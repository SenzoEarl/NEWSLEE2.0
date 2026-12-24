/**
 * PATCH/DELETE /api/admin/sources/:id — Update or delete a source with typed confirmation + audit note.
 */

import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { NotFoundError, ValidationError, okResponse, toApiResponse } from '@/lib/errors';
import { normalizeCountryCode } from '@/lib/countries';
import { getCorrelationId } from '@/lib/logger';
import { DestructiveConfirmSchema, SourceUpdateSchema } from '@/lib/schemas';
import { validateUrlSchemeAndHost } from '@/lib/ssrf';
import { getStore } from '@/lib/store';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const { id } = await context.params;
    const store = getStore();
    const source = store.sources.get(id);
    if (!source) throw new NotFoundError('Source not found.');

    const body: unknown = await request.json();
    const parsed = SourceUpdateSchema.parse(body);
    if (parsed.url) {
      validateUrlSchemeAndHost(parsed.url, process.env.NODE_ENV !== 'production');
    }

    const updated = {
      ...source,
      ...parsed,
      ...(parsed.country ? { country: normalizeCountryCode(parsed.country) } : {}),
      updatedAt: new Date().toISOString(),
    };
    store.sources.set(id, updated);
    writeAuditEvent({
      actor: user.email,
      action: 'source.updated',
      target: id,
      correlationId,
      metadata: { enabled: updated.enabled, tier: updated.tier },
    });
    return okResponse({ source: updated }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const { id } = await context.params;
    const store = getStore();
    const source = store.sources.get(id);
    if (!source) throw new NotFoundError('Source not found.');

    const body: unknown = await request.json();
    const parsed = DestructiveConfirmSchema.parse(body);
    if (parsed.confirmation !== source.name && parsed.confirmation !== 'DELETE') {
      throw new ValidationError('Confirmation text did not match the source name.');
    }

    store.sources.delete(id);
    writeAuditEvent({
      actor: user.email,
      action: 'source.deleted',
      target: id,
      correlationId,
      metadata: { name: source.name, note: parsed.auditNote },
    });
    return okResponse({ deleted: true, id }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

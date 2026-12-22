/**
 * PATCH/DELETE /api/admin/webhooks/:id — Rotate secret, toggle, send test event, or delete.
 */

import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { NotFoundError, ValidationError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { DestructiveConfirmSchema, WebhookPatchSchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';
import { dispatchWebhookEvent, rotateWebhookSecret } from '@/lib/webhooks';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const { id } = await context.params;
    const endpoint = getStore().webhookEndpoints.get(id);
    if (!endpoint) throw new NotFoundError('Webhook endpoint not found.');

    const body: unknown = await request.json();
    const parsed = WebhookPatchSchema.parse(body);

    let rotatedSecret: string | null = null;
    if (parsed.rotateSecret) {
      rotatedSecret = rotateWebhookSecret(id)?.rawSecret ?? null;
      writeAuditEvent({
        actor: user.email,
        action: 'webhook.secret_rotated',
        target: id,
        correlationId,
      });
    }
    if (typeof parsed.enabled === 'boolean') {
      endpoint.enabled = parsed.enabled;
      endpoint.updatedAt = new Date().toISOString();
    }
    if (parsed.events) {
      endpoint.events = parsed.events;
      endpoint.updatedAt = new Date().toISOString();
    }

    let testDelivery = null;
    if (parsed.sendTest) {
      const deliveries = await dispatchWebhookEvent({
        event: 'webhook.test',
        correlationId,
        onlyEndpointId: id,
        payload: { ping: true },
      });
      testDelivery = deliveries[0] ?? null;
    }

    return okResponse(
      {
        endpoint: {
          id: endpoint.id,
          name: endpoint.name,
          url: endpoint.url,
          events: endpoint.events,
          maskedSecretHint: endpoint.maskedSecretHint,
          enabled: endpoint.enabled,
          createdAt: endpoint.createdAt,
          updatedAt: endpoint.updatedAt,
        },
        rotatedSecret,
        testDelivery,
      },
      correlationId,
      { headers: rateHeaders }
    );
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
    const endpoint = store.webhookEndpoints.get(id);
    if (!endpoint) throw new NotFoundError('Webhook endpoint not found.');

    const body: unknown = await request.json();
    const parsed = DestructiveConfirmSchema.parse(body);
    if (parsed.confirmation !== endpoint.name && parsed.confirmation !== 'DELETE') {
      throw new ValidationError('Confirmation text did not match the endpoint name.');
    }

    store.webhookEndpoints.delete(id);
    writeAuditEvent({
      actor: user.email,
      action: 'webhook.deleted',
      target: id,
      correlationId,
      metadata: { name: endpoint.name, note: parsed.auditNote },
    });
    return okResponse({ deleted: true, id }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

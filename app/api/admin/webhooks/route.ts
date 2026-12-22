/**
 * GET/POST /api/admin/webhooks — List endpoints + hash-only delivery logs, or create a signed endpoint.
 */

import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { WebhookCreateSchema } from '@/lib/schemas';
import { validateUrlSchemeAndHost } from '@/lib/ssrf';
import { getStore } from '@/lib/store';
import { createWebhookEndpoint } from '@/lib/webhooks';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const store = getStore();
    const endpoints = Array.from(store.webhookEndpoints.values()).map((e) => ({
      id: e.id,
      name: e.name,
      url: e.url,
      events: e.events,
      maskedSecretHint: e.maskedSecretHint,
      enabled: e.enabled,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    }));
    return okResponse(
      {
        endpoints,
        deliveries: store.webhookDeliveries.slice(0, 50),
      },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = WebhookCreateSchema.parse(body);

    validateUrlSchemeAndHost(parsed.url, process.env.NODE_ENV !== 'production');
    const { endpoint, rawSecret } = createWebhookEndpoint(parsed);

    writeAuditEvent({
      actor: user.email,
      action: 'webhook.created',
      target: endpoint.id,
      correlationId,
      metadata: { name: endpoint.name, events: endpoint.events.join(',') },
    });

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
        signingSecret: rawSecret,
      },
      correlationId,
      { status: 201, headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

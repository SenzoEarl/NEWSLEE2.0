/**
 * Outbound webhook signing, delivery logging (hash-only, never stores payloads),
 * and inbound signature verification.
 */

import { randomBytes, randomUUID } from 'node:crypto';
import { getConfig } from './config';
import {
  decryptSecret,
  encryptSecret,
  maskSecretHint,
  sha256Hex,
  signWebhookPayload,
  verifyWebhookSignature,
} from './crypto';
import { getStore, type WebhookDeliveryRow, type WebhookEndpointRow } from './store';
import { assertSafeUrl } from './ssrf';
import { logEvent } from './logger';

export function createWebhookEndpoint(params: {
  name: string;
  url: string;
  events: Array<'news.batch' | 'source.degraded' | 'webhook.test'>;
  enabled: boolean;
}): { endpoint: WebhookEndpointRow; rawSecret: string } {
  const rawSecret = `whsec_${randomBytes(24).toString('base64url')}`;
  const now = new Date().toISOString();
  const endpoint: WebhookEndpointRow = {
    id: `wh_${randomUUID().slice(0, 12)}`,
    name: params.name,
    url: params.url,
    events: params.events,
    secretEnc: encryptSecret(rawSecret, getConfig().encryptionKey),
    maskedSecretHint: maskSecretHint(rawSecret),
    enabled: params.enabled,
    createdAt: now,
    updatedAt: now,
  };
  getStore().webhookEndpoints.set(endpoint.id, endpoint);
  return { endpoint, rawSecret };
}

export function rotateWebhookSecret(endpointId: string): {
  endpoint: WebhookEndpointRow;
  rawSecret: string;
} | null {
  const endpoint = getStore().webhookEndpoints.get(endpointId);
  if (!endpoint) return null;
  const rawSecret = `whsec_${randomBytes(24).toString('base64url')}`;
  endpoint.secretEnc = encryptSecret(rawSecret, getConfig().encryptionKey);
  endpoint.maskedSecretHint = maskSecretHint(rawSecret);
  endpoint.updatedAt = new Date().toISOString();
  return { endpoint, rawSecret };
}

export function buildSignedWebhookRequest(params: {
  endpoint: WebhookEndpointRow;
  event: 'news.batch' | 'source.degraded' | 'webhook.test';
  payload: Record<string, unknown>;
  timestampSeconds?: number;
}): {
  deliveryId: string;
  rawBody: string;
  payloadHash: string;
  headers: Record<string, string>;
} {
  const deliveryId = randomUUID();
  const timestamp = params.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const rawBody = JSON.stringify({
    event: params.event,
    deliveryId,
    emittedAt: new Date(timestamp * 1000).toISOString(),
    ...params.payload,
  });
  const secret = decryptSecret(params.endpoint.secretEnc, getConfig().encryptionKey);
  const signature = signWebhookPayload(rawBody, secret, timestamp);

  return {
    deliveryId,
    rawBody,
    payloadHash: sha256Hex(rawBody),
    headers: {
      'Content-Type': 'application/json',
      'X-Newslee-Signature': signature,
      'X-Newslee-Timestamp': String(timestamp),
      'X-Newslee-Event': params.event,
      'X-Newslee-Delivery': deliveryId,
    },
  };
}

export async function dispatchWebhookEvent(params: {
  event: 'news.batch' | 'source.degraded' | 'webhook.test';
  payload: Record<string, unknown>;
  correlationId: string;
  onlyEndpointId?: string;
}): Promise<WebhookDeliveryRow[]> {
  const store = getStore();
  const deliveries: WebhookDeliveryRow[] = [];

  for (const endpoint of store.webhookEndpoints.values()) {
    if (params.onlyEndpointId && endpoint.id !== params.onlyEndpointId) continue;
    if (!endpoint.enabled && !params.onlyEndpointId) continue;
    if (!endpoint.events.includes(params.event) && params.event !== 'webhook.test') continue;

    const started = Date.now();
    const signed = buildSignedWebhookRequest({
      endpoint,
      event: params.event,
      payload: params.payload,
    });

    let status: 'delivered' | 'failed' = 'delivered';
    let statusCode = 200;

    try {
      await assertSafeUrl(endpoint.url, { allowDevLocalhost: process.env.NODE_ENV !== 'production' });
      // In preview mode without QStash, record signed dispatch envelope metadata without external egress.
      if (!getConfig().hasExternalQstash) {
        status = 'delivered';
        statusCode = 202;
      } else {
        const res = await fetch(endpoint.url, {
          method: 'POST',
          headers: signed.headers,
          body: signed.rawBody,
          signal: AbortSignal.timeout(5000),
        });
        statusCode = res.status;
        status = res.ok ? 'delivered' : 'failed';
      }
    } catch {
      status = 'failed';
      statusCode = 502;
    }

    // Invariant: NEVER store the webhook payload body — only its SHA-256 hash.
    const record: WebhookDeliveryRow = {
      id: signed.deliveryId,
      endpointId: endpoint.id,
      endpointName: endpoint.name,
      event: params.event,
      status,
      statusCode,
      attempts: 1,
      latencyMs: Math.max(1, Date.now() - started),
      payloadHash: signed.payloadHash,
      deliveredAt: new Date().toISOString(),
    };
    store.webhookDeliveries.unshift(record);
    if (store.webhookDeliveries.length > 200) {
      store.webhookDeliveries.pop();
    }
    deliveries.push(record);
    logEvent('info', 'webhook_dispatched', params.correlationId, {
      endpointId: endpoint.id,
      event: params.event,
      status,
      payloadHash: record.payloadHash,
    });
  }

  return deliveries;
}

export function verifyInboundWebhook(params: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  secret: string;
  nowSeconds?: number;
}): boolean {
  return verifyWebhookSignature(params);
}

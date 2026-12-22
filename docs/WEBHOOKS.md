# NEWSLEE 2.0 Webhook Verification

NEWSLEE signs every outbound webhook delivery (`news.batch`, `source.degraded`, `webhook.test`) using HMAC-SHA256 over `${timestamp}.${rawBody}`.

## Headers

- `X-Newslee-Signature`: `v1=<hex-hmac-sha256>`
- `X-Newslee-Timestamp`: Unix epoch seconds string
- `X-Newslee-Event`: Event name (e.g. `news.batch`)
- `X-Newslee-Delivery`: Unique delivery UUID (use as idempotency key)

## Consumer Verification (TypeScript)

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyNewsleeWebhook(params: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const {
    rawBody,
    signatureHeader,
    timestampHeader,
    secret,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = 300,
  } = params;

  if (!signatureHeader || !timestampHeader || !secret) return false;
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return false;
  }

  const provided = signatureHeader.startsWith('v1=') ? signatureHeader.slice(3) : '';
  if (!/^[a-f0-9]{64}$/i.test(provided)) return false;

  const expected = createHmac('sha256', secret)
    .update(`${timestampHeader}.${rawBody}`)
    .digest('hex');

  return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'));
}
```

## Delivery Records & Privacy

The `webhook_deliveries` table stores only `endpointId`, `event`, `status`, `attempts`, `latencyMs`, `payloadHash` (SHA-256 hex), and `deliveredAt`. News payloads are never persisted.

/**
 * GET/POST/DELETE /api/admin/provider-keys — Write-only AES-256-GCM encrypted provider keys.
 * Reads return masked hints only; raw keys are never returned or logged.
 */

import { randomUUID } from 'node:crypto';
import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { encryptSecret, maskSecretHint } from '@/lib/crypto';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { ProviderKeyCreateSchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const keys = Array.from(getStore().providerKeys.values()).map((k) => ({
      id: k.id,
      provider: k.provider,
      label: k.label,
      maskedHint: k.maskedHint,
      createdAt: k.createdAt,
    }));
    return okResponse({ providerKeys: keys }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = ProviderKeyCreateSchema.parse(body);

    const row = {
      id: `pkey_${randomUUID().slice(0, 10)}`,
      provider: parsed.provider,
      label: parsed.label,
      encryptedValue: encryptSecret(parsed.apiKey, getConfig().encryptionKey),
      maskedHint: maskSecretHint(parsed.apiKey),
      createdAt: new Date().toISOString(),
    };
    getStore().providerKeys.set(row.id, row);
    writeAuditEvent({
      actor: user.email,
      action: 'provider_key.created',
      target: row.id,
      correlationId,
      metadata: { provider: row.provider, label: row.label },
    });

    return okResponse(
      {
        providerKey: {
          id: row.id,
          provider: row.provider,
          label: row.label,
          maskedHint: row.maskedHint,
          createdAt: row.createdAt,
        },
      },
      correlationId,
      { status: 201, headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function DELETE(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const id = new URL(request.url).searchParams.get('id') ?? '';
    const store = getStore();
    if (!store.providerKeys.has(id)) {
      throw new NotFoundError('Provider key not found.');
    }
    store.providerKeys.delete(id);
    writeAuditEvent({
      actor: user.email,
      action: 'provider_key.deleted',
      target: id,
      correlationId,
    });
    return okResponse({ deleted: true, id }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

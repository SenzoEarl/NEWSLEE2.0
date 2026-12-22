/**
 * GET/POST /api/admin/clients — Inter-app scoped API keys (shown once at creation, SHA-256 + salt at rest).
 */

import { randomUUID } from 'node:crypto';
import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { generateApiKey } from '@/lib/crypto';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { ClientKeyCreateSchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const clients = Array.from(getStore().clientApiKeys.values()).map((c) => ({
      id: c.id,
      name: c.name,
      prefix: c.prefix,
      scopes: c.scopes,
      expiresAt: c.expiresAt,
      revokedAt: c.revokedAt,
      lastUsedAt: c.lastUsedAt,
      createdAt: c.createdAt,
    }));
    return okResponse({ clients }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = ClientKeyCreateSchema.parse(body);
    const generated = generateApiKey();
    const nowMs = Date.now();
    const expiresAt =
      parsed.expiresInDays === null
        ? null
        : new Date(nowMs + parsed.expiresInDays * 24 * 60 * 60 * 1000).toISOString();

    const row = {
      id: `cli_${randomUUID().slice(0, 10)}`,
      name: parsed.name,
      prefix: generated.prefix,
      salt: generated.salt,
      keyHash: generated.hash,
      scopes: parsed.scopes,
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: new Date(nowMs).toISOString(),
    };
    getStore().clientApiKeys.set(row.id, row);
    writeAuditEvent({
      actor: user.email,
      action: 'client_key.created',
      target: row.id,
      correlationId,
      metadata: { name: row.name, prefix: row.prefix, scopes: row.scopes.join(',') },
    });

    return okResponse(
      {
        client: {
          id: row.id,
          name: row.name,
          prefix: row.prefix,
          scopes: row.scopes,
          expiresAt: row.expiresAt,
          revokedAt: row.revokedAt,
          lastUsedAt: row.lastUsedAt,
          createdAt: row.createdAt,
        },
        // Shown exactly once at creation; never retrievable again.
        apiKey: generated.rawKey,
      },
      correlationId,
      { status: 201, headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

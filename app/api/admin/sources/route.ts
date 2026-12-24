/**
 * GET/POST /api/admin/sources — List and create news sources (validates URL via SafeFetcher SSRF guard).
 */

import { randomUUID } from 'node:crypto';
import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { ConflictError, okResponse, toApiResponse } from '@/lib/errors';
import { normalizeCountryCode } from '@/lib/countries';
import { getCorrelationId } from '@/lib/logger';
import { SourceCreateSchema, type SourceRecord } from '@/lib/schemas';
import { validateUrlSchemeAndHost } from '@/lib/ssrf';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const sources = Array.from(getStore().sources.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    return okResponse({ sources }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = SourceCreateSchema.parse(body);

    // Reject private, loopback, link-local, metadata, and non-HTTPS URLs before persisting.
    validateUrlSchemeAndHost(parsed.url, process.env.NODE_ENV !== 'production');

    const store = getStore();
    for (const existing of store.sources.values()) {
      if (existing.url === parsed.url) {
        throw new ConflictError('A source with that URL is already registered.');
      }
    }

    const now = new Date().toISOString();
    const source: SourceRecord = {
      id: `src_${randomUUID().slice(0, 10)}`,
      name: parsed.name,
      url: parsed.url,
      type: parsed.type,
      tier: parsed.tier,
      category: parsed.category.toLowerCase(),
      language: parsed.language.toLowerCase(),
      country: normalizeCountryCode(parsed.country),
      scheduleMinutes: parsed.scheduleMinutes,
      enabled: parsed.enabled,
      headers: parsed.headers,
      lastFetchAt: null,
      lastStatus: 'pending',
      lastError: null,
      etag: null,
      lastModified: null,
      articleCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    store.sources.set(source.id, source);
    writeAuditEvent({
      actor: user.email,
      action: 'source.created',
      target: source.id,
      correlationId,
      metadata: { name: source.name, type: source.type, tier: source.tier },
    });

    return okResponse({ source }, correlationId, { status: 201, headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

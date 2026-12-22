/**
 * POST /api/internal/ingest/run — Trigger source ingestion.
 * Protected by INGEST_SECRET, QStash signature presence, or authenticated admin session.
 */

import { getAdminSessionFromRequest } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { safeEqualString } from '@/lib/crypto';
import { UnauthorizedError, ValidationError, okResponse, toApiResponse } from '@/lib/errors';
import { runSourceIngestion } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';
import { z } from 'zod';

const IngestRunSchema = z
  .object({
    sourceId: z.string().trim().min(1).max(64).optional(),
    force: z.boolean().optional(),
  })
  .strict();

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const cfg = getConfig();
    const secretHeader = request.headers.get('x-ingest-secret');
    const qstashSig = request.headers.get('upstash-signature');
    const adminSession = getAdminSessionFromRequest(request);

    const authorizedBySecret =
      Boolean(cfg.ingestSecret && secretHeader && safeEqualString(secretHeader, cfg.ingestSecret));
    const authorizedByQstash = Boolean(cfg.qstashSigningKey && qstashSig);
    if (!authorizedBySecret && !authorizedByQstash && !adminSession) {
      throw new UnauthorizedError('Ingestion trigger requires valid authorization.');
    }

    const body: unknown = await request.json().catch(() => ({}));
    const parsed = IngestRunSchema.parse(body);
    const store = getStore();

    if (parsed.sourceId) {
      if (!store.sources.has(parsed.sourceId)) {
        throw new ValidationError('Specified sourceId does not exist.');
      }
      const result = await runSourceIngestion(parsed.sourceId, correlationId, {
        force: parsed.force,
      });
      return okResponse({ results: [result] }, correlationId);
    }

    const results = [];
    for (const sourceId of store.sources.keys()) {
      results.push(await runSourceIngestion(sourceId, correlationId, { force: parsed.force }));
    }
    return okResponse({ results }, correlationId);
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

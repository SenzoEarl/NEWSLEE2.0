/**
 * POST /api/v1/news/sync — Coalesced public live-feed refresh endpoint.
 * Enforces per-IP rate limiting and global 45s cooldown so visitors stay current without upstream abuse.
 */

import { z } from 'zod';
import { getClientIp } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';
import { enforceRateLimit } from '@/lib/rate-limit';

const PublicSyncBodySchema = z.object({}).strict();

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = enforceRateLimit('public_sync', getClientIp(request), 12, 60);
    const rawBody: unknown = await request.json().catch(() => ({}));
    PublicSyncBodySchema.parse(rawBody);

    const summary = await syncAllEnabledSourcesIfNeeded(correlationId);
    return okResponse(
      {
        skipped: summary.skipped,
        syncedSources: summary.syncedSources,
        newArticles: summary.newArticles,
        totalCached: summary.totalCached,
        feedSeq: summary.feedSeq,
        syncedAt: summary.syncedAt,
      },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

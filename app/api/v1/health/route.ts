/**
 * GET /api/v1/health — Liveness and ephemeral cache configuration status.
 */

import { getConfig } from '@/lib/config';
import { CACHE_FRESH_SECONDS, CACHE_TOTAL_TTL_SECONDS } from '@/lib/constants';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const cfg = getConfig();
    const store = getStore();
    return okResponse(
      {
        status: 'ok',
        timestamp: new Date().toISOString(),
        cacheFreshSeconds: CACHE_FRESH_SECONDS,
        cacheTtlSeconds: CACHE_TOTAL_TTL_SECONDS,
        cachedArticles: store.newsArticles.size,
        activeSources: store.sources.size,
        feedSeq: store.feedSeq,
        aiEnabled: Boolean(cfg.aiModel && cfg.geminiApiKey),
      },
      correlationId,
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

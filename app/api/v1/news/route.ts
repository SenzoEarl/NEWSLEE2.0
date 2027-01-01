/**
 * GET /api/v1/news — Cursor-paginated ephemeral news feed with ETag and rate limiting.
 */

import { authorizePublicRequest } from '@/lib/auth';
import { CORRELATION_HEADER_NAME } from '@/lib/constants';
import { okResponse, toApiResponse } from '@/lib/errors';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';
import { computeNewsEtag, queryNews } from '@/lib/news';
import { NewsQuerySchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    if (getStore().newsArticles.size === 0) {
      await syncAllEnabledSourcesIfNeeded(correlationId);
    }
    const url = new URL(request.url);
    const rawParams: Record<string, string> = {};
    url.searchParams.forEach((value, key) => {
      if (value !== '') rawParams[key] = value;
    });

    const parsed = NewsQuerySchema.parse(rawParams);
    const page = queryNews(parsed);
    const etag = computeNewsEtag(page);

    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...rateHeaders,
          ETag: etag,
          [CORRELATION_HEADER_NAME]: correlationId,
        },
      });
    }

    return okResponse(page, correlationId, {
      headers: {
        ...rateHeaders,
        ETag: etag,
        'Cache-Control': 'public, max-age=30, stale-while-revalidate=1800',
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

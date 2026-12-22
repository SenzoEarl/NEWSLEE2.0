/**
 * GET /api/v1/sources — Public source registry projection (never exposes headers or keys).
 */

import { authorizePublicRequest } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { listPublicSources } from '@/lib/news';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'sources:read');
    return okResponse({ sources: listPublicSources() }, correlationId, {
      headers: {
        ...rateHeaders,
        'Cache-Control': 'public, max-age=60',
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

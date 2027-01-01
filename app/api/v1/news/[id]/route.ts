/**
 * GET /api/v1/news/:id — Single cached article lookup by deterministic SHA-256 ID.
 */

import { authorizePublicRequest } from '@/lib/auth';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { resolveArticleWithSync } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    const { id } = await context.params;
    const article = await resolveArticleWithSync(id, correlationId);
    if (!article) {
      throw new NotFoundError('Article has expired from the 60-minute cache window or was not found.');
    }
    return okResponse({ article }, correlationId, {
      headers: {
        ...rateHeaders,
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=1800',
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

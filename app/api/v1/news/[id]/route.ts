/**
 * GET /api/v1/news/:id — Single cached article lookup by deterministic SHA-256 ID.
 */

import { authorizePublicRequest } from '@/lib/auth';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getNewsById } from '@/lib/news';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    const { id } = await context.params;
    const article = getNewsById(id);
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

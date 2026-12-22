/**
 * GET /api/v1/topics — Canonical topic taxonomy.
 */

import { TOPICS } from '@/lib/constants';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    return okResponse({ topics: TOPICS }, correlationId, {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
